/** Compares the exporter with what BetterModel 3.9.0 itself generates (see README.md for regenerating `golden/`). */
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { exportModel } from '../src/index.ts';

const golden = new URL('golden/assets/bettermodel/', import.meta.url);
const fixtures = new URL('fixtures/', import.meta.url);

/** Rounds numbers (Java and JavaScript print floats differently) and ignores the order of a model's elements. */
function normalise(value: unknown): unknown {
  if (typeof value === 'number') return Math.round(value * 1e4) / 1e4 + 0;
  if (Array.isArray(value)) {
    const items = value.map(normalise);
    return items.every(i => i && typeof i === 'object' && 'faces' in i)
      ? items.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
      : items;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, v]) => [k, normalise(v)]),
    );
  }
  return value;
}

const names = readdirSync(fixtures).map(f => f.replace('.bbmodel', ''));

for (const name of names) {
  test(`${name} matches BetterModel`, async () => {
    const result = await exportModel(name, readFileSync(new URL(`${name}.bbmodel`, fixtures), 'utf8'));
    assert.deepEqual(result.issues, []);

    const files = (dir: string) => {
      const url = new URL(dir, golden);
      return existsSync(url) ? readdirSync(url).filter(f => f.startsWith(`${name}_`)) : [];
    };
    const ours = (path: string) => {
      const bytes = result.pack.get(`assets/paradisu_models/${path}`);
      assert.ok(bytes, `missing ${path}`);
      return Buffer.from(bytes);
    };
    // BetterModel names files `<model>_<bone>`, we put them in a folder per model
    const theirs = (path: string) =>
      readFileSync(new URL(path, golden), 'utf8')
        .replaceAll(new RegExp(`bettermodel:model/${name}_(\\w+?)_1"`, 'g'), `paradisu_models:${name}/$1"`)
        .replaceAll(`bettermodel:item/${name}_`, `paradisu_models:item/${name}/`);

    let expected = 0;
    for (const file of files('models/model/')) {
      const bone = file.slice(name.length + 1, -'_1.json'.length);
      assert.deepEqual(
        normalise(JSON.parse(ours(`models/${name}/${bone}.json`).toString())),
        normalise(JSON.parse(theirs(`models/model/${file}`))),
        file,
      );
      expected++;
    }
    for (const file of files('items/model/')) {
      const bone = file.slice(name.length + 1, -'.json'.length);
      assert.deepEqual(
        normalise(JSON.parse(ours(`items/${name}/${bone}.json`).toString())),
        normalise(JSON.parse(theirs(`items/model/${file}`))),
        file,
      );
      expected++;
    }
    for (const file of files('textures/item/')) {
      const path = `textures/item/${name}/${file.slice(name.length + 1)}`;
      if (file.endsWith('.mcmeta')) {
        assert.deepEqual(JSON.parse(ours(path).toString()), JSON.parse(theirs(`textures/item/${file}`)), file);
      } else {
        assert.deepEqual(ours(path), readFileSync(new URL(`textures/item/${file}`, golden)), file);
      }
      expected++;
    }
    assert.ok(expected > 0);
    assert.equal(result.pack.size, expected, `extra files: ${[...result.pack.keys()].join(', ')}`);
  });
}
