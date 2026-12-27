import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ExtensionApi } from '@mcdevtools/cli/extension';
import { CONFIG_DIR, ROOT } from '@mcdevtools/cli/util';

/** The proxy's local file server, which players and Blockbench on this computer download from. */
const FILE_PORT = 8766;

/**
 * Where the build put the sample models (the root `build.gradle.kts`). What was not built is left out, so that a failed
 * build of the samples does not break the network.
 */
function animationVars() {
  const cache = join(CONFIG_DIR, '.cache', 'animation');
  const built = (path: string) => (existsSync(path) ? path : '');
  const pack = built(join(cache, 'models.zip'));
  const packUrls = ['https://github.com/Paradisu/ParadisuResourcePack/releases/latest/download/ParadisuResourcePack.zip'];
  if (pack) packUrls.push(`http://127.0.0.1:${FILE_PORT}/models.zip`);
  return {
    ANIMATION_BUNDLE: built(join(cache, 'bundle.zip')),
    ANIMATION_PACK: pack,
    BLOCKBENCH_PLUGIN: built(join(ROOT, 'tools', 'blockbench-plugin', 'dist', 'paradisu.js')),
    RESOURCE_PACK_URLS: packUrls.map((url) => `'${url}'`).join(', '),
    FILE_PORT: String(FILE_PORT),
  };
}

/**
 * Template variables the Paradisu preset configs use (`.mcdevtools/templates/**`): the per-server context
 * (server / warp / inventory / animation), the proxy's and Limbo's public addresses, and the project name for the MOTDs.
 */
export function registerContextVars(api: ExtensionApi): void {
  api.registerTemplateVars((config, instance, base) => {
    const context = (instance.config.extra.context ?? {}) as { server?: string; warp?: string; inventory?: string; animation?: string };
    const named = (name: string) => config.instances.find((candidate) => candidate.name === name);
    const proxy = named('proxy');
    const limbo = named('limbo');
    const publicOf = (name: string, fallbackPort: number | undefined) => ({
      host: base[`PUBLIC_HOST_${name.toUpperCase()}`] ?? config.public_host,
      port: base[`PUBLIC_PORT_${name.toUpperCase()}`] ?? String(fallbackPort ?? ''),
    });
    const proxyAddress = publicOf('proxy', proxy?.public_port ?? proxy?.port);
    const limboAddress = publicOf('limbo', limbo?.public_port ?? limbo?.port);
    return {
      PROJECT_NAME: 'Paradisu',
      CONTEXT_SERVER: context.server ?? '',
      CONTEXT_WARP: context.warp ?? '',
      CONTEXT_INVENTORY: context.inventory ?? '',
      CONTEXT_ANIMATION: context.animation ?? 'paradisu',
      // The backends cannot share the preview port
      ANIMATION_PREVIEW: String(instance.name === 'lobby'),
      ...animationVars(),
      PROXY_PUBLIC_HOST: proxyAddress.host,
      PROXY_PUBLIC_PORT: proxyAddress.port,
      LIMBO_PORT: String(limbo?.port ?? ''),
      LIMBO_PUBLIC_HOST: limboAddress.host,
      LIMBO_PUBLIC_PORT: limboAddress.port,
    };
  });
}
