import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import { test } from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { PreviewClient } from '../src/client.ts';
import { preparePreview } from '../src/preview.ts';
import { PackServer } from '../src/server.ts';

const sha1 = (bytes: Uint8Array) => createHash('sha1').update(bytes).digest('hex');
const fixture = () => readFile(new URL('../../animation-format/test/fixtures/pf_animated.bbmodel', import.meta.url), 'utf8');

test('a preview has its own namespace and a stable hash', async () => {
  const first = await preparePreview('pf_animated', await fixture(), 'abc123', sha1);
  const again = await preparePreview('pf_animated', await fixture(), 'abc123', sha1);
  assert.equal(first.update!.packHash, again.update!.packHash);
  assert.equal(first.update!.packHash, sha1(first.zip!));
  const files = unzipSync(first.zip!);
  assert.ok(Object.keys(files).every(path => path === 'pack.mcmeta' || path.startsWith('assets/paradisu_preview_abc123/')));
  assert.deepEqual(JSON.parse(strFromU8(files['pack.mcmeta'])).pack.min_format, [97, 1]);
});

test('a broken model gives its problems and no pack', async () => {
  const result = await preparePreview('Bad Name', '{}', 'abc123', sha1);
  assert.equal(result.update, undefined);
  assert.ok(result.issues.some(issue => issue.severity === 'error'));
});

test('the pack server serves only its packs under its secret path', async () => {
  const server = new PackServer(net, 'secret');
  const port = await server.start();
  const base = `http://127.0.0.1:${port}`;
  try {
    for (const name of ['a', 'b', 'c', 'd']) server.add(name, new TextEncoder().encode(name));
    const served = await fetch(`${base}/secret/d.zip`);
    assert.equal(served.status, 200);
    assert.equal(await served.text(), 'd');
    for (const path of ['/secret/a.zip', '/other/d.zip', '/secret/d', '/d.zip']) {
      assert.equal((await fetch(base + path)).status, 404, path);
    }
  } finally {
    server.stop();
  }
});

test('the client matches replies to requests', async () => {
  const sent: any[] = [];
  class Socket {
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    onclose?: () => void;
    static last: Socket;
    constructor() {
      Socket.last = this;
      queueMicrotask(() => this.onopen!());
    }
    send(text: string) {
      sent.push(JSON.parse(text));
    }
    close() {
      this.onclose!();
    }
  }
  const real = globalThis.WebSocket;
  globalThis.WebSocket = Socket as unknown as typeof WebSocket;
  try {
    const client = new PreviewClient();
    const statuses: string[] = [];
    client.onStatus = status => statuses.push(status);
    await client.connect('ws://test');
    const reply = (message: object) => Socket.last.onmessage!({ data: JSON.stringify({ v: 1, ...message }) });
    const first = client.request('hello');
    const second = client.request('preview.play', { clip: 'open' });
    reply({ type: 'pack.status', status: 'loading' });
    reply({ type: 'error', id: sent[1].id, message: 'No such animation' });
    reply({ type: 'ok', id: sent[0].id });
    assert.equal((await first).type, 'ok');
    await assert.rejects(second, /No such animation/);
    assert.deepEqual(statuses, ['loading']);
    const open = client.request('hello');
    client.close();
    await assert.rejects(open, /closed/);
  } finally {
    globalThis.WebSocket = real;
  }
});

test('closing fails what is still waiting, without reporting a lost connection', async () => {
  const original = globalThis.WebSocket;
  class Silent {
    onopen = () => {};
    constructor() {
      queueMicrotask(() => this.onopen());
    }
    send() {}
    close() {}
  }
  globalThis.WebSocket = Silent as unknown as typeof WebSocket;
  try {
    const client = new PreviewClient();
    let lost = false;
    client.onClose = () => (lost = true);
    await client.connect('ws://example.invalid');
    const waiting = client.request('hello');
    client.close();
    await assert.rejects(waiting, /closed/);
    assert.equal(client.connected, false);
    assert.equal(lost, false);
  } finally {
    globalThis.WebSocket = original;
  }
});
