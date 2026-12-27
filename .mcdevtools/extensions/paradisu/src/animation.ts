/**
 * Animated models in the dev network: extra model folders, `dev animation status` and `dev animation reload`. The
 * build itself is the `devBuild` task of the root `build.gradle.kts`, which `dev start` runs.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { connect } from 'node:net';
import { delimiter, join, relative, resolve } from 'node:path';
import type { ExtensionApi } from '@mcdevtools/cli/extension';
import { keyValue, next, status, step } from '@mcdevtools/cli/output';
import { CONFIG_DIR, ROOT, fail, log, warn } from '@mcdevtools/cli/util';

export const FILE_PORT = 8766;
const PREVIEW_PORT = 8765;

/** Where the build writes, and what the templates point the servers at. */
export const OUTPUT = {
  bundle: join(CONFIG_DIR, '.cache', 'animation', 'bundle.zip'),
  pack: join(CONFIG_DIR, '.cache', 'animation', 'models.zip'),
  plugin: join(ROOT, 'tools', 'blockbench-plugin', 'dist', 'paradisu.js'),
};

/** `[paradisu.animation] models`: folders of `.bbmodel` files built besides the samples, relative to the project. */
function extraModelDirs(api: ExtensionApi): string[] {
  const { animation } = api.settings<{ animation?: { models?: string[] } }>();
  return (animation?.models ?? []).map((dir) => resolve(ROOT, dir));
}

function modelFiles(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter((file) => file.endsWith('.bbmodel')) : [];
}

function listening(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = connect({ port, host: '127.0.0.1' });
    const answer = (open: boolean) => {
      socket.destroy();
      done(open);
    };
    socket.once('connect', () => answer(true));
    socket.once('error', () => answer(false));
  });
}

async function showStatus(api: ExtensionApi): Promise<void> {
  const dirs = [join(CONFIG_DIR, 'models'), join(ROOT, 'integration-tests', 'models'), ...extraModelDirs(api)];
  const problems: string[] = [];
  const rows: [string, string][] = [];
  for (const dir of dirs) {
    const files = modelFiles(dir);
    rows.push([relative(ROOT, dir), files.length > 0 ? files.join(', ') : status('missing')]);
    if (files.length === 0) problems.push(`${relative(ROOT, dir)} has no .bbmodel files`);
  }

  const newest = Math.max(0, ...dirs.flatMap((dir) => modelFiles(dir).map((file) => statSync(join(dir, file)).mtimeMs)));
  for (const [label, path] of Object.entries(OUTPUT)) {
    const built = existsSync(path);
    const stale = built && label !== 'plugin' && statSync(path).mtimeMs < newest;
    rows.push([label, built ? (stale ? 'older than the models' : `built ${statSync(path).mtime.toLocaleTimeString()}`) : status('missing')]);
    if (!built || stale) problems.push(`The ${label} is ${built ? 'out of date' : 'not built'}: run \`dev animation reload\``);
  }

  const serving = await listening(FILE_PORT);
  rows.push(['pack URL', `http://127.0.0.1:${FILE_PORT}/models.zip`]);
  rows.push(['plugin URL', `http://127.0.0.1:${FILE_PORT}/paradisu.js`]);
  rows.push(['preview URL', `ws://127.0.0.1:${PREVIEW_PORT}`]);
  if (!serving) problems.push(`Nothing serves the files on port ${FILE_PORT}: start the proxy (\`dev start\`), and see its log`);
  if (!(await listening(PREVIEW_PORT))) problems.push(`No preview server on port ${PREVIEW_PORT}: start the lobby, and see its log`);

  log(keyValue(rows));
  for (const problem of problems) warn(problem);
  next('dev animation reload');
}

/** Runs a console command through the CLI itself, which knows how to reach an instance. */
function send(instance: string, command: string): void {
  execFileSync(process.execPath, [process.argv[1]!, 'console', instance, '--send', command], { stdio: 'inherit' });
}

async function reload(api: ExtensionApi): Promise<void> {
  step('Building the models and the Blockbench plugin');
  try {
    execFileSync('./gradlew', ['-q', 'animationSamples', 'blockbenchPlugin'], { cwd: ROOT, stdio: 'inherit' });
  } catch {
    fail('The build failed');
  }
  if (!(await listening(FILE_PORT))) {
    log('The network is not running: `dev start` picks up what was built');
    return;
  }
  // The proxy first: the servers' models must not be ahead of the pack
  send('proxy', 'packs reload true');
  for (const instance of api.config.instances.filter((candidate) => candidate.type === 'purpur' && candidate.enabled)) {
    send(instance.name, 'paradisu animation reload');
  }
}

export function registerAnimation(api: ExtensionApi): void {
  // Read by the Gradle build, which the CLI starts
  process.env.PARADISU_MODEL_DIRS = extraModelDirs(api).join(delimiter);
  api.registerCommand({
    name: 'animation status',
    usage: '',
    summary: 'Show the sample models, their addresses and problems',
    run: () => showStatus(api),
  });
  api.registerCommand({
    name: 'animation reload',
    usage: '',
    summary: 'Rebuild the models and load them without a restart',
    run: () => reload(api),
  });
  api.registerHelpSection('Animated models', ['animation']);
}
