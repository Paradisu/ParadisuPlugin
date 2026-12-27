/** Name rules shared by validation and export. Bone tags follow BetterModel's `BoneTagRegistry`. */

/** Tags whose bone shows an entity's item or a player's limb, so it gets no model of its own. */
const ITEM_TAGS = new Set([
  'pli', 'li', 'pri', 'ri', 'ph', 'pra', 'prfa', 'pla', 'plfa', 'phip', 'pw', 'pc', 'prl', 'prfl', 'pll', 'plfl', 'cape',
]);
const TAGS = new Set([...ITEM_TAGS, 'h', 'hi', 'b', 'ob', 'p', 'sp', 'tag', 'mtag', 'ptag', 'glow']);

export const NAME_PATTERN = /^[a-z0-9_.]+$/;

/** The tags prefixing a bone name, e.g. `glow_lamp` -> `glow`. The last part is never a tag. */
export function boneTags(name: string): string[] {
  const parts = name.toLowerCase().split('_');
  const tags: string[] = [];
  for (const part of parts.slice(0, -1)) {
    if (!TAGS.has(part)) break;
    tags.push(part);
  }
  return tags;
}

export function isItemBone(name: string): boolean {
  return boneTags(name).some(tag => ITEM_TAGS.has(tag));
}

export function textureStem(name: string): string {
  const dot = name.lastIndexOf('.');
  return (dot >= 0 ? name.slice(0, dot) : name).toLowerCase();
}
