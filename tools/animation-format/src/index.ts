/**
 * Exports `.bbmodel` files to resource pack assets and the model bundle the server loads. Uses no Node or Blockbench
 * APIs, so it runs in both.
 */
import { zipSync, strToU8 } from 'fflate';
import { extractEffects, FORMAT_VERSION, type EffectOptions } from './effects.ts';
import { boneModel, boneScale, itemDefinition } from './geometry.ts';
import { parseModel } from './model.ts';
import { isItemBone, NAME_PATTERN } from './names.ts';
import type { BBModel, Issue } from './types.ts';

export type {
  AnimationData,
  BBModel,
  CameraConfig,
  CameraCutKeyframe,
  CameraSpec,
  EffectKeyframe,
  Issue,
  ParticleEmitterNodeConfig,
  SoundSource,
  TextAlignment,
  TextBillboard,
  TextDisplayConfig,
  TextKeyframe,
  TextNodeSpec,
  Vec3,
} from './types.ts';
export type { JavaParticleData, JavaParticleEffect } from './particles.ts';
export { defaultParticleEffect, importSnowstormJson } from './particles.ts';
export { CAMERA_TYPE, PARTICLE_EMITTER_TYPE, TEXT_DISPLAY_TYPE } from './types.ts';
export { TEXT_SECONDS } from './effects.ts';
export { FORMAT_VERSION };

export const DEFAULT_NAMESPACE = 'paradisu_models';

/** The pack format of Minecraft 26.3 (`version.json` of the server jar). Update it with Minecraft. */
export const PACK_FORMAT: [number, number] = [97, 1];

export interface ExportOptions extends EffectOptions {
  /** Pack namespace. Previews use their own so they never replace live assets. */
  namespace?: string;
}

export interface ExportedModel {
  name: string;
  /** Pack files by path, empty if there are errors. */
  pack: Map<string, Uint8Array>;
  /** Bundle files by path (`<name>/...`), empty if there are errors. */
  bundle: Map<string, Uint8Array>;
  issues: Issue[];
  packHash: string;
  dataHash: string;
}

/** JSON with object keys sorted, so equal models give equal bytes. */
function json(value: unknown): Uint8Array {
  return strToU8(
    JSON.stringify(value, (_, v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
        : v,
    ),
  );
}

async function hash(files: Map<string, Uint8Array>): Promise<string> {
  const parts: Uint8Array[] = [];
  for (const [path, bytes] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    parts.push(strToU8(`${path}\0${bytes.length}\0`), bytes);
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    all.set(part, offset);
    offset += part.length;
  }
  const digest = await crypto.subtle.digest('SHA-256', all);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** @param fileName the model's file name without extension, which becomes its name on the server. */
export async function exportModel(fileName: string, source: string, options: ExportOptions = {}): Promise<ExportedModel> {
  const name = fileName.toLowerCase();
  const namespace = options.namespace ?? DEFAULT_NAMESPACE;
  const issues: Issue[] = [];
  const result: ExportedModel = { name, pack: new Map(), bundle: new Map(), issues, packHash: '', dataHash: '' };

  if (!NAME_PATTERN.test(name)) {
    issues.push({ severity: 'error', message: `File name \`${fileName}\`: only letters, numbers, "_" and "." are allowed` });
  }
  let model: BBModel;
  try {
    model = JSON.parse(source) as BBModel;
    if (!model || typeof model !== 'object' || Array.isArray(model)) throw new Error();
  } catch {
    issues.push({ severity: 'error', message: `\`${fileName}\` is not a valid .bbmodel file` });
    return result;
  }
  const parsed = parseModel(model, issues);
  // The server plays keyframes only, so bones moved by inverse kinematics would stand still
  for (const element of model.elements ?? []) {
    const { type, name, ik_target } = element as { type?: string; name?: string; ik_target?: string };
    if (type === 'null_object' && ik_target) {
      issues.push({
        severity: 'error',
        message: `Null object \`${name}\` uses inverse kinematics: bake it into keyframes in Blockbench first`,
      });
    }
  }
  const stripped = extractEffects(model, options, issues);
  if (issues.some(i => i.severity === 'error')) return result;

  const assets = `assets/${namespace}`;
  const textureRef = (stem: string) => `${namespace}:item/${name}/${stem}`;
  for (const texture of parsed.textures) {
    if (!texture) continue;
    const path = `${assets}/textures/item/${name}/${texture.stem}.png`;
    result.pack.set(path, texture.png);
    if (texture.animation) result.pack.set(`${path}.mcmeta`, json({ animation: texture.animation }));
  }
  for (const bone of parsed.bones) {
    if (isItemBone(bone.name)) continue;
    const blockModel = boneModel(bone, parsed.textures, textureRef);
    if (!blockModel) continue;
    stripped.data.bones[bone.name] = boneScale(bone);
    result.pack.set(`${assets}/models/${name}/${bone.name}.json`, json(blockModel));
    result.pack.set(`${assets}/items/${name}/${bone.name}.json`, json(itemDefinition(`${namespace}:${name}/${bone.name}`)));
  }
  result.bundle.set(`${name}/model.bbmodel`, json(stripped.model));
  result.bundle.set(`${name}/animation.json`, json(stripped.data));
  result.packHash = await hash(result.pack);
  result.dataHash = await hash(result.bundle);
  return result;
}

/** Zips the bundles of several models with their manifest. The same input always gives the same bytes. */
export function buildBundle(models: ExportedModel[]): Uint8Array {
  const sorted = [...models].sort((a, b) => (a.name < b.name ? -1 : 1));
  const files = new Map<string, Uint8Array>([
    [
      'manifest.json',
      json({
        formatVersion: FORMAT_VERSION,
        models: Object.fromEntries(sorted.map(m => [m.name, { packHash: m.packHash, dataHash: m.dataHash }])),
      }),
    ],
    ...sorted.flatMap(m => [...m.bundle]),
  ]);
  // Local time on purpose: zip stores it without a zone, so this writes the same bytes everywhere
  const mtime = new Date(2000, 0, 1);
  return zipSync(Object.fromEntries([...files].sort(([a], [b]) => (a < b ? -1 : 1))), { mtime, level: 6 });
}

/** Zips pack files by path, adding a `pack.mcmeta` if there is none. The same files always give the same bytes. */
export function buildPackZip(files: Map<string, Uint8Array>, description: string): Uint8Array {
  const all = new Map(files);
  if (!all.has('pack.mcmeta')) {
    all.set('pack.mcmeta', strToU8(JSON.stringify({ pack: { description, min_format: PACK_FORMAT, max_format: PACK_FORMAT } })));
  }
  // Local time on purpose: zip stores it without a zone, so this writes the same bytes everywhere
  return zipSync(Object.fromEntries([...all].sort(([a], [b]) => (a < b ? -1 : 1))), { mtime: new Date(2000, 0, 1), level: 6 });
}
