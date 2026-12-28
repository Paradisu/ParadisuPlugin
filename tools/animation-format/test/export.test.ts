import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';
import { buildBundle, exportModel } from '../src/index.ts';
import type { AnimationData } from '../src/index.ts';

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}.bbmodel`, import.meta.url), 'utf8');
const cube = () => JSON.parse(fixture('pf_cube'));
const messages = async (model: unknown, options = {}, name = 'm') =>
  (await exportModel(name, JSON.stringify(model), options)).issues.map(i => `${i.severity}: ${i.message}`);

async function assertIssue(model: unknown, pattern: RegExp, options = {}, name = 'm') {
  const found = await messages(model, options, name);
  assert.ok(found.some(m => pattern.test(m)), `no issue like ${pattern} in ${JSON.stringify(found)}`);
}

test('reports what an artist has to fix, and writes nothing', async () => {
  const mesh = cube();
  mesh.elements[0].type = 'mesh';
  await assertIssue(mesh, /error: Bone `body`: meshes are not supported yet/);

  const duplicate = cube();
  duplicate.groups.push({ uuid: 'x', name: 'BODY', origin: [0, 0, 0] });
  duplicate.outliner.push({ uuid: 'x', children: [] });
  await assertIssue(duplicate, /error: .*same name/);

  const badName = cube();
  badName.groups[0].name = 'left arm';
  await assertIssue(badName, /error: .*only letters/);
  await assertIssue(cube(), /error: File name/, {}, 'my model');

  const noImage = cube();
  delete noImage.textures[0].source;
  await assertIssue(noImage, /error: Texture `skin.png` is missing/);

  const badIndex = cube();
  badIndex.elements[0].faces.up.texture = 5;
  await assertIssue(badIndex, /error: .*missing texture on its up face/);

  const variation = cube();
  variation.textures[0].name = 'skin:red.png';
  await assertIssue(variation, /error: .*variations/);

  const failed = await exportModel('m', JSON.stringify(mesh));
  assert.equal(failed.pack.size + failed.bundle.size, 0);
  await assertIssue('not an object', /error/);
});

test('bones that show held items get no model', async () => {
  const model = cube();
  model.groups[0].name = 'li_hand';
  assert.equal((await exportModel('m', JSON.stringify(model))).pack.size, 1); // the texture only
});

test('moves effects out of the model and checks them', async () => {
  const model = cube();
  model.animations[0].animators.effects = {
    name: 'Effects',
    type: 'effect',
    keyframes: [
      { channel: 'sound', time: 0.52, data_points: [{ effect: 'paradisu:jwr', locator: 'mouth' }] },
      { channel: 'particle', time: 0.25, data_points: [{ effect: 'flame' }] },
    ],
  };
  const result = await exportModel('m', JSON.stringify(model), { knownSounds: new Set(['paradisu:jwr']) });
  const animation = JSON.parse(Buffer.from(result.bundle.get('m/animation.json')!).toString());
  assert.deepEqual(animation.animations.idle.effects, [
    { id: 'minecraft:flame', tick: 5, type: 'particle' },
    { id: 'paradisu:jwr', locator: 'mouth', tick: 10, type: 'sound' },
  ]);
  const stripped = JSON.parse(Buffer.from(result.bundle.get('m/model.bbmodel')!).toString());
  assert.deepEqual(Object.keys(stripped.animations[0].animators), [model.groups[0].uuid]);
  assert.ok(result.issues.some(i => i.severity === 'warning' && /between game ticks/.test(i.message)));
  await assertIssue(model, /error: .*no sound called "paradisu:jwr"/, { knownSounds: new Set() });
});

test('lists the bones which have an item, with their scale', async () => {
  const result = await exportModel('m', fixture('pf_nested'));
  const data = JSON.parse(new TextDecoder().decode(result.bundle.get('m/animation.json'))) as AnimationData;
  const items = [...result.pack.keys()].filter(path => path.includes('/items/')).map(path => path.slice(path.lastIndexOf('/') + 1, -'.json'.length));
  assert.ok(items.length > 0);
  assert.deepEqual(Object.keys(data.bones).sort(), items.sort());
  assert.ok(Object.values(data.bones).every(scale => scale >= 1));
});

test('refuses inverse kinematics which is not baked', async () => {
  const model = JSON.parse(fixture('pf_nested'));
  model.elements.push({ uuid: 'ik', name: 'hand_ik', type: 'null_object', ik_target: 'some-group' });
  const result = await exportModel('m', JSON.stringify(model));
  assert.match(result.issues.map(i => `${i.severity}: ${i.message}`).join('\n'), /^error: .*hand_ik.*inverse kinematics/m);
  assert.equal(result.bundle.size, 0);
});

test('output is deterministic, and the hashes follow what changed', async () => {
  const first = await exportModel('m', fixture('pf_nested'));
  const again = await exportModel('m', fixture('pf_nested'));
  assert.deepEqual(buildBundle([first]), buildBundle([again]));

  const animated = JSON.parse(fixture('pf_nested'));
  animated.animations[0].animators[animated.groups[0].uuid].keyframes[1].time = 0.5;
  const changed = await exportModel('m', JSON.stringify(animated));
  assert.equal(changed.packHash, first.packHash);
  assert.notEqual(changed.dataHash, first.dataHash);

  const files = unzipSync(buildBundle([first]));
  assert.deepEqual(Object.keys(files), ['m/animation.json', 'm/model.bbmodel', 'manifest.json']);
  assert.equal(JSON.parse(Buffer.from(files['manifest.json']!).toString()).models.m.packHash, first.packHash);
});

test('the CLI builds a pack without touching the rest of it, and fails on errors', () => {
  const dir = mkdtempSync(join(tmpdir(), 'paradisu-models-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  mkdirSync(join(dir, 'in'));
  mkdirSync(join(dir, 'pack/assets/paradisu'), { recursive: true });
  mkdirSync(join(dir, 'pack/assets/paradisu_models'), { recursive: true });
  writeFileSync(join(dir, 'pack/assets/paradisu/keep'), '');
  writeFileSync(join(dir, 'pack/assets/paradisu_models/stale'), '');
  writeFileSync(join(dir, 'in/pf_cube.bbmodel'), fixture('pf_cube'));
  const args = ['build', '--in', join(dir, 'in'), '--pack-out', join(dir, 'pack'), '--bundle-out', join(dir, 'out/b.zip')];
  execFileSync(process.execPath, [cli, ...args]);
  assert.ok(existsSync(join(dir, 'out/b.zip')));
  assert.ok(existsSync(join(dir, 'pack/assets/paradisu_models/items/pf_cube/body.json')));
  assert.ok(existsSync(join(dir, 'pack/assets/paradisu/keep')));
  assert.ok(!existsSync(join(dir, 'pack/assets/paradisu_models/stale')));

  writeFileSync(join(dir, 'in/broken.bbmodel'), '{');
  const run = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /broken.bbmodel.*not a valid/);
});

test('custom Paradisu elements are promoted to virtual bones and their channels exported', async () => {
  const source = JSON.parse(fixture('pf_animated'));
  const keyframe = (channel: string, time: number, point: object) => ({ channel, time, data_points: [point] });
  source.paradisu = {
    particles: {
      spark_burst: {
        name: 'spark_burst',
        particle: 'minecraft:end_rod',
        seed: 1,
        emitter: { duration: 0, rateMode: 'instant', count: 10, maxParticles: 20, shape: { type: 'point' } },
        motion: { mode: 'velocity', direction: 'outward', speed: 0.2, spread: 5 },
      },
    },
  };
  source.elements.push(
    {
      uuid: 'td-1',
      name: 'sign_text',
      type: 'paradisu_text_display',
      position: [0, 16, 0],
      text: '<gold>Welcome',
      lineWidth: 180,
      alignment: 'center',
      billboard: 'fixed',
    },
    {
      uuid: 'cam-1',
      name: 'intro_cam',
      type: 'paradisu_camera',
      position: [0, 24, -32],
      fov: 65,
      lookAtBone: 'body',
    },
    {
      uuid: 'em-1',
      name: 'sparks',
      type: 'paradisu_particle_emitter',
      position: [0, 8, 0],
      preset: 'spark_burst',
      audience: 'trigger',
    },
  );
  source.outliner.push('td-1', 'cam-1', 'em-1');
  source.animations[0].animators.effects = {
    type: 'effect',
    keyframes: [
      keyframe('sound', 0, { effect: 'entity.pig.ambient', paradisu_audience: 'permission:show.vip' }),
      keyframe('sound', 0.5, { effect: 'entity.cow.ambient', paradisu_audience: 'all' }),
    ],
  };
  source.animations[0].animators['td-1'] = {
    name: 'sign_text',
    type: 'paradisu_text_display',
    keyframes: [
      keyframe('position', 0, { x: 0, y: 0, z: 0 }),
      keyframe('text', 1, { paradisu_text: 'Hi', paradisu_seconds: 0.5, paradisu_audience: 'trigger' }),
      keyframe('text', 0, { paradisu_text: 'Default length' }),
    ],
  };
  source.animations[0].animators['cam-1'] = {
    name: 'intro_cam',
    type: 'paradisu_camera',
    keyframes: [
      keyframe('position', 0, { x: 0, y: 0, z: 0 }),
      keyframe('cut', 0.5, { paradisu_camera_action: 'attach', paradisu_audience: 'trigger' }),
      keyframe('cut', 1.5, { paradisu_camera_action: 'release' }),
    ],
  };
  source.animations[0].animators['em-1'] = {
    name: 'sparks',
    type: 'paradisu_particle_emitter',
    keyframes: [
      keyframe('emit', 1.0, {}),
    ],
  };

  const result = await exportModel('pf_animated', JSON.stringify(source));
  assert.deepEqual(result.issues.filter(i => i.severity === 'error'), []);
  const data = JSON.parse(new TextDecoder().decode(result.bundle.get('pf_animated/animation.json')!));
  const stripped = JSON.parse(new TextDecoder().decode(result.bundle.get('pf_animated/model.bbmodel')!));
  const clip = data.animations[source.animations[0].name];

  // Custom elements removed from stripped elements and promoted to virtual groups
  assert.ok(!stripped.elements.some((e: any) => ['td-1', 'cam-1', 'em-1'].includes(e.uuid)));
  assert.ok(stripped.groups.some((g: any) => g.uuid === 'td-1' && g.name === 'sign_text'));
  assert.ok(stripped.groups.some((g: any) => g.uuid === 'cam-1' && g.name === 'intro_cam'));
  assert.ok(stripped.groups.some((g: any) => g.uuid === 'em-1' && g.name === 'sparks'));
  // Transform keyframes promoted to bone animators; custom channels stripped
  assert.equal(stripped.animations[0].animators['cam-1'].type, 'bone');
  assert.equal(stripped.animations[0].animators['cam-1'].keyframes.length, 1);

  assert.equal(data.textNodes.length, 1);
  assert.equal(data.textNodes[0].bone, 'sign_text');
  assert.equal(data.cameras.length, 1);
  assert.equal(data.cameras[0].bone, 'intro_cam');
  assert.equal(data.cameras[0].fov, 65);

  assert.deepEqual(clip.texts, [
    { start: 0, end: 40, text: 'Default length', locator: 'sign_text' },
    { start: 20, end: 30, text: 'Hi', locator: 'sign_text', audience: 'trigger' },
  ]);
  assert.deepEqual(clip.cameraCuts, [
    { tick: 10, camera: 'intro_cam', audience: 'trigger' },
    { tick: 30, camera: '' },
  ]);
  assert.deepEqual(
    clip.effects.map((e: any) => ({ tick: e.tick, type: e.type, preset: e.preset, locator: e.locator, audience: e.audience })),
    [
      { tick: 0, type: 'sound', preset: undefined, locator: undefined, audience: 'permission:show.vip' },
      { tick: 10, type: 'sound', preset: undefined, locator: undefined, audience: undefined },
      { tick: 20, type: 'particle', preset: 'spark_burst', locator: 'sparks', audience: 'trigger' },
    ],
  );

  // Validation errors on custom element channels
  source.animations[0].animators['td-1'].keyframes = [
    keyframe('text', 0, { paradisu_text: 'Never', paradisu_seconds: 0 }),
  ];
  source.animations[0].animators['em-1'].keyframes = [
    keyframe('emit', 0, { paradisu_preset: 'missing_preset' }),
  ];
  source.animations[0].animators.effects.keyframes = [
    keyframe('sound', 0, { effect: 'entity.pig.ambient', paradisu_audience: 'Everyone here' }),
  ];
  const broken = await exportModel('pf_animated', JSON.stringify(source));
  assert.equal(broken.issues.filter(i => i.severity === 'error').length, 3);
});
