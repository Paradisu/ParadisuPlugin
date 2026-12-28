/**
 * Snowstorm-inspired Java Edition particle effect schema, validator, and Bedrock `.particle.json` importer.
 * Pure TypeScript (no Node or Blockbench APIs).
 */
import type { Issue, Vec3 } from './types.ts';

export type EmitterRateMode = 'instant' | 'steady';
export type EmitterShapeType = 'point' | 'sphere' | 'box' | 'disc' | 'ring' | 'line';
export type MotionMode = 'velocity' | 'parametric';
export type MotionDirection = 'outward' | 'inward' | 'custom';

export interface ColorGradientStop {
  stop: number;
  color: string;
}

export interface JavaParticleData {
  color?: string;
  toColor?: string;
  colorGradient?: ColorGradientStop[];
  scale?: number;
  block?: string;
  item?: string;
  roll?: number;
  delay?: number;
  /** Spell/dragon_breath power multiplier (Minecraft 26.3). */
  power?: number;
  /** Target offset in blocks for trail / vibration particles. */
  target?: Vec3;
  /** Travel duration in ticks for trail / vibration particles. */
  durationTicks?: number;
}

export interface JavaParticleEffect {
  name: string;
  particle: string;
  data?: JavaParticleData;
  force?: boolean;
  emitter: {
    duration: number;
    rateMode: EmitterRateMode;
    count: number;
    maxParticles?: number;
    shape: {
      type: EmitterShapeType;
      offset?: Vec3;
      radius?: number;
      halfExtents?: Vec3;
      endOffset?: Vec3;
      surfaceOnly?: boolean;
      plane?: 'xy' | 'xz' | 'yz';
    };
  };
  motion: {
    mode: MotionMode;
    direction?: MotionDirection;
    vector?: Vec3;
    speed?: number;
    spread?: number;
    gravity?: number;
    drag?: number;
    orbitSpeed?: number;
    particleLifetime?: number;
    sampleIntervalTicks?: number;
  };
  seed?: number;
}

const RESOURCE_ID = /^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/;
const HEX_COLOR = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SHAPES = new Set<string>(['point', 'sphere', 'box', 'disc', 'ring', 'line']);
const RATE_MODES = new Set<string>(['instant', 'steady']);
const MOTION_MODES = new Set<string>(['velocity', 'parametric']);
const MAX_EFFECT_SPAWNS = 500;

export function defaultParticleEffect(name: string): JavaParticleEffect {
  return {
    name,
    particle: 'minecraft:flame',
    force: false,
    emitter: {
      duration: 1,
      rateMode: 'steady',
      count: 15,
      maxParticles: 100,
      shape: { type: 'point', offset: [0, 0, 0], radius: 0.5, plane: 'xz' },
    },
    motion: {
      mode: 'velocity',
      direction: 'outward',
      vector: [0, 1, 0],
      speed: 0.1,
      spread: 15,
      gravity: 0,
      drag: 0,
      orbitSpeed: 0,
      particleLifetime: 1,
      sampleIntervalTicks: 2,
    },
    seed: 1337,
  };
}

/** Validates particle presets and normalizes resource IDs. */
export function validateParticleEffects(
  raw: Record<string, JavaParticleEffect> | undefined,
  issues: Issue[],
): Record<string, JavaParticleEffect> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Record<string, JavaParticleEffect> = {};
  for (const [key, effect] of Object.entries(raw)) {
    if (!effect || typeof effect !== 'object') continue;
    const at = `Particle preset \`${key}\``;
    const particle = String(effect.particle ?? '').trim();
    if (!RESOURCE_ID.test(particle)) {
      issues.push({ severity: 'error', message: `${at}: "${particle}" is not a valid Minecraft particle id` });
      continue;
    }
    const normalizedParticle = particle.includes(':') ? particle : `minecraft:${particle}`;
    if (effect.data?.color && !HEX_COLOR.test(effect.data.color)) {
      issues.push({ severity: 'error', message: `${at}: color "${effect.data.color}" must be #RRGGBB or #AARRGGBB` });
    }
    if (effect.data?.toColor && !HEX_COLOR.test(effect.data.toColor)) {
      issues.push({ severity: 'error', message: `${at}: toColor "${effect.data.toColor}" must be #RRGGBB or #AARRGGBB` });
    }
    if (effect.data?.power !== undefined && (!Number.isFinite(Number(effect.data.power)) || Number(effect.data.power) < 0)) {
      issues.push({ severity: 'error', message: `${at}: power must be a non-negative number` });
    }
    if (effect.data?.colorGradient) {
      for (const stop of effect.data.colorGradient) {
        if (!HEX_COLOR.test(stop.color)) {
          issues.push({ severity: 'error', message: `${at}: gradient color "${stop.color}" must be #RRGGBB or #AARRGGBB` });
        }
      }
    }
    const rateMode = effect.emitter?.rateMode ?? 'instant';
    if (!RATE_MODES.has(rateMode)) {
      issues.push({ severity: 'error', message: `${at}: unknown emitter rateMode "${rateMode}"` });
    }
    const shapeType = effect.emitter?.shape?.type ?? 'point';
    if (!SHAPES.has(shapeType)) {
      issues.push({ severity: 'error', message: `${at}: unknown emitter shape "${shapeType}"` });
    }
    const motionMode = effect.motion?.mode ?? 'velocity';
    if (!MOTION_MODES.has(motionMode)) {
      issues.push({ severity: 'error', message: `${at}: unknown motion mode "${motionMode}"` });
    }
    const duration = Number(effect.emitter?.duration ?? 0);
    const count = Number(effect.emitter?.count ?? 1);
    if (!Number.isFinite(duration) || duration < 0 || !Number.isFinite(count) || count < 0) {
      issues.push({ severity: 'error', message: `${at}: duration and count must be non-negative numbers` });
    }
    const estimated = rateMode === 'instant' ? count : Math.ceil(count * Math.max(0.05, duration));
    if (estimated > MAX_EFFECT_SPAWNS) {
      issues.push({
        severity: 'warning',
        message: `${at}: emits ~${estimated} particles, which will be capped at ${MAX_EFFECT_SPAWNS}`,
      });
    }
    result[key] = { ...effect, name: key, particle: normalizedParticle };
  }
  return result;
}

/**
 * Best-effort importer from a Bedrock Snowstorm `.particle.json` file into a `JavaParticleEffect`.
 */
export function importSnowstormJson(rawJson: string, fallbackName = 'imported'): JavaParticleEffect {
  const doc = JSON.parse(rawJson) as {
    particle_effect?: {
      description?: { identifier?: string };
      components?: Record<string, any>;
    };
  };
  const pe = doc.particle_effect;
  if (!pe || typeof pe !== 'object') {
    throw new Error('Not a valid Snowstorm .particle.json file');
  }
  const c = pe.components ?? {};
  const id = String(pe.description?.identifier ?? fallbackName).split(':').pop() || fallbackName;
  const base = defaultParticleEffect(id.replace(/[^a-z0-9_.-]/gi, '_').toLowerCase());

  // Emitter rate
  if (c['minecraft:emitter_rate_instant']) {
    base.emitter.rateMode = 'instant';
    base.emitter.count = Number(c['minecraft:emitter_rate_instant'].num_particles ?? 10) || 10;
    base.emitter.duration = 0;
  } else if (c['minecraft:emitter_rate_steady']) {
    base.emitter.rateMode = 'steady';
    base.emitter.count = Number(c['minecraft:emitter_rate_steady'].spawn_rate ?? 10) || 10;
    base.emitter.maxParticles = Number(c['minecraft:emitter_rate_steady'].max_particles ?? 100) || 100;
  }

  // Emitter lifetime
  if (c['minecraft:emitter_lifetime_once']) {
    base.emitter.duration = Number(c['minecraft:emitter_lifetime_once'].active_time ?? 1) || 1;
  } else if (c['minecraft:emitter_lifetime_looping']) {
    base.emitter.duration = Number(c['minecraft:emitter_lifetime_looping'].active_time ?? 1) || 1;
  }

  // Emitter shape
  if (c['minecraft:emitter_shape_sphere']) {
    const s = c['minecraft:emitter_shape_sphere'];
    base.emitter.shape = {
      type: 'sphere',
      radius: Number(s.radius ?? 1) || 1,
      surfaceOnly: Boolean(s.surface_only),
      offset: Array.isArray(s.offset) ? [Number(s.offset[0]) || 0, Number(s.offset[1]) || 0, Number(s.offset[2]) || 0] : [0, 0, 0],
    };
  } else if (c['minecraft:emitter_shape_box']) {
    const b = c['minecraft:emitter_shape_box'];
    const he = Array.isArray(b.half_dimensions) ? b.half_dimensions : [0.5, 0.5, 0.5];
    base.emitter.shape = {
      type: 'box',
      halfExtents: [Number(he[0]) || 0.5, Number(he[1]) || 0.5, Number(he[2]) || 0.5],
      surfaceOnly: Boolean(b.surface_only),
    };
  } else if (c['minecraft:emitter_shape_disc']) {
    const d = c['minecraft:emitter_shape_disc'];
    base.emitter.shape = {
      type: 'disc',
      radius: Number(d.radius ?? 1) || 1,
      surfaceOnly: Boolean(d.surface_only),
      plane: 'xz',
    };
  }

  // Motion
  if (c['minecraft:particle_initial_speed'] !== undefined) {
    const speed = Number(c['minecraft:particle_initial_speed']);
    if (Number.isFinite(speed)) base.motion.speed = speed / 20;
  }
  if (c['minecraft:particle_motion_dynamic']) {
    const dyn = c['minecraft:particle_motion_dynamic'];
    const acc = Array.isArray(dyn.linear_acceleration) ? dyn.linear_acceleration : [0, 0, 0];
    const gy = Number(acc[1]) || 0;
    if (gy !== 0) {
      base.motion.mode = 'parametric';
      base.motion.gravity = -gy;
    }
    if (dyn.linear_drag_coefficient !== undefined) {
      base.motion.drag = Math.min(1, Math.max(0, Number(dyn.linear_drag_coefficient) || 0));
    }
  }

  // Color tinting -> map to minecraft:dust
  const tint = c['minecraft:particle_appearance_tinting']?.color;
  if (typeof tint === 'string' && HEX_COLOR.test(tint)) {
    base.particle = 'minecraft:dust';
    base.data = { color: tint, scale: 1.0 };
  } else if (Array.isArray(tint) && tint.length >= 3) {
    const toHex = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
    base.particle = 'minecraft:dust';
    base.data = { color: `#${toHex(Number(tint[0]))}${toHex(Number(tint[1]))}${toHex(Number(tint[2]))}`, scale: 1.0 };
  }

  return base;
}
