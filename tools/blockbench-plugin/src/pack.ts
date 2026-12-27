/** Builds the resource pack of one previewed model. */
import { buildPackZip } from '@paradisu/animation-format';

export { PACK_FORMAT } from '@paradisu/animation-format';

/** The same files always give the same bytes, so an edit that leaves the pack alone keeps its hash. */
export function buildPack(files: Map<string, Uint8Array>): Uint8Array {
  return buildPackZip(files, 'Paradisu model preview');
}
