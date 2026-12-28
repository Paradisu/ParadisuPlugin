import assert from 'node:assert/strict';
import test from 'node:test';
import { SceneCoordinator, slotIdFor } from '../src/scene.ts';
import type { PreviewState } from '../src/live.ts';

test('SceneCoordinator syncs multiple linked tabs in one batch', () => {
  const synced: PreviewState[][] = [];
  const scene = new SceneCoordinator(
    () => {},
    states => synced.push(states),
  );
  const a = scene.ensure('proj-a', 'model_a');
  const b = scene.ensure('proj-b', 'model_b');
  a.previewing = true;
  a.synced = true;
  b.previewing = true;
  b.synced = true;

  const didSync = scene.syncFrom(
    'proj-a',
    { clip: 'walk', time: 1.5, playing: true, speed: 1, loop: 'loop', length: 2 },
    [
      { uuid: 'proj-a', name: 'model_a', animation: { clip: 'walk', time: 1.5, playing: true, speed: 1, loop: 'loop', length: 2 } },
      { uuid: 'proj-b', name: 'model_b', animation: { clip: 'idle', time: 0, playing: false, speed: 1, loop: 'loop', length: 1 } },
    ],
  );
  assert.equal(didSync, true);
  assert.equal(synced.length, 1);
  assert.equal(synced[0].length, 2);
  assert.equal(synced[0][0].slot, slotIdFor('proj-a'));
  assert.equal(synced[0][1].slot, slotIdFor('proj-b'));
  assert.equal(synced[0][1].time, 0.5);
});
