import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePairingInput, upsertPreset } from '../src/pairing.ts';

test('parses paradisu:// pairing URI, ws://#CODE, and plain code', () => {
  assert.deepEqual(
    parsePairingInput('paradisu://pair?url=wss%3A%2F%2Fpreview.paradisu.net&code=ab12cd34'),
    { url: 'wss://preview.paradisu.net', code: 'AB12CD34' },
  );
  assert.deepEqual(parsePairingInput('ws://127.0.0.1:8765#xyz98765'), {
    url: 'ws://127.0.0.1:8765',
    code: 'XYZ98765',
  });
  assert.deepEqual(parsePairingInput('ABCD1234', 'ws://127.0.0.1:8765'), {
    url: 'ws://127.0.0.1:8765',
    code: 'ABCD1234',
  });
  assert.throws(() => parsePairingInput('paradisu://pair?url=ws://localhost'), /missing a code/);
});

test('upsertPreset deduplicates by URL', () => {
  const list = upsertPreset([{ name: 'Local', url: 'ws://127.0.0.1:8765' }], {
    name: 'Local Dev',
    url: 'ws://127.0.0.1:8765',
    session: 'tok',
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].session, 'tok');
});
