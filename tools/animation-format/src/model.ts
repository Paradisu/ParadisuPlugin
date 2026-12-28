/** Turns a parsed `.bbmodel` into a bone tree, reporting anything an artist has to fix. */
import { NAME_PATTERN, textureStem } from './names.ts';
import {
  CAMERA_TYPE,
  FACE_NAMES,
  PARTICLE_EMITTER_TYPE,
  TEXT_DISPLAY_TYPE,
  type BBElement,
  type BBModel,
  type BBOutliner,
  type Issue,
  type Vec3,
} from './types.ts';

export interface Bone {
  /** Lower-cased, which is how the server looks bones up. */
  name: string;
  origin: Vec3;
  cubes: BBElement[];
}

export interface Texture {
  stem: string;
  png: Uint8Array;
  glowing: boolean;
  /** The UV space of the faces that use this texture. */
  uvSize: [number, number];
  animation?: { interpolate: boolean; frametime: number };
}

export interface ParsedModel {
  bones: Bone[];
  textures: (Texture | undefined)[];
}

/** Element types that carry no geometry. */
const IGNORED_TYPES = new Set(['locator', 'null_object', 'camera', 'bounding_box']);
/** Paradisu custom element types promoted to virtual bones on export. */
const PARADISU_ELEMENT_TYPES = new Set([TEXT_DISPLAY_TYPE, CAMERA_TYPE, PARTICLE_EMITTER_TYPE]);

export function parseModel(model: BBModel, issues: Issue[]): ParsedModel {
  const error = (message: string) => issues.push({ severity: 'error', message });
  const warn = (message: string) => issues.push({ severity: 'warning', message });

  const elements = new Map((model.elements ?? []).map(e => [e.uuid, e]));
  const groups = new Map((model.groups ?? []).map(g => [g.uuid, g]));
  const bones: Bone[] = [];
  const seen = new Set<string>();

  const addName = (raw: string) => {
    const name = raw.toLowerCase();
    if (!NAME_PATTERN.test(name)) error(`Bone \`${raw}\`: only letters, numbers, "_" and "." are allowed in names`);
    else if (seen.has(name)) error(`Bone \`${raw}\`: another bone has the same name (capitals do not count)`);
    seen.add(name);
    return name;
  };

  const visit = (node: BBOutliner, parent: Bone | undefined) => {
    if (typeof node === 'string') {
      const element = elements.get(node);
      if (!element) return;
      const type = element.type ?? 'cube';
      if (type === 'cube') {
        if (parent) parent.cubes.push(element);
        else warn(`Cube \`${element.name ?? '?'}\` is not inside a bone, so it will not be visible`);
      } else if (type === 'mesh') {
        error(`Bone \`${parent?.name ?? element.name ?? '?'}\`: meshes are not supported yet`);
      } else if (PARADISU_ELEMENT_TYPES.has(type)) {
        addName(element.name ?? '');
      } else if (!IGNORED_TYPES.has(type)) {
        error(`\`${element.name ?? '?'}\`: elements of type "${type}" are not supported`);
      }
      return;
    }
    const data = groups.get(node.uuid) ?? node;
    const bone: Bone = { name: addName(data.name ?? ''), origin: data.origin ?? [0, 0, 0], cubes: [] };
    bones.push(bone);
    for (const child of node.children) visit(child, bone);
  };
  for (const node of model.outliner ?? []) visit(node, undefined);

  const textures = (model.textures ?? []).map((texture): Texture | undefined => {
    if (texture.name.includes(':')) {
      error(`Texture \`${texture.name}\`: texture variations are not supported yet, remove the ":"`);
      return undefined;
    }
    // A leading "-" marks a texture that is deliberately left out of the pack
    if (texture.name.startsWith('-')) return undefined;
    const stem = textureStem(texture.name);
    if (!NAME_PATTERN.test(stem)) error(`Texture \`${texture.name}\`: only letters, numbers, "_" and "." are allowed`);
    const data = texture.source?.startsWith('data:') ? texture.source.slice(texture.source.indexOf(',') + 1) : '';
    if (!data) {
      error(`Texture \`${texture.name}\` is missing: its image is not saved inside the model`);
      return undefined;
    }
    const { width = 0, height = 0, uv_width: uvWidth = 0, uv_height: uvHeight = 0 } = texture;
    const hasUv = uvWidth > 0 && uvHeight > 0;
    const animated = hasUv ? height / uvHeight > width / uvWidth : width > 0 && Math.floor(height / width) > 1;
    return {
      stem,
      png: Uint8Array.from(atob(data), c => c.charCodeAt(0)),
      glowing: stem.endsWith('_e') || texture.render_mode === 'emissive' || texture.render_mode === 'additive',
      uvSize: hasUv ? [uvWidth, uvHeight] : [model.resolution?.width ?? 16, model.resolution?.height ?? 16],
      // Minecraft rejects a frame time below 1
      animation: animated
        ? { interpolate: texture.frame_interpolate ?? false, frametime: Math.max(1, texture.frame_time ?? 1) }
        : undefined,
    };
  });
  const stems = textures.flatMap(t => (t ? [t.stem] : []));
  for (const stem of new Set(stems.filter((s, i) => stems.indexOf(s) !== i))) {
    error(`Two textures are called \`${stem}\``);
  }

  for (const bone of bones) {
    for (const cube of bone.cubes) {
      for (const face of FACE_NAMES) {
        const index = cube.faces?.[face]?.texture;
        if (typeof index === 'number' && !textures[index]) {
          error(`Bone \`${bone.name}\`: cube \`${cube.name ?? '?'}\` uses a missing texture on its ${face} face`);
        }
      }
    }
  }
  return { bones, textures };
}
