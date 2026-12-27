/*
 * Cube export, ported from BetterModel 3.9.0 (BlueprintElement, BlueprintUV and BlueprintTexture), "FREE" rotation
 * mode only.
 *
 * BetterModel is Copyright (c) 2024-2026 toxicity188 and licensed under the MIT License: permission is granted, free of
 * charge, to any person obtaining a copy of this software, to deal in it without restriction, subject to the above
 * copyright notice and this permission notice being included in all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
 */
import type { Bone, Texture } from './model.ts';
import { boneTags } from './names.ts';
import { FACE_NAMES, type BBElement, type Vec3 } from './types.ts';

const ZERO: Vec3 = [0, 0, 0];

/** The server computes in 32-bit floats. */
const f = Math.fround;

/** How far a bone's cubes reach from its pivot, in blocks. Cubes are shrunk by this to fit a model's bounds. */
export function boneScale(bone: Bone): number {
  let max = 0;
  for (const cube of bone.cubes) {
    for (const corner of [cube.from ?? ZERO, cube.to ?? ZERO]) {
      corner.forEach((v, i) => (max = Math.max(max, Math.abs(f(v - bone.origin[i]!)))));
    }
  }
  return Math.max(f(max / 16), 1);
}

/** Returns the block model of a bone, or undefined if it has nothing to draw. */
export function boneModel(bone: Bone, textures: (Texture | undefined)[], textureRef: (stem: string) => string) {
  const scale = boneScale(bone);
  const forceGlow = boneTags(bone.name).includes('glow');
  const faceTexture = (cube: BBElement, face: (typeof FACE_NAMES)[number]) => {
    const index = cube.faces?.[face]?.texture;
    return typeof index === 'number' && textures[index] ? index : undefined;
  };
  const cubes = bone.cubes.filter(cube => FACE_NAMES.some(face => faceTexture(cube, face) !== undefined));
  if (cubes.length === 0) return undefined;

  const used = new Set<number>();
  // Relative to the bone's pivot, shrunk, then centred in the 16 unit block
  const place = (point: Vec3, shift: number): Vec3 =>
    point.map((v, i) => f(f(f(f(v - bone.origin[i]!) / scale) + 8) + shift)) as Vec3;

  const elements = cubes.flatMap(cube => {
    const inflate = f((cube.inflate ?? 0) / scale);
    const from = place(cube.from ?? ZERO, -inflate);
    const to = place(cube.to ?? ZERO, inflate);
    const [x, y, z] = cube.rotation ?? ZERO;
    const rotation =
      x === 0 && y === 0 && z === 0 ? undefined : { x, y, z, origin: place(cube.origin ?? ZERO, 0) };
    const emission =
      (cube.name ?? '').toLowerCase().includes('glow') ? 15 : (cube.light_emission ?? 0);

    // Glowing faces need their own element, because light is set per element
    const byGlow = new Map<boolean, Record<string, unknown>>([
      [false, {}],
      [true, {}],
    ]);
    for (const name of FACE_NAMES) {
      const index = faceTexture(cube, name);
      if (index === undefined) continue;
      used.add(index);
      const texture = textures[index]!;
      const face = cube.faces![name]!;
      const uv = (face.uv ?? [0, 0, 0, 0]).map((v, i) => f(v / f(texture.uvSize[i % 2]! / 16)));
      if (!uv.every(v => v >= 0 && v <= 16)) continue;
      byGlow.get(forceGlow || texture.glowing)![name] = {
        uv,
        ...(face.rotation ? { rotation: face.rotation } : {}),
        tintindex: 0,
        texture: `#${index}`,
      };
    }
    return [...byGlow]
      .filter(([, faces]) => Object.keys(faces).length > 0)
      .map(([glow, faces]) => {
        const light = glow ? 15 : emission > 0 ? emission : undefined;
        return { ...(light === undefined ? {} : { light_emission: light }), from, to, faces, ...(rotation ? { rotation } : {}) };
      });
  });
  if (elements.length === 0) return undefined;

  const sorted = [...used].sort((a, b) => a - b);
  return {
    textures: {
      ...Object.fromEntries(sorted.map(i => [String(i), textureRef(textures[i]!.stem)])),
      particle: textureRef(textures[sorted[0]!]!.stem),
    },
    elements,
  };
}

/** The item definition that shows a bone's model; the server tints it through `custom_model_data`. */
export function itemDefinition(modelRef: string) {
  return {
    model: {
      type: 'model',
      model: modelRef,
      tints: [{ type: 'custom_model_data', default: 0xffffff }],
    },
  };
}
