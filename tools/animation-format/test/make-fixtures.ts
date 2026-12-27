/** Regenerates `fixtures/*.bbmodel`: small models in Blockbench 5 format that cover the export rules. */
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

function png(width: number, height: number, rgb: [number, number, number]): string {
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, () => rgb).flat())]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  const file = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${file.toString('base64')}`;
}

let ids = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`;

type V = [number, number, number];
const FACES = ['north', 'south', 'east', 'west', 'up', 'down'];

function cube(name: string, from: V, to: V, extra: object = {}, texture = 0, textureByFace: Record<string, number | null> = {}) {
  return {
    uuid: uuid(),
    name,
    type: 'cube',
    from,
    to,
    origin: [0, 0, 0],
    faces: Object.fromEntries(
      FACES.map(face => [face, { uv: [0, 0, 8, 8], texture: face in textureByFace ? textureByFace[face] : texture }]),
    ),
    ...extra,
  };
}

interface Node {
  name: string;
  origin: V;
  rotation?: V;
  cubes?: ReturnType<typeof cube>[];
  bones?: Node[];
}

function texture(name: string, width: number, height: number, rgb: V, extra: object = {}) {
  return { uuid: uuid(), name, source: png(width, height, rgb), width, height, uv_width: 16, uv_height: 16, ...extra };
}

function model(name: string, bones: Node[], textures: object[]) {
  ids = 0;
  const groups: object[] = [];
  const elements: object[] = [];
  const outline = (node: Node): object => {
    const id = uuid();
    groups.push({ uuid: id, name: node.name, origin: node.origin, rotation: node.rotation ?? [0, 0, 0], visibility: true });
    for (const element of node.cubes ?? []) elements.push(element);
    return { uuid: id, children: [...(node.cubes ?? []).map(c => c.uuid), ...(node.bones ?? []).map(outline)] };
  };
  const outliner = bones.map(outline);
  const json = {
    meta: { format_version: '5.0', model_format: 'free', box_uv: false },
    name,
    resolution: { width: 16, height: 16 },
    elements,
    groups,
    outliner,
    textures,
    animations: [
      {
        uuid: uuid(),
        name: 'idle',
        loop: 'loop',
        length: 1,
        animators: {
          [(groups[0] as { uuid: string }).uuid]: {
            name: bones[0]!.name,
            type: 'bone',
            keyframes: [0, 1].map(time => ({
              uuid: uuid(),
              channel: 'rotation',
              time,
              interpolation: 'linear',
              data_points: [{ x: 0, y: time * 90, z: 0 }],
            })),
          },
        },
      },
    ],
  };
  writeFileSync(new URL(`fixtures/${name}.bbmodel`, import.meta.url), JSON.stringify(json, null, 1) + '\n');
}

model('pf_cube', [{ name: 'body', origin: [0, 0, 0], cubes: [cube('box', [-4, 0, -4], [4, 8, 4])] }], [
  texture('skin.png', 16, 16, [200, 50, 50]),
]);

model(
  'pf_nested',
  [
    {
      name: 'base',
      origin: [2, 0, 3],
      cubes: [cube('plate', [-6, 0, -5], [10, 2, 11], { inflate: 0.5 })],
      bones: [
        {
          name: 'arm',
          origin: [1, 2, -3],
          rotation: [10, 20, 30],
          cubes: [cube('rod', [0, 2, -4], [2, 12, -2], { origin: [1, 2, -3], rotation: [15, -30, 45] })],
          bones: [{ name: 'Hand', origin: [1, 12, -3], cubes: [cube('grip', [0, 12, -4], [3, 14, -2])] }],
        },
      ],
    },
  ],
  [texture('wood.png', 16, 16, [140, 100, 60])],
);

model(
  'pf_big',
  [{ name: 'hull', origin: [3, 1, -2], cubes: [cube('slab', [-40, 0, -24], [40, 16, 24], { origin: [0, 8, 0], rotation: [0, 12, 0] })] }],
  [texture('hull.png', 16, 16, [80, 80, 90])],
);

model('pf_animated', [{ name: 'screen', origin: [0, 0, 0], cubes: [cube('panel', [-8, 0, 0], [8, 16, 1])] }], [
  texture('flicker.png', 16, 64, [20, 200, 220], { frame_time: 2, frame_interpolate: true }),
]);

model(
  'pf_multi',
  [
    {
      name: 'lamp',
      origin: [0, 0, 0],
      cubes: [
        cube('post', [-1, 0, -1], [1, 10, 1], {}, 0, { down: null }),
        cube('shade', [-3, 10, -3], [3, 14, 3], {}, 0, { up: 1, north: 2 }),
        cube('glow_bulb', [-1, 14, -1], [1, 16, 1], {}, 0),
        cube('dim', [-2, 16, -2], [2, 17, 2], { light_emission: 7 }, 0),
      ],
    },
    { name: 'glow_halo', origin: [0, 18, 0], cubes: [cube('ring', [-2, 18, -2], [2, 19, 2], {}, 2)] },
  ],
  [
    texture('metal.png', 16, 16, [120, 120, 120]),
    texture('light_e.png', 16, 16, [255, 240, 150]),
    texture('glass.png', 32, 32, [150, 200, 255], { uv_width: 32, uv_height: 32 }),
  ],
);
