/** Builds the resource pack of one previewed model. */
import { strToU8, zipSync } from 'fflate';

/** The pack format of Minecraft 26.3 (`version.json` of the server jar). Update it with Minecraft. */
export const PACK_FORMAT: [number, number] = [97, 1];

/** The same files always give the same bytes, so an edit that leaves the pack alone keeps its hash. */
export function buildPack(files: Map<string, Uint8Array>): Uint8Array {
  const mcmeta = {
    pack: { description: 'Paradisu model preview', min_format: PACK_FORMAT, max_format: PACK_FORMAT },
  };
  const entries = [...files, ['pack.mcmeta', strToU8(JSON.stringify(mcmeta))] as const].sort(([a], [b]) =>
    a < b ? -1 : 1,
  );
  // Local time on purpose: zip stores it without a zone, so this writes the same bytes everywhere
  return zipSync(Object.fromEntries(entries), { mtime: new Date(2000, 0, 1), level: 6 });
}
