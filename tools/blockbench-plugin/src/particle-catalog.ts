/**
 * Complete catalog of all 127 Minecraft Java Edition 26.3 particle types (matching `org.bukkit.Particle`)
 * with authentic vanilla client physics, visual sizing, color palettes, and sprite mappings.
 * Pure TypeScript (no Blockbench globals) so it can be unit-tested and shared.
 */

export type ParticleCategory =
  | 'fire'
  | 'magic'
  | 'water'
  | 'nature'
  | 'combat'
  | 'sculk'
  | 'block_item'
  | 'nether_end'
  | 'ambient';

export type ParticleDataKind =
  | 'void'
  | 'dust'
  | 'dust_transition'
  | 'color'
  | 'spell'
  | 'block'
  | 'item'
  | 'float'
  | 'int'
  | 'vibration'
  | 'trail';

export type VelocityBehavior =
  | 'direct'
  | 'scaled_01'
  | 'crit'
  | 'portal_inward'
  | 'enchant_glyph'
  | 'static_burst'
  | 'drip_fall';

export type SpriteKind =
  | 'dot'
  | 'flame'
  | 'smoke'
  | 'spark'
  | 'heart'
  | 'note'
  | 'bubble'
  | 'drip'
  | 'star'
  | 'leaf'
  | 'ring'
  | 'sweep'
  | 'explosion'
  | 'block_crumb'
  | 'skull'
  | 'glint'
  | 'flash'
  | 'bolt'
  | 'cross'
  | 'snowflake'
  | 'sonic_ring'
  | 'enchant_glyph'
  | 'firefly';

export interface JavaParticleDef {
  id: string;
  label: string;
  category: ParticleCategory;
  dataKind: ParticleDataKind;
  /** Vanilla client lifetime range in ticks [min, max]. */
  lifetimeTicks: [number, number];
  /** Vanilla per-tick Y gravity (+ falls down, - rises up) in blocks/tick². */
  gravity: number;
  /** Vanilla per-tick velocity damping (e.g. 0.96). */
  friction: number;
  velocityBehavior: VelocityBehavior;
  /** Vanilla random initial velocity jitter per axis (blocks/tick). */
  jitter: number;
  /** Base world-space quad size in blocks. */
  baseSize: number;
  sizeCurve: 'constant' | 'shrink' | 'grow' | 'pop' | 'pulse';
  alphaCurve: 'constant' | 'fade_out' | 'fade_in_out';
  defaultColor: string;
  colorPalette?: string[];
  sprite: SpriteKind;
  emissive: boolean;
  flipbookFrames?: number;
}

export const PARTICLE_CATEGORIES: { id: ParticleCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'fire', label: 'Fire & Smoke' },
  { id: 'magic', label: 'Magic & Dust' },
  { id: 'water', label: 'Water & Drip' },
  { id: 'nature', label: 'Nature & Leaves' },
  { id: 'combat', label: 'Combat & Blast' },
  { id: 'sculk', label: 'Sculk & Trial' },
  { id: 'block_item', label: 'Block & Item' },
  { id: 'nether_end', label: 'Nether & End' },
  { id: 'ambient', label: 'Ambient & Misc' },
];

type PartialDef = Omit<JavaParticleDef, 'id' | 'label'> & { label?: string };

function titleCase(shortId: string): string {
  return shortId
    .split('_')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

const DEFAULTS: Record<string, PartialDef> = {
  // --- Fire & Smoke ---
  flame: { category: 'fire', dataKind: 'void', lifetimeTicks: [8, 48], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#ff9426', sprite: 'flame', emissive: true },
  small_flame: { category: 'fire', dataKind: 'void', lifetimeTicks: [8, 48], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.09, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#ff9e32', sprite: 'flame', emissive: true },
  soul_fire_flame: { category: 'fire', dataKind: 'void', lifetimeTicks: [8, 48], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#2ee6f2', sprite: 'flame', emissive: true },
  copper_fire_flame: { category: 'fire', dataKind: 'void', lifetimeTicks: [8, 48], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#3be88c', sprite: 'flame', emissive: true },
  lava: { category: 'fire', dataKind: 'void', lifetimeTicks: [16, 56], gravity: 0.04, friction: 0.999, velocityBehavior: 'direct', jitter: 0.08, baseSize: 0.18, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#ff5511', sprite: 'spark', emissive: true },
  smoke: { category: 'fire', dataKind: 'void', lifetimeTicks: [8, 40], gravity: -0.004, friction: 0.96, velocityBehavior: 'scaled_01', jitter: 0.01, baseSize: 0.22, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#5c5c5c', sprite: 'smoke', emissive: false, flipbookFrames: 4 },
  large_smoke: { category: 'fire', dataKind: 'void', lifetimeTicks: [16, 60], gravity: -0.004, friction: 0.96, velocityBehavior: 'scaled_01', jitter: 0.015, baseSize: 0.48, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#484848', sprite: 'smoke', emissive: false, flipbookFrames: 4 },
  white_smoke: { category: 'fire', dataKind: 'void', lifetimeTicks: [12, 42], gravity: -0.004, friction: 0.96, velocityBehavior: 'scaled_01', jitter: 0.01, baseSize: 0.24, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#e5e7eb', sprite: 'smoke', emissive: false, flipbookFrames: 4 },
  campfire_cosy_smoke: { category: 'fire', dataKind: 'void', lifetimeTicks: [80, 129], gravity: -0.0008, friction: 0.99, velocityBehavior: 'direct', jitter: 0.003, baseSize: 0.65, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#9ca3af', sprite: 'smoke', emissive: false, flipbookFrames: 4 },
  campfire_signal_smoke: { category: 'fire', dataKind: 'void', lifetimeTicks: [280, 329], gravity: -0.0008, friction: 0.99, velocityBehavior: 'direct', jitter: 0.003, baseSize: 0.72, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#9ca3af', sprite: 'smoke', emissive: false, flipbookFrames: 4 },
  poof: { category: 'fire', dataKind: 'void', lifetimeTicks: [8, 24], gravity: -0.004, friction: 0.9, velocityBehavior: 'scaled_01', jitter: 0.04, baseSize: 0.34, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#e2e8f0', sprite: 'smoke', emissive: false, flipbookFrames: 4 },
  cloud: { category: 'fire', dataKind: 'void', lifetimeTicks: [8, 40], gravity: 0, friction: 0.96, velocityBehavior: 'scaled_01', jitter: 0.01, baseSize: 0.45, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#f1f5f9', sprite: 'smoke', emissive: false, flipbookFrames: 4 },
  dust_plume: { category: 'fire', dataKind: 'void', lifetimeTicks: [12, 36], gravity: -0.002, friction: 0.92, velocityBehavior: 'scaled_01', jitter: 0.02, baseSize: 0.32, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#d1d5db', sprite: 'smoke', emissive: false, flipbookFrames: 4 },
  ash: { category: 'fire', dataKind: 'void', lifetimeTicks: [20, 60], gravity: 0.004, friction: 0.96, velocityBehavior: 'direct', jitter: 0.005, baseSize: 0.12, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#71717a', sprite: 'dot', emissive: false },
  white_ash: { category: 'fire', dataKind: 'void', lifetimeTicks: [20, 60], gravity: 0.004, friction: 0.96, velocityBehavior: 'direct', jitter: 0.005, baseSize: 0.12, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#cbd5e1', sprite: 'dot', emissive: false },

  // --- Magic & Dust ---
  dust: { category: 'magic', dataKind: 'dust', lifetimeTicks: [8, 40], gravity: 0, friction: 0.96, velocityBehavior: 'scaled_01', jitter: 0.01, baseSize: 0.18, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#ff3333', sprite: 'smoke', emissive: false },
  dust_color_transition: { category: 'magic', dataKind: 'dust_transition', lifetimeTicks: [8, 40], gravity: 0, friction: 0.96, velocityBehavior: 'scaled_01', jitter: 0.01, baseSize: 0.18, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#38bdf8', sprite: 'smoke', emissive: false },
  entity_effect: { category: 'magic', dataKind: 'color', lifetimeTicks: [16, 40], gravity: -0.004, friction: 0.96, velocityBehavior: 'scaled_01', jitter: 0.02, baseSize: 0.2, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#a855f7', sprite: 'ring', emissive: false },
  effect: { category: 'magic', dataKind: 'spell', lifetimeTicks: [16, 40], gravity: -0.004, friction: 0.96, velocityBehavior: 'scaled_01', jitter: 0.02, baseSize: 0.2, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#f8fafc', sprite: 'ring', emissive: false },
  instant_effect: { category: 'magic', dataKind: 'spell', lifetimeTicks: [16, 40], gravity: -0.004, friction: 0.96, velocityBehavior: 'scaled_01', jitter: 0.02, baseSize: 0.2, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#f8fafc', sprite: 'star', emissive: true },
  witch: { category: 'magic', dataKind: 'void', lifetimeTicks: [16, 40], gravity: -0.004, friction: 0.96, velocityBehavior: 'scaled_01', jitter: 0.02, baseSize: 0.18, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#9333ea', sprite: 'cross', emissive: true },
  enchant: { category: 'magic', dataKind: 'void', lifetimeTicks: [40, 50], gravity: 0, friction: 1.0, velocityBehavior: 'enchant_glyph', jitter: 0, baseSize: 0.16, sizeCurve: 'constant', alphaCurve: 'fade_in_out', defaultColor: '#e2e8f0', sprite: 'enchant_glyph', emissive: true },
  end_rod: { category: 'magic', dataKind: 'void', lifetimeTicks: [60, 72], gravity: 0.001, friction: 0.92, velocityBehavior: 'direct', jitter: 0.008, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#ffffff', sprite: 'glint', emissive: true },
  firework: { category: 'magic', dataKind: 'void', lifetimeTicks: [48, 60], gravity: 0.004, friction: 0.91, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.2, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#f8fafc', sprite: 'spark', emissive: true },
  flash: { category: 'magic', dataKind: 'color', lifetimeTicks: [4, 4], gravity: 0, friction: 1, velocityBehavior: 'static_burst', jitter: 0, baseSize: 1.6, sizeCurve: 'pulse', alphaCurve: 'fade_out', defaultColor: '#ffffff', sprite: 'flash', emissive: true },
  totem_of_undying: { category: 'magic', dataKind: 'void', lifetimeTicks: [60, 72], gravity: 0.005, friction: 0.91, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.18, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#4ade80', colorPalette: ['#4ade80', '#facc15', '#86efac', '#fef08a'], sprite: 'spark', emissive: true },
  electric_spark: { category: 'magic', dataKind: 'void', lifetimeTicks: [10, 26], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#fef08a', sprite: 'bolt', emissive: true },
  glow: { category: 'magic', dataKind: 'void', lifetimeTicks: [12, 30], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_in_out', defaultColor: '#2dd4bf', sprite: 'glint', emissive: true },
  wax_on: { category: 'magic', dataKind: 'void', lifetimeTicks: [12, 30], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#fb923c', sprite: 'glint', emissive: true },
  wax_off: { category: 'magic', dataKind: 'void', lifetimeTicks: [12, 30], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#e2e8f0', sprite: 'glint', emissive: true },
  scrape: { category: 'magic', dataKind: 'void', lifetimeTicks: [12, 30], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#5eead4', sprite: 'glint', emissive: true },
  trail: { category: 'magic', dataKind: 'trail', lifetimeTicks: [20, 20], gravity: 0, friction: 1, velocityBehavior: 'direct', jitter: 0, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#fbbf24', sprite: 'spark', emissive: true },
  vibration: { category: 'magic', dataKind: 'vibration', lifetimeTicks: [20, 20], gravity: 0, friction: 1, velocityBehavior: 'direct', jitter: 0, baseSize: 0.25, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#2dd4bf', sprite: 'ring', emissive: true },

  // --- Water & Drip ---
  bubble: { category: 'water', dataKind: 'void', lifetimeTicks: [16, 48], gravity: -0.004, friction: 0.85, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.16, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#93c5fd', sprite: 'bubble', emissive: false },
  bubble_pop: { category: 'water', dataKind: 'void', lifetimeTicks: [6, 10], gravity: -0.002, friction: 0.9, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.22, sizeCurve: 'pop', alphaCurve: 'fade_out', defaultColor: '#bfdbfe', sprite: 'ring', emissive: false },
  bubble_column_up: { category: 'water', dataKind: 'void', lifetimeTicks: [16, 40], gravity: -0.006, friction: 0.85, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.18, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#93c5fd', sprite: 'bubble', emissive: false },
  current_down: { category: 'water', dataKind: 'void', lifetimeTicks: [16, 40], gravity: 0.004, friction: 0.9, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.16, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#60a5fa', sprite: 'bubble', emissive: false },
  splash: { category: 'water', dataKind: 'void', lifetimeTicks: [12, 32], gravity: 0.04, friction: 0.98, velocityBehavior: 'direct', jitter: 0.04, baseSize: 0.16, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#60a5fa', sprite: 'drip', emissive: false },
  rain: { category: 'water', dataKind: 'void', lifetimeTicks: [8, 24], gravity: 0.04, friction: 0.98, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#60a5fa', sprite: 'drip', emissive: false },
  fishing: { category: 'water', dataKind: 'void', lifetimeTicks: [10, 24], gravity: 0.04, friction: 0.98, velocityBehavior: 'direct', jitter: 0.03, baseSize: 0.16, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#93c5fd', sprite: 'drip', emissive: false },
  underwater: { category: 'water', dataKind: 'void', lifetimeTicks: [20, 60], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.005, baseSize: 0.1, sizeCurve: 'constant', alphaCurve: 'fade_in_out', defaultColor: '#3b82f6', sprite: 'dot', emissive: false },
  dolphin: { category: 'water', dataKind: 'void', lifetimeTicks: [12, 28], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#7dd3fc', sprite: 'dot', emissive: false },
  nautilus: { category: 'water', dataKind: 'void', lifetimeTicks: [40, 50], gravity: 0, friction: 1.0, velocityBehavior: 'enchant_glyph', jitter: 0, baseSize: 0.16, sizeCurve: 'constant', alphaCurve: 'fade_in_out', defaultColor: '#bae6fd', sprite: 'ring', emissive: true },
  squid_ink: { category: 'water', dataKind: 'void', lifetimeTicks: [20, 48], gravity: 0.001, friction: 0.92, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.3, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#1e293b', sprite: 'smoke', emissive: false },
  glow_squid_ink: { category: 'water', dataKind: 'void', lifetimeTicks: [20, 48], gravity: 0.001, friction: 0.92, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.3, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#2dd4bf', sprite: 'smoke', emissive: true },
  dripping_water: { category: 'water', dataKind: 'void', lifetimeTicks: [40, 40], gravity: 0.002, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#3b82f6', sprite: 'drip', emissive: false },
  falling_water: { category: 'water', dataKind: 'void', lifetimeTicks: [24, 48], gravity: 0.03, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#3b82f6', sprite: 'drip', emissive: false },
  dripping_dripstone_water: { category: 'water', dataKind: 'void', lifetimeTicks: [40, 40], gravity: 0.002, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#60a5fa', sprite: 'drip', emissive: false },
  falling_dripstone_water: { category: 'water', dataKind: 'void', lifetimeTicks: [24, 48], gravity: 0.03, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#60a5fa', sprite: 'drip', emissive: false },
  dripping_lava: { category: 'water', dataKind: 'void', lifetimeTicks: [40, 40], gravity: 0.002, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#f97316', sprite: 'drip', emissive: true },
  falling_lava: { category: 'water', dataKind: 'void', lifetimeTicks: [24, 48], gravity: 0.03, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#f97316', sprite: 'drip', emissive: true },
  landing_lava: { category: 'water', dataKind: 'void', lifetimeTicks: [16, 28], gravity: 0, friction: 0.98, velocityBehavior: 'static_burst', jitter: 0, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#f97316', sprite: 'dot', emissive: true },
  dripping_dripstone_lava: { category: 'water', dataKind: 'void', lifetimeTicks: [40, 40], gravity: 0.002, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#ea580c', sprite: 'drip', emissive: true },
  falling_dripstone_lava: { category: 'water', dataKind: 'void', lifetimeTicks: [24, 48], gravity: 0.03, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#ea580c', sprite: 'drip', emissive: true },
  dripping_honey: { category: 'water', dataKind: 'void', lifetimeTicks: [40, 40], gravity: 0.002, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#f59e0b', sprite: 'drip', emissive: false },
  falling_honey: { category: 'water', dataKind: 'void', lifetimeTicks: [24, 48], gravity: 0.015, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#f59e0b', sprite: 'drip', emissive: false },
  landing_honey: { category: 'water', dataKind: 'void', lifetimeTicks: [16, 28], gravity: 0, friction: 0.98, velocityBehavior: 'static_burst', jitter: 0, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#f59e0b', sprite: 'dot', emissive: false },
  falling_nectar: { category: 'water', dataKind: 'void', lifetimeTicks: [24, 48], gravity: 0.012, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.12, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#fde047', sprite: 'dot', emissive: false },
  dripping_obsidian_tear: { category: 'water', dataKind: 'void', lifetimeTicks: [40, 40], gravity: 0.002, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#a855f7', sprite: 'drip', emissive: true },
  falling_obsidian_tear: { category: 'water', dataKind: 'void', lifetimeTicks: [24, 48], gravity: 0.03, friction: 0.98, velocityBehavior: 'drip_fall', jitter: 0, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#a855f7', sprite: 'drip', emissive: true },
  landing_obsidian_tear: { category: 'water', dataKind: 'void', lifetimeTicks: [16, 28], gravity: 0, friction: 0.98, velocityBehavior: 'static_burst', jitter: 0, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#a855f7', sprite: 'dot', emissive: true },
  geyser: { category: 'water', dataKind: 'void', lifetimeTicks: [16, 36], gravity: -0.02, friction: 0.96, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.3, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#cbd5e1', sprite: 'smoke', emissive: false },
  geyser_base: { category: 'water', dataKind: 'void', lifetimeTicks: [12, 24], gravity: -0.005, friction: 0.94, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.24, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#94a3b8', sprite: 'bubble', emissive: false },
  geyser_plume: { category: 'water', dataKind: 'void', lifetimeTicks: [24, 52], gravity: -0.025, friction: 0.96, velocityBehavior: 'direct', jitter: 0.025, baseSize: 0.42, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#e2e8f0', sprite: 'smoke', emissive: false },
  geyser_poof: { category: 'water', dataKind: 'void', lifetimeTicks: [12, 28], gravity: -0.004, friction: 0.9, velocityBehavior: 'scaled_01', jitter: 0.03, baseSize: 0.36, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#f1f5f9', sprite: 'smoke', emissive: false },

  // --- Nature & Leaves ---
  cherry_leaves: { category: 'nature', dataKind: 'void', lifetimeTicks: [120, 200], gravity: 0.0025, friction: 0.98, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.18, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#f9a8d4', colorPalette: ['#fbcfe8', '#f9a8d4', '#f472b6'], sprite: 'leaf', emissive: false },
  pale_oak_leaves: { category: 'nature', dataKind: 'void', lifetimeTicks: [120, 200], gravity: 0.0025, friction: 0.98, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.18, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#cbd5e1', colorPalette: ['#e2e8f0', '#cbd5e1', '#94a3b8'], sprite: 'leaf', emissive: false },
  red_poplar_leaves: { category: 'nature', dataKind: 'void', lifetimeTicks: [120, 200], gravity: 0.0025, friction: 0.98, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.18, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#ef4444', colorPalette: ['#f87171', '#ef4444', '#dc2626'], sprite: 'leaf', emissive: false },
  orange_poplar_leaves: { category: 'nature', dataKind: 'void', lifetimeTicks: [120, 200], gravity: 0.0025, friction: 0.98, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.18, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#f97316', colorPalette: ['#fb923c', '#f97316', '#ea580c'], sprite: 'leaf', emissive: false },
  yellow_poplar_leaves: { category: 'nature', dataKind: 'void', lifetimeTicks: [120, 200], gravity: 0.0025, friction: 0.98, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.18, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#eab308', colorPalette: ['#fde047', '#facc15', '#eab308'], sprite: 'leaf', emissive: false },
  tinted_leaves: { category: 'nature', dataKind: 'color', lifetimeTicks: [120, 200], gravity: 0.0025, friction: 0.98, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.18, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#4ade80', sprite: 'leaf', emissive: false },
  snowflake: { category: 'nature', dataKind: 'void', lifetimeTicks: [40, 100], gravity: 0.003, friction: 0.96, velocityBehavior: 'direct', jitter: 0.015, baseSize: 0.18, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#f8fafc', sprite: 'snowflake', emissive: false },
  spore_blossom_air: { category: 'nature', dataKind: 'void', lifetimeTicks: [40, 100], gravity: 0.0005, friction: 0.98, velocityBehavior: 'direct', jitter: 0.008, baseSize: 0.12, sizeCurve: 'constant', alphaCurve: 'fade_in_out', defaultColor: '#86efac', sprite: 'dot', emissive: false },
  falling_spore_blossom: { category: 'nature', dataKind: 'void', lifetimeTicks: [40, 80], gravity: 0.004, friction: 0.98, velocityBehavior: 'direct', jitter: 0.005, baseSize: 0.12, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#4ade80', sprite: 'dot', emissive: false },
  firefly: { category: 'nature', dataKind: 'void', lifetimeTicks: [36, 120], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.012, baseSize: 0.14, sizeCurve: 'pulse', alphaCurve: 'fade_in_out', defaultColor: '#d9f99d', sprite: 'firefly', emissive: true },
  composter: { category: 'nature', dataKind: 'void', lifetimeTicks: [16, 36], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.18, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#22c55e', sprite: 'star', emissive: false },
  mycelium: { category: 'nature', dataKind: 'void', lifetimeTicks: [20, 40], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.008, baseSize: 0.1, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#a78bfa', sprite: 'dot', emissive: false },

  // --- Combat & Blast ---
  crit: { category: 'combat', dataKind: 'void', lifetimeTicks: [8, 22], gravity: 0.02, friction: 0.7, velocityBehavior: 'crit', jitter: 0.04, baseSize: 0.18, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#fde68a', sprite: 'star', emissive: false },
  enchanted_hit: { category: 'combat', dataKind: 'void', lifetimeTicks: [8, 22], gravity: 0.02, friction: 0.7, velocityBehavior: 'crit', jitter: 0.04, baseSize: 0.18, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#38bdf8', sprite: 'star', emissive: true },
  damage_indicator: { category: 'combat', dataKind: 'void', lifetimeTicks: [12, 24], gravity: 0.02, friction: 0.7, velocityBehavior: 'crit', jitter: 0.04, baseSize: 0.22, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#991b1b', sprite: 'heart', emissive: false },
  sweep_attack: { category: 'combat', dataKind: 'void', lifetimeTicks: [4, 6], gravity: 0, friction: 1, velocityBehavior: 'static_burst', jitter: 0, baseSize: 0.9, sizeCurve: 'pop', alphaCurve: 'fade_out', defaultColor: '#f8fafc', sprite: 'sweep', emissive: true, flipbookFrames: 4 },
  explosion: { category: 'combat', dataKind: 'void', lifetimeTicks: [6, 16], gravity: 0, friction: 1, velocityBehavior: 'static_burst', jitter: 0, baseSize: 1.0, sizeCurve: 'pop', alphaCurve: 'fade_out', defaultColor: '#e2e8f0', sprite: 'explosion', emissive: false, flipbookFrames: 4 },
  explosion_emitter: { category: 'combat', dataKind: 'void', lifetimeTicks: [10, 18], gravity: 0, friction: 1, velocityBehavior: 'static_burst', jitter: 0, baseSize: 1.5, sizeCurve: 'pop', alphaCurve: 'fade_out', defaultColor: '#cbd5e1', sprite: 'explosion', emissive: false, flipbookFrames: 4 },
  gust: { category: 'combat', dataKind: 'void', lifetimeTicks: [8, 16], gravity: 0, friction: 0.95, velocityBehavior: 'static_burst', jitter: 0, baseSize: 0.9, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#e2e8f0', sprite: 'ring', emissive: false, flipbookFrames: 4 },
  small_gust: { category: 'combat', dataKind: 'void', lifetimeTicks: [6, 12], gravity: 0, friction: 0.95, velocityBehavior: 'static_burst', jitter: 0, baseSize: 0.45, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#e2e8f0', sprite: 'ring', emissive: false, flipbookFrames: 4 },
  gust_emitter_large: { category: 'combat', dataKind: 'void', lifetimeTicks: [10, 18], gravity: 0, friction: 0.95, velocityBehavior: 'static_burst', jitter: 0, baseSize: 1.3, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#f1f5f9', sprite: 'ring', emissive: false, flipbookFrames: 4 },
  gust_emitter_small: { category: 'combat', dataKind: 'void', lifetimeTicks: [8, 14], gravity: 0, friction: 0.95, velocityBehavior: 'static_burst', jitter: 0, baseSize: 0.65, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#f1f5f9', sprite: 'ring', emissive: false, flipbookFrames: 4 },
  spit: { category: 'combat', dataKind: 'void', lifetimeTicks: [10, 24], gravity: 0.03, friction: 0.96, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.22, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#f8fafc', sprite: 'smoke', emissive: false },
  sneeze: { category: 'combat', dataKind: 'void', lifetimeTicks: [12, 32], gravity: 0.002, friction: 0.92, velocityBehavior: 'direct', jitter: 0.02, baseSize: 0.28, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#86efac', sprite: 'smoke', emissive: false },
  elder_guardian: { category: 'combat', dataKind: 'void', lifetimeTicks: [30, 30], gravity: 0, friction: 1, velocityBehavior: 'static_burst', jitter: 0, baseSize: 1.4, sizeCurve: 'pulse', alphaCurve: 'fade_in_out', defaultColor: '#94a3b8', sprite: 'skull', emissive: false },

  // --- Sculk & Trial ---
  sonic_boom: { category: 'sculk', dataKind: 'void', lifetimeTicks: [16, 16], gravity: 0, friction: 1, velocityBehavior: 'static_burst', jitter: 0, baseSize: 1.5, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#22d3ee', sprite: 'sonic_ring', emissive: true, flipbookFrames: 4 },
  sculk_soul: { category: 'sculk', dataKind: 'void', lifetimeTicks: [16, 36], gravity: -0.003, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.24, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#22d3ee', sprite: 'skull', emissive: true },
  sculk_charge: { category: 'sculk', dataKind: 'float', lifetimeTicks: [16, 28], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.005, baseSize: 0.26, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#06b6d4', sprite: 'ring', emissive: true, flipbookFrames: 4 },
  sculk_charge_pop: { category: 'sculk', dataKind: 'void', lifetimeTicks: [10, 18], gravity: 0, friction: 0.94, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.22, sizeCurve: 'pop', alphaCurve: 'fade_out', defaultColor: '#22d3ee', sprite: 'ring', emissive: true },
  shriek: { category: 'sculk', dataKind: 'int', lifetimeTicks: [30, 30], gravity: -0.004, friction: 0.98, velocityBehavior: 'static_burst', jitter: 0, baseSize: 0.85, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#0891b2', sprite: 'sonic_ring', emissive: true },
  trial_spawner_detection: { category: 'sculk', dataKind: 'void', lifetimeTicks: [16, 36], gravity: -0.002, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.22, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#fb923c', sprite: 'flame', emissive: true },
  trial_spawner_detection_ominous: { category: 'sculk', dataKind: 'void', lifetimeTicks: [16, 36], gravity: -0.002, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.22, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#22d3ee', sprite: 'flame', emissive: true },
  vault_connection: { category: 'sculk', dataKind: 'void', lifetimeTicks: [30, 45], gravity: 0, friction: 1.0, velocityBehavior: 'enchant_glyph', jitter: 0, baseSize: 0.18, sizeCurve: 'constant', alphaCurve: 'fade_in_out', defaultColor: '#fb923c', sprite: 'spark', emissive: true },
  ominous_spawning: { category: 'sculk', dataKind: 'void', lifetimeTicks: [24, 40], gravity: 0, friction: 0.96, velocityBehavior: 'enchant_glyph', jitter: 0.01, baseSize: 0.18, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#06b6d4', sprite: 'spark', emissive: true },
  raid_omen: { category: 'sculk', dataKind: 'void', lifetimeTicks: [16, 36], gravity: -0.003, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.24, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#ef4444', sprite: 'skull', emissive: true },
  trial_omen: { category: 'sculk', dataKind: 'void', lifetimeTicks: [16, 36], gravity: -0.003, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.24, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#22d3ee', sprite: 'skull', emissive: true },
  infested: { category: 'sculk', dataKind: 'void', lifetimeTicks: [14, 30], gravity: 0.005, friction: 0.95, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.18, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#64748b', sprite: 'cross', emissive: false },

  // --- Block & Item ---
  block: { category: 'block_item', dataKind: 'block', lifetimeTicks: [12, 36], gravity: 0.04, friction: 0.98, velocityBehavior: 'direct', jitter: 0.05, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#9ca3af', sprite: 'block_crumb', emissive: false },
  block_marker: { category: 'block_item', dataKind: 'block', lifetimeTicks: [80, 80], gravity: 0, friction: 1, velocityBehavior: 'static_burst', jitter: 0, baseSize: 0.55, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#94a3b8', sprite: 'block_crumb', emissive: false },
  falling_dust: { category: 'block_item', dataKind: 'block', lifetimeTicks: [60, 100], gravity: 0.01, friction: 0.98, velocityBehavior: 'direct', jitter: 0.005, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#d6d3d1', sprite: 'block_crumb', emissive: false },
  dust_pillar: { category: 'block_item', dataKind: 'block', lifetimeTicks: [16, 40], gravity: 0.035, friction: 0.96, velocityBehavior: 'direct', jitter: 0.04, baseSize: 0.16, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#a8a29e', sprite: 'block_crumb', emissive: false },
  block_crumble: { category: 'block_item', dataKind: 'block', lifetimeTicks: [14, 34], gravity: 0.035, friction: 0.96, velocityBehavior: 'direct', jitter: 0.04, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#9ca3af', sprite: 'block_crumb', emissive: false },
  item: { category: 'block_item', dataKind: 'item', lifetimeTicks: [12, 36], gravity: 0.04, friction: 0.98, velocityBehavior: 'direct', jitter: 0.05, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#cbd5e1', sprite: 'block_crumb', emissive: false },
  item_snowball: { category: 'block_item', dataKind: 'void', lifetimeTicks: [12, 32], gravity: 0.04, friction: 0.98, velocityBehavior: 'direct', jitter: 0.05, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#f8fafc', sprite: 'block_crumb', emissive: false },
  item_slime: { category: 'block_item', dataKind: 'void', lifetimeTicks: [12, 32], gravity: 0.04, friction: 0.98, velocityBehavior: 'direct', jitter: 0.05, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'constant', defaultColor: '#84cc16', sprite: 'block_crumb', emissive: false },
  item_cobweb: { category: 'block_item', dataKind: 'void', lifetimeTicks: [14, 34], gravity: 0.02, friction: 0.96, velocityBehavior: 'direct', jitter: 0.03, baseSize: 0.16, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#f1f5f9', sprite: 'cross', emissive: false },
  egg_crack: { category: 'block_item', dataKind: 'void', lifetimeTicks: [12, 28], gravity: 0.03, friction: 0.96, velocityBehavior: 'direct', jitter: 0.04, baseSize: 0.14, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#fef3c7', sprite: 'block_crumb', emissive: false },

  // --- Nether & End ---
  portal: { category: 'nether_end', dataKind: 'void', lifetimeTicks: [40, 48], gravity: 0, friction: 1.0, velocityBehavior: 'portal_inward', jitter: 0, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'constant', defaultColor: '#a855f7', colorPalette: ['#a855f7', '#c084fc', '#9333ea'], sprite: 'dot', emissive: true },
  reverse_portal: { category: 'nether_end', dataKind: 'void', lifetimeTicks: [40, 60], gravity: 0, friction: 0.98, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.16, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#a855f7', colorPalette: ['#a855f7', '#c084fc', '#7e22ce'], sprite: 'dot', emissive: true },
  dragon_breath: { category: 'nether_end', dataKind: 'float', lifetimeTicks: [20, 40], gravity: -0.002, friction: 0.96, velocityBehavior: 'direct', jitter: 0.015, baseSize: 0.24, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#d946ef', sprite: 'smoke', emissive: true },
  crimson_spore: { category: 'nether_end', dataKind: 'void', lifetimeTicks: [20, 60], gravity: 0.001, friction: 0.98, velocityBehavior: 'direct', jitter: 0.008, baseSize: 0.12, sizeCurve: 'constant', alphaCurve: 'fade_in_out', defaultColor: '#dc2626', sprite: 'dot', emissive: false },
  warped_spore: { category: 'nether_end', dataKind: 'void', lifetimeTicks: [20, 60], gravity: 0.001, friction: 0.98, velocityBehavior: 'direct', jitter: 0.008, baseSize: 0.12, sizeCurve: 'constant', alphaCurve: 'fade_in_out', defaultColor: '#14b8a6', sprite: 'dot', emissive: false },
  soul: { category: 'nether_end', dataKind: 'void', lifetimeTicks: [16, 32], gravity: -0.003, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.26, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#38bdf8', sprite: 'skull', emissive: true, flipbookFrames: 4 },

  // --- Ambient & Misc ---
  heart: { category: 'ambient', dataKind: 'void', lifetimeTicks: [16, 16], gravity: -0.004, friction: 0.86, velocityBehavior: 'static_burst', jitter: 0.01, baseSize: 0.28, sizeCurve: 'pop', alphaCurve: 'constant', defaultColor: '#ef4444', sprite: 'heart', emissive: false },
  angry_villager: { category: 'ambient', dataKind: 'void', lifetimeTicks: [16, 24], gravity: -0.002, friction: 0.86, velocityBehavior: 'static_burst', jitter: 0.01, baseSize: 0.28, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#f97316', sprite: 'bolt', emissive: false },
  happy_villager: { category: 'ambient', dataKind: 'void', lifetimeTicks: [20, 32], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.2, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#4ade80', sprite: 'star', emissive: false },
  note: { category: 'ambient', dataKind: 'void', lifetimeTicks: [6, 6], gravity: -0.01, friction: 0.66, velocityBehavior: 'static_burst', jitter: 0, baseSize: 0.28, sizeCurve: 'pop', alphaCurve: 'constant', defaultColor: '#4ade80', colorPalette: ['#ef4444', '#f97316', '#facc15', '#4ade80', '#38bdf8', '#a855f7', '#ec4899'], sprite: 'note', emissive: true },
  pause_mob_growth: { category: 'ambient', dataKind: 'void', lifetimeTicks: [16, 30], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.2, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#fde047', sprite: 'star', emissive: true },
  reset_mob_growth: { category: 'ambient', dataKind: 'void', lifetimeTicks: [16, 30], gravity: 0, friction: 0.96, velocityBehavior: 'direct', jitter: 0.01, baseSize: 0.2, sizeCurve: 'shrink', alphaCurve: 'fade_out', defaultColor: '#38bdf8', sprite: 'star', emissive: true },
  noxious_gas: { category: 'ambient', dataKind: 'void', lifetimeTicks: [24, 52], gravity: -0.003, friction: 0.95, velocityBehavior: 'scaled_01', jitter: 0.015, baseSize: 0.3, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#a3e635', sprite: 'smoke', emissive: false },
  noxious_gas_cloud: { category: 'ambient', dataKind: 'void', lifetimeTicks: [32, 64], gravity: -0.002, friction: 0.95, velocityBehavior: 'scaled_01', jitter: 0.02, baseSize: 0.5, sizeCurve: 'grow', alphaCurve: 'fade_out', defaultColor: '#84cc16', sprite: 'smoke', emissive: false },
  sulfur_cube_goo: { category: 'ambient', dataKind: 'void', lifetimeTicks: [14, 34], gravity: 0.035, friction: 0.96, velocityBehavior: 'direct', jitter: 0.03, baseSize: 0.16, sizeCurve: 'constant', alphaCurve: 'fade_out', defaultColor: '#eab308', sprite: 'drip', emissive: false },
  sulfur_bubbles: { category: 'ambient', dataKind: 'void', lifetimeTicks: [16, 40], gravity: -0.005, friction: 0.9, velocityBehavior: 'direct', jitter: 0.015, baseSize: 0.18, sizeCurve: 'pop', alphaCurve: 'fade_out', defaultColor: '#facc15', sprite: 'bubble', emissive: false },
};

export const JAVA_PARTICLE_CATALOG: JavaParticleDef[] = Object.entries(DEFAULTS).map(([shortId, def]) => ({
  id: `minecraft:${shortId}`,
  label: def.label ?? titleCase(shortId),
  ...def,
}));

const BY_SHORT_ID = new Map<string, JavaParticleDef>(
  JAVA_PARTICLE_CATALOG.map(def => [def.id.slice('minecraft:'.length), def]),
);

const FALLBACK_DEF: JavaParticleDef = {
  id: 'minecraft:flame',
  label: 'Custom Particle',
  category: 'ambient',
  dataKind: 'void',
  lifetimeTicks: [16, 32],
  gravity: 0,
  friction: 0.96,
  velocityBehavior: 'direct',
  jitter: 0.01,
  baseSize: 0.18,
  sizeCurve: 'shrink',
  alphaCurve: 'fade_out',
  defaultColor: '#f8fafc',
  sprite: 'dot',
  emissive: false,
};

/** Looks up the authentic Java Edition 26.3 particle definition for any particle ID. */
export function getParticleDef(particleId: string): JavaParticleDef {
  const short = particleId.trim().toLowerCase().replace(/^minecraft:/, '');
  return BY_SHORT_ID.get(short) ?? { ...FALLBACK_DEF, id: particleId, label: titleCase(short || 'custom') };
}

/** Filters the Java particle catalog by search query and optional category. */
export function searchParticles(query: string, category: ParticleCategory | 'all' = 'all'): JavaParticleDef[] {
  const q = query.trim().toLowerCase();
  return JAVA_PARTICLE_CATALOG.filter(def => {
    if (category !== 'all' && def.category !== category) return false;
    if (!q) return true;
    return def.id.includes(q) || def.label.toLowerCase().includes(q) || def.category.includes(q);
  });
}
