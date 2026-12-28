import assert from 'node:assert/strict';
import test from 'node:test';
import { backgroundToCss, parseMiniMessage, wrapRuns } from '../src/text-renderer.ts';
import { simulateParticlesAt } from '../src/particle-sim.ts';
import { sampleCameraPath } from '../src/camera-path.ts';
import { defaultParticleEffect, importSnowstormJson } from '@paradisu/animation-format';

test('MiniMessage parser handles colors, styles, fonts, and line wrapping', () => {
  const runs = parseMiniMessage('<gold><bold>Hello</bold> <font:paradisu:hud>World</font>');
  assert.equal(runs.length, 3);
  assert.equal(runs[0].style.color, '#ffaa00');
  assert.equal(runs[0].style.bold, true);
  assert.equal(runs[2].style.font, 'paradisu:hud');

  const lines = wrapRuns(runs, 30);
  assert.ok(lines.length >= 2);
  assert.equal(backgroundToCss('transparent'), 'rgba(0, 0, 0, 0)');
  assert.equal(backgroundToCss('#80ff0000'), 'rgba(255, 0, 0, 0.502)');
});

test('simulateParticlesAt is deterministic and imports Snowstorm JSON', () => {
  const fx = defaultParticleEffect('test');
  const a = simulateParticlesAt(fx, 0.5);
  const b = simulateParticlesAt(fx, 0.5);
  assert.deepEqual(a, b);
  assert.ok(a.length > 0);

  const imported = importSnowstormJson(
    JSON.stringify({
      particle_effect: {
        description: { identifier: 'demo:sparks' },
        components: {
          'minecraft:emitter_rate_instant': { num_particles: 12 },
          'minecraft:emitter_shape_sphere': { radius: 0.75, surface_only: true },
          'minecraft:particle_appearance_tinting': { color: '#ff5500' },
        },
      },
    }),
  );
  assert.equal(imported.name, 'sparks');
  assert.equal(imported.particle, 'minecraft:dust');
  assert.equal(imported.emitter.shape.type, 'sphere');
});

test('sampleCameraPath interpolates Catmull-Rom splines', () => {
  const sampled = sampleCameraPath(
    [0, 16, 0],
    [
      { time: 0, position: [0, 0, 0], interpolation: 'catmullrom' },
      { time: 1, position: [16, 0, 0], interpolation: 'catmullrom' },
      { time: 2, position: [16, 0, 16], interpolation: 'catmullrom' },
    ],
    10,
  );
  assert.equal(sampled.knots.length, 3);
  assert.equal(sampled.points.length, 21);
  assert.deepEqual(sampled.points[0], [0, 16, 0]);
  assert.deepEqual(sampled.points[sampled.points.length - 1], [16, 16, 16]);

  // Looping smooth/catmullrom wraps tangents across the start/end seam
  const loopPath = sampleCameraPath(
    [0, 0, 0],
    [
      { time: 0, position: [10, 0, 0], interpolation: 'smooth' },
      { time: 1, position: [0, 0, 10], interpolation: 'smooth' },
      { time: 2, position: [-10, 0, 0], interpolation: 'smooth' },
      { time: 3, position: [0, 0, -10], interpolation: 'smooth' },
      { time: 4, position: [10, 0, 0], interpolation: 'smooth' },
    ],
    20,
    true,
  );
  const outDz = loopPath.points[1][2] - loopPath.points[0][2];
  const inDz = loopPath.points[loopPath.points.length - 1][2] - loopPath.points[loopPath.points.length - 2][2];
  assert.ok(Math.abs(outDz - inDz) < 0.05, `expected smooth seam tangents, got out=${outDz} in=${inDz}`);

  // Cubic Bezier respects explicit handles
  const bezierPath = sampleCameraPath(
    [0, 0, 0],
    [
      { time: 0, position: [0, 0, 0], interpolation: 'bezier', bezierRightTime: [0.5, 0.5, 0.5], bezierRightValue: [0, 20, 0] },
      { time: 1, position: [10, 0, 0], interpolation: 'bezier', bezierLeftTime: [-0.5, -0.5, -0.5], bezierLeftValue: [0, 20, 0] },
    ],
    10,
  );
  const midY = bezierPath.points[5][1];
  assert.ok(midY > 10, `expected Bezier arch above 10, got ${midY}`);
});
