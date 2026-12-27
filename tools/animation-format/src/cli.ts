#!/usr/bin/env node
/** `paradisu-models`: validates and builds a folder of `.bbmodel` files. */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, parse, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { buildBundle, buildPackZip, DEFAULT_NAMESPACE, exportModel, type ExportedModel } from './index.ts';

const USAGE = `Usage:
  paradisu-models validate <dir> [--sounds <sounds.json>]
  paradisu-models build --in <dir>... --pack-out <dir> --bundle-out <zip> [--zip-out <zip>] [--sounds <sounds.json>]

--sounds  the pack's assets/paradisu/sounds.json, to check custom sound names
build replaces <pack-out>/assets/${DEFAULT_NAMESPACE} and leaves the rest of the pack alone.`;

async function customSounds(path: string): Promise<Set<string>> {
  // sounds.json lives in assets/<namespace>/, which names its sounds
  const namespace = parse(dirname(path)).base;
  return new Set(Object.keys(JSON.parse(await readFile(path, 'utf8'))).map(key => `${namespace}:${key}`));
}

async function exportAll(dirs: string[], sounds: string | undefined): Promise<ExportedModel[]> {
  const knownSounds = sounds ? await customSounds(sounds) : undefined;
  const files: string[] = [];
  for (const dir of dirs) {
    const names = (await readdir(dir, { recursive: true })).filter(f => f.endsWith('.bbmodel')).sort();
    files.push(...names.map(f => join(dir, f)));
  }
  const models: ExportedModel[] = [];
  const seen = new Map<string, string>();
  for (const file of files) {
    const model = await exportModel(parse(file).name, await readFile(file, 'utf8'), { knownSounds });
    const other = seen.get(model.name);
    if (other) model.issues.push({ severity: 'error', message: `\`${other}\` has the same model name` });
    seen.set(model.name, file);
    for (const issue of model.issues) console.error(`${issue.severity}: ${file}: ${issue.message}`);
    models.push(model);
  }
  return models;
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      in: { type: 'string', multiple: true },
      'pack-out': { type: 'string' },
      'bundle-out': { type: 'string' },
      'zip-out': { type: 'string' },
      sounds: { type: 'string' },
    },
  });
  const [command, dirArgument] = positionals;
  const input = command === 'validate' ? dirArgument && [dirArgument] : values.in;
  if (!input || (command !== 'validate' && (command !== 'build' || !values['pack-out'] || !values['bundle-out']))) {
    console.error(USAGE);
    return 2;
  }
  const models = await exportAll(input, values.sounds);
  const failed = models.filter(m => m.issues.some(i => i.severity === 'error'));
  if (failed.length > 0) {
    console.error(`${failed.length} of ${models.length} models have errors`);
    return 1;
  }
  if (command === 'build') {
    const packOut = values['pack-out']!;
    await rm(join(packOut, 'assets', DEFAULT_NAMESPACE), { recursive: true, force: true });
    for (const model of models) {
      for (const [path, bytes] of model.pack) {
        await mkdir(dirname(join(packOut, path)), { recursive: true });
        await writeFile(join(packOut, path), bytes);
      }
    }
    await mkdir(dirname(values['bundle-out']!), { recursive: true });
    await writeFile(values['bundle-out']!, buildBundle(models));
    if (values['zip-out']) {
      const files = new Map<string, Uint8Array>();
      for (const entry of await readdir(packOut, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        files.set(relative(packOut, path).replaceAll('\\', '/'), await readFile(path));
      }
      await mkdir(dirname(values['zip-out']), { recursive: true });
      await writeFile(values['zip-out'], buildPackZip(files, 'Paradisu models'));
    }
  }
  console.log(`${command === 'build' ? 'Built' : 'Checked'} ${models.length} models`);
  return 0;
}

process.exitCode = await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  return 1;
});
