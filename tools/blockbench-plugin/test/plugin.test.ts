/** Runs the whole plugin with the parts of Blockbench it uses stubbed, against a stand-in for the server. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const pause = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds));

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return;
    await pause(10);
  }
  assert.fail(`timed out waiting for ${what}`);
}

test('the plugin follows the timeline, sends edits and reconnects', async () => {
  const model = JSON.parse(
    await readFile(new URL('../../animation-format/test/fixtures/pf_animated.bbmodel', import.meta.url), 'utf8'),
  );
  const listeners = new Map<string, Set<(data?: unknown) => void>>();
  const emit = (event: string, data?: unknown) => listeners.get(event)?.forEach(listener => listener(data));
  const hooks: Record<string, (event: unknown) => void> = {};
  const store: Record<string, string> = {};
  const problems: string[] = [];
  const sent: any[] = [];
  let dialog: any;
  let panel: any;
  let plugin: any;

  class Socket {
    static last: Socket;
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    onclose?: (event: { code: number }) => void;
    constructor() {
      Socket.last = this;
      queueMicrotask(() => this.onopen!());
    }
    send(text: string) {
      const message = JSON.parse(text);
      sent.push(message);
      if (message.id === undefined) return;
      const reply = { v: 3, type: 'ok', id: message.id, session: 'token', sessionId: 'abc123', player: 'artist', clips: [] };
      queueMicrotask(() => this.onmessage!({ data: JSON.stringify(reply) }));
    }
    close() {}
  }

  const first = model.animations[0].name;
  const animation = { name: first, loop: 'loop' as const, length: 2, select() {} };
  const Timeline = { time: 0, playing: false, playback_speed: 100 };
  const realSocket = globalThis.WebSocket;
  Object.assign(globalThis, {
    WebSocket: Socket,
    requireNativeModule: (name: string) => require(`node:${name}`),
    BBPlugin: { register: (_: string, options: unknown) => (plugin = options) },
    Action: class {
      delete() {}
    },
    BarMenu: class {
      delete() {}
    },
    Panel: class {
      constructor(_: string, options: any) {
        const data = options.component.data();
        panel = Object.assign(Object.create(options.component.methods), { data });
      }
      delete() {}
    },
    Dialog: class {
      constructor(options: unknown) {
        dialog = options;
      }
      show() {}
    },
    MenuBar: { addAction() {} },
    Blockbench: {
      showQuickMessage() {},
      showMessageBox: (options: { message: string }) => problems.push(options.message),
      on: (event: string, listener: () => void) => listeners.set(event, (listeners.get(event) ?? new Set()).add(listener)),
      removeListener: (event: string, listener: () => void) => listeners.get(event)?.delete(listener),
    },
    Codecs: {
      project: {
        on: (name: string, listener: () => void) => (hooks[name] = listener),
        removeListener() {},
        compile: () => {
          const copy = structuredClone(model);
          hooks.compile({ model: copy });
          return JSON.stringify(copy);
        },
      },
    },
    Project: { uuid: 'p1', name: 'pf_animated', save_path: '/models/pf_animated.bbmodel', export_path: '', saved: true },
    Animation: { all: [animation], selected: animation },
    Group: { all: [] },
    Property: class {
      delete() {}
    },
    KeyframeDataPoint: {},
    EffectAnimator: { addChannel() {}, prototype: { channels: {} } },
    Vue: { set: (target: any, key: string, value: unknown) => (target[key] = value) },
    Modes: { animate: false },
    Timeline,
    BarItems: {},
    localStorage: { getItem: (key: string) => store[key] ?? null, setItem: (key: string, value: string) => (store[key] = value) },
  });

  const of = (type: string) => sent.filter(message => message.type === type);
  try {
    await import('../src/plugin.ts');
    plugin.onload();
    panel.connect();
    dialog.onConfirm({ pairing: 'ABCDEFGH', server: 'ws://test' });
    await until(() => panel.data.connected, 'the connection');
    assert.equal(sent[0].type, 'pair');

    emit('display_animation_frame');
    assert.equal(of('preview.state').length, 0, 'nothing before the model is sent');
    panel.sendCurrent();
    await until(() => of('preview.state').length === 1, 'the state after the model');
    assert.equal(of('model.update').length, 1);
    const firstState = of('preview.state')[0];
    assert.equal(firstState.v, 3);
    assert.equal(firstState.type, 'preview.state');
    assert.equal(firstState.clip, first);
    assert.equal(firstState.time, 0);
    assert.equal(firstState.playing, false);
    assert.equal(firstState.speed, 1);
    assert.equal(firstState.loop, 'loop');
    assert.ok(typeof firstState.slot === 'string' && firstState.slot.length > 0);

    // Scrub
    await pause(60);
    Timeline.time = 0.7;
    emit('display_animation_frame');
    assert.equal(of('preview.state').at(-1).time, 0.7, 'sent at once');

    // Play
    await pause(60);
    Timeline.playing = true;
    Timeline.playback_speed = 50;
    emit('timeline_play');
    assert.equal(of('preview.state').at(-1).playing, true);
    assert.equal(of('preview.state').at(-1).speed, 0.5);

    // Edit a keyframe without saving: the model is sent again, followed by where the timeline is
    const states = of('preview.state').length;
    emit('finished_edit', { aspects: { keyframes: [] } });
    emit('finished_edit', { aspects: { keyframes: [] } });
    await until(() => of('model.update').length === 2, 'the edited model');
    await until(() => of('preview.state').length > states, 'the state again');

    // A shape edit waits for a save
    emit('finished_edit', { aspects: { elements: [] } });
    await pause(400);
    assert.equal(of('model.update').length, 2);
    emit('saved_state_changed', { saved: true });
    await until(() => of('model.update').length === 3, 'the saved model');

    // Live off hands the preview back, and then nothing follows
    await pause(60);
    panel.toggleLive('p1', false);
    assert.equal(of('preview.state').at(-1).clip, undefined);
    const quiet = sent.length;
    Timeline.time = 1.2;
    emit('display_animation_frame');
    emit('finished_edit', { aspects: { keyframes: [] } });
    await pause(400);
    assert.equal(sent.length, quiet);
    panel.toggleLive('p1', true);

    // A lost connection is resumed, with the model
    Socket.last.onclose!({ code: 1006 });
    assert.equal(panel.data.connected, false);
    await until(() => of('model.update').length === 4, 'the model after reconnecting');
    assert.equal(of('resume').at(-1).session, 'token');
    assert.deepEqual(problems, []);
  } finally {
    plugin?.onunload();
    globalThis.WebSocket = realSocket;
  }
});
