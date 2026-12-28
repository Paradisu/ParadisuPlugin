import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultParticleEffect, type JavaParticleEffect } from '@paradisu/animation-format';
import { buildEmitterShapeSegments } from '../src/emitter-shapes.ts';
import { getParticleDef, JAVA_PARTICLE_CATALOG, searchParticles } from '../src/particle-catalog.ts';
import { estimateBakedSpawns, simulateParticlesAt } from '../src/particle-sim.ts';

test('Java 26.3 particle catalog covers all 128 particle types and supports search', () => {
  assert.equal(JAVA_PARTICLE_CATALOG.length, 128);
  const flame = getParticleDef('minecraft:flame');
  assert.equal(flame.emissive, true);
  assert.equal(flame.sprite, 'flame');

  const dustTrans = getParticleDef('dust_color_transition');
  assert.equal(dustTrans.dataKind, 'dust_transition');

  const spell = getParticleDef('minecraft:effect');
  assert.equal(spell.dataKind, 'spell');

  const cherry = searchParticles('cherry', 'nature');
  assert.equal(cherry.length, 1);
  assert.equal(cherry[0].id, 'minecraft:cherry_leaves');
});

test('simulateParticlesAt accurately interpolates dust_color_transition and scales size', () => {
  const fx: JavaParticleEffect = {
    ...defaultParticleEffect('dust_test'),
    particle: 'minecraft:dust_color_transition',
    data: { color: '#00ffff', toColor: '#ff0000', scale: 2.0 },
    emitter: { duration: 0, rateMode: 'instant', count: 10, maxParticles: 50, shape: { type: 'point' } },
    motion: { mode: 'velocity', direction: 'outward', speed: 0.1, spread: 0 },
  };
  const early = simulateParticlesAt(fx, 0.05);
  const late = simulateParticlesAt(fx, 1.2);
  assert.equal(early.length, 10);
  assert.ok(late.length > 0);
  // Early particles are cyan (high B, low R); late particles transition toward red (higher R, lower B)
  assert.ok(early[0].b > early[0].r, 'Early dust_color_transition should be near cyan');
  assert.ok(late[0].r > early[0].r, 'Late dust_color_transition should shift toward red');
  assert.ok(early[0].size > 0.2, 'Dust scale 2.0 should enlarge particle size');
});

test('simulateParticlesAt applies vanilla gravity for falling vs rising particles', () => {
  const lava: JavaParticleEffect = {
    ...defaultParticleEffect('lava'),
    particle: 'minecraft:lava',
    emitter: { duration: 0, rateMode: 'instant', count: 5, shape: { type: 'point' } },
    motion: { mode: 'velocity', direction: 'custom', vector: [0, 0, 0], speed: 0, spread: 0 },
  };
  const smoke: JavaParticleEffect = {
    ...defaultParticleEffect('smoke'),
    particle: 'minecraft:campfire_cosy_smoke',
    emitter: { duration: 0, rateMode: 'instant', count: 5, shape: { type: 'point' } },
    motion: { mode: 'velocity', direction: 'custom', vector: [0, 0, 0], speed: 0, spread: 0 },
  };
  const lavaPts = simulateParticlesAt(lava, 0.5);
  const smokePts = simulateParticlesAt(smoke, 0.5);
  assert.ok(lavaPts.every(p => p.y < 0), 'Lava particles should fall under vanilla gravity');
  assert.ok(smokePts.every(p => p.y > 0), 'Campfire smoke should rise under negative vanilla gravity');
});

test('buildEmitterShapeSegments generates valid geometry for all 6 shapes', () => {
  const shapes: JavaParticleEffect['emitter']['shape'][] = [
    { type: 'point' },
    { type: 'sphere', radius: 1.5, surfaceOnly: true },
    { type: 'box', halfExtents: [2, 1, 3] },
    { type: 'disc', radius: 1, plane: 'xy' },
    { type: 'ring', radius: 2, plane: 'yz' },
    { type: 'line', endOffset: [0, 3, 0] },
  ];
  for (const shape of shapes) {
    const fx = { ...defaultParticleEffect('s'), emitter: { duration: 1, rateMode: 'steady' as const, count: 10, shape } };
    const segs = buildEmitterShapeSegments(fx, 16, true);
    assert.ok(segs.length >= 6 && segs.length % 6 === 0, `Shape ${shape.type} should produce valid line segments`);
  }
  assert.ok(estimateBakedSpawns(defaultParticleEffect('budget')) <= 500);
});
