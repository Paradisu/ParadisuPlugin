import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LiveFollower, type PreviewState, type TimelineNow } from '../src/live.ts';

function follower(t: import('node:test').TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  const timeline: TimelineNow = { clip: 'open', time: 0, playing: false, speed: 1, loop: 'loop', length: 2 };
  const sent: PreviewState[] = [];
  const live = new LiveFollower(
    () => ({ ...timeline }),
    state => sent.push(state),
    () => now,
  );
  const pass = (milliseconds: number) => {
    now += milliseconds;
    t.mock.timers.tick(milliseconds);
  };
  return { live, timeline, sent, pass };
}

test('scrubbing sends at most 20 times a second, and always where it ended', t => {
  const { live, timeline, sent, pass } = follower(t);
  for (let i = 1; i <= 100; i++) {
    timeline.time = i / 100;
    live.update();
    pass(5);
  }
  pass(100);
  assert.ok(sent.length >= 9 && sent.length <= 12, `${sent.length} messages in half a second`);
  assert.equal(sent.at(-1)!.time, 1);
  assert.deepEqual(sent.map(s => s.seq), sent.map((_, i) => i + 1));
  live.update();
  assert.equal(sent.at(-1)!.time, 1, 'nothing new, nothing sent');
});

test('while playing only changes and drift are sent', t => {
  const { live, timeline, sent, pass } = follower(t);
  timeline.playing = true;
  live.update();
  // Two and a half runs of the loop, keeping time
  for (let i = 1; i <= 50; i++) {
    pass(100);
    timeline.time = (i / 10) % 2;
    live.update();
  }
  assert.equal(sent.length, 1);
  pass(100);
  timeline.time = 1.5;
  live.update();
  assert.equal(sent.length, 2, 'drifted');
  pass(100);
  timeline.playing = false;
  live.update();
  assert.equal(sent.at(-1)!.playing, false);
});

test('letting go is said once, and only after following', t => {
  const { live, sent } = follower(t);
  live.release();
  assert.equal(sent.length, 0);
  live.update();
  live.release();
  live.release();
  assert.deepEqual(sent.at(-1), { seq: 2 });
  assert.equal(sent.length, 2);
});
