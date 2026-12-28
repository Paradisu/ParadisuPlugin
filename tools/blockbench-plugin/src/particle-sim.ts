/**
 * Deterministic seeded Java particle simulator matching Java's `ParticleBaker.java` (Mulberry32 PRNG)
 * and Minecraft Java Edition 26.3's client-side particle physics (gravity, friction, lifetime, size/alpha curves,
 * dust_color_transition interpolation, and sub-tick smooth playback).
 * Pure TypeScript (no Blockbench globals) so it can be unit-tested and shared between Particle Studio and the 3D viewport.
 */
import type { JavaParticleEffect } from '@paradisu/animation-format';
import { getParticleDef, type JavaParticleDef, type SpriteKind } from './particle-catalog.ts';

export interface SimulatedParticle {
  /** Position in blocks relative to emitter origin. */
  x: number;
  y: number;
  z: number;
  /** RGB in 0..1. */
  r: number;
  g: number;
  b: number;
  /** Alpha in 0..1. */
  a: number;
  /** World-space quad size in blocks. */
  size: number;
  /** Sprite kind for atlas UV lookup. */
  sprite: SpriteKind;
  /** Flipbook frame index (0-based). */
  frame: number;
  /** Whether the particle renders fullbright. */
  emissive: boolean;
  /** Normalized lifetime progress 0..1. */
  ageProgress: number;
}

class Mulberry32 {
  private state: number;
  constructor(seed: number) {
    this.state = seed | 0;
  }
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

function parseHexRgba(hex: string | undefined): [number, number, number, number] {
  const clean = (hex ?? '#ffffff').replace(/^#/, '');
  if (clean.length === 8) {
    const a = parseInt(clean.slice(0, 2), 16);
    const n = parseInt(clean.slice(2), 16);
    if (!Number.isNaN(a) && !Number.isNaN(n)) {
      return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255, a / 255];
    }
  }
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return [1, 1, 1, 1];
  return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255, 1];
}

function lerp3(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  const f = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

function sampleColor(
  effect: JavaParticleEffect,
  def: JavaParticleDef,
  ageProgress: number,
  emitterProgress: number,
  paletteRoll: number,
): [number, number, number, number] {
  const grad = effect.data?.colorGradient;
  if (grad && grad.length > 0 && (def.dataKind === 'dust' || def.dataKind === 'dust_transition' || def.dataKind === 'color' || def.dataKind === 'spell')) {
    const sorted = [...grad].sort((a, b) => a.stop - b.stop);
    const t = effect.motion.mode === 'parametric' ? ageProgress : emitterProgress;
    if (t <= sorted[0].stop) return parseHexRgba(sorted[0].color);
    if (t >= sorted[sorted.length - 1].stop) return parseHexRgba(sorted[sorted.length - 1].color);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      if (t >= a.stop && t <= b.stop) {
        const f = b.stop === a.stop ? 0 : (t - a.stop) / (b.stop - a.stop);
        const ca = parseHexRgba(a.color);
        const cb = parseHexRgba(b.color);
        return [
          ca[0] + (cb[0] - ca[0]) * f,
          ca[1] + (cb[1] - ca[1]) * f,
          ca[2] + (cb[2] - ca[2]) * f,
          ca[3] + (cb[3] - ca[3]) * f,
        ];
      }
    }
  }
  if (def.dataKind === 'dust_transition') {
    const from = parseHexRgba(effect.data?.color ?? def.defaultColor);
    const to = parseHexRgba(effect.data?.toColor ?? '#ffffff');
    const rgb = lerp3([from[0], from[1], from[2]], [to[0], to[1], to[2]], ageProgress);
    return [rgb[0], rgb[1], rgb[2], 1];
  }
  if (def.dataKind === 'dust' || def.dataKind === 'color' || def.dataKind === 'spell' || def.dataKind === 'trail') {
    return parseHexRgba(effect.data?.color ?? def.defaultColor);
  }
  if (def.colorPalette && def.colorPalette.length > 0) {
    const idx = Math.floor(paletteRoll * def.colorPalette.length) % def.colorPalette.length;
    return parseHexRgba(def.colorPalette[idx]);
  }
  return parseHexRgba(def.defaultColor);
}

function sampleShape(rng: Mulberry32, effect: JavaParticleEffect): [number, number, number] {
  const shape = effect.emitter.shape;
  const off = shape.offset ?? [0, 0, 0];
  const radius = shape.radius ?? 0.5;
  const he = shape.halfExtents ?? [0.5, 0.5, 0.5];
  const end = shape.endOffset ?? [0, 1, 0];
  const surfaceOnly = Boolean(shape.surfaceOnly);
  const plane = shape.plane ?? 'xz';
  let x = 0;
  let y = 0;
  let z = 0;
  if (shape.type === 'sphere') {
    const u = rng.next() * 2 - 1;
    const theta = rng.next() * Math.PI * 2;
    const r = surfaceOnly ? radius : radius * Math.cbrt(rng.next());
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    x = r * s * Math.cos(theta);
    y = r * u;
    z = r * s * Math.sin(theta);
  } else if (shape.type === 'box') {
    x = (rng.next() * 2 - 1) * he[0];
    y = (rng.next() * 2 - 1) * he[1];
    z = (rng.next() * 2 - 1) * he[2];
    if (surfaceOnly) {
      const face = Math.floor(rng.next() * 6);
      if (face === 0) x = he[0];
      else if (face === 1) x = -he[0];
      else if (face === 2) y = he[1];
      else if (face === 3) y = -he[1];
      else if (face === 4) z = he[2];
      else z = -he[2];
    }
  } else if (shape.type === 'disc' || shape.type === 'ring') {
    const theta = rng.next() * Math.PI * 2;
    const r = shape.type === 'ring' || surfaceOnly ? radius : radius * Math.sqrt(rng.next());
    const a = r * Math.cos(theta);
    const b = r * Math.sin(theta);
    if (plane === 'xy') [x, y] = [a, b];
    else if (plane === 'yz') [y, z] = [a, b];
    else [x, z] = [a, b];
  } else if (shape.type === 'line') {
    const t = rng.next();
    x = end[0] * t;
    y = end[1] * t;
    z = end[2] * t;
  }
  return [off[0] + x, off[1] + y, off[2] + z];
}

function computeDirection(
  rng: Mulberry32,
  effect: JavaParticleEffect,
  pos: [number, number, number],
): [number, number, number] {
  const mode = effect.motion.direction ?? 'outward';
  const center = effect.emitter.shape.offset ?? [0, 0, 0];
  const custom = effect.motion.vector ?? [0, 1, 0];
  let dx = custom[0];
  let dy = custom[1];
  let dz = custom[2];
  if (mode === 'outward' || mode === 'inward') {
    dx = pos[0] - center[0];
    dy = pos[1] - center[1];
    dz = pos[2] - center[2];
    if (mode === 'inward') {
      dx = -dx;
      dy = -dy;
      dz = -dz;
    }
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-5) {
      [dx, dy, dz] = custom;
    } else {
      dx /= len;
      dy /= len;
      dz /= len;
    }
  } else {
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-5) {
      dx /= len;
      dy /= len;
      dz /= len;
    }
  }
  const spread = effect.motion.spread ?? 0;
  if (spread > 0) {
    const rad = (spread * Math.PI) / 180;
    dx += (rng.next() * 2 - 1) * Math.sin(rad);
    dy += (rng.next() * 2 - 1) * Math.sin(rad);
    dz += (rng.next() * 2 - 1) * Math.sin(rad);
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-5) {
      dx /= len;
      dy /= len;
      dz /= len;
    }
  }
  return [dx, dy, dz];
}

function applySizeCurve(baseSize: number, curve: JavaParticleDef['sizeCurve'], t: number): number {
  const f = Math.min(1, Math.max(0, t));
  switch (curve) {
    case 'shrink':
      return baseSize * Math.max(0.08, 1 - f * f);
    case 'grow':
      return baseSize * (0.55 + f * 0.85);
    case 'pop':
      return baseSize * (f < 0.2 ? 0.5 + f * 2.5 : 1.0 - (f - 0.2) * 0.35);
    case 'pulse':
      return baseSize * Math.sin(f * Math.PI);
    default:
      return baseSize;
  }
}

function applyAlphaCurve(baseAlpha: number, curve: JavaParticleDef['alphaCurve'], t: number): number {
  const f = Math.min(1, Math.max(0, t));
  switch (curve) {
    case 'fade_out':
      return baseAlpha * Math.max(0, 1 - f * f);
    case 'fade_in_out':
      return baseAlpha * Math.sin(f * Math.PI);
    default:
      return baseAlpha;
  }
}

/** Estimates total baked server spawns (capped at 500 by ParticleBaker.java). */
export function estimateBakedSpawns(effect: JavaParticleEffect): number {
  const durationTicks = Math.max(0, Math.round((effect.emitter.duration ?? 0) * 20));
  const rawCount = effect.emitter.rateMode === 'instant'
    ? Math.round(effect.emitter.count)
    : Math.floor((effect.emitter.count / 20) * (durationTicks + 1));
  if (effect.motion.mode === 'parametric') {
    const lifeTicks = Math.max(1, Math.round((effect.motion.particleLifetime ?? 1) * 20));
    const interval = Math.max(1, Math.round(effect.motion.sampleIntervalTicks ?? 2));
    const samplesPerParticle = Math.floor(lifeTicks / interval) + 1;
    return Math.min(500, rawCount * samplesPerParticle);
  }
  return Math.min(500, rawCount);
}

/**
 * Simulates all particles visible at `elapsedSeconds` since the effect was triggered.
 */
export function simulateParticlesAt(effect: JavaParticleEffect, elapsedSeconds: number): SimulatedParticle[] {
  if (elapsedSeconds < 0) return [];
  const def = getParticleDef(effect.particle);
  // Spawn PRNG stays 100% locked to ParticleBaker.java
  const rng = new Mulberry32(effect.seed ?? 1337);
  // Separate client visual PRNG so client-only jitter/lifetime never desyncs spawn positions from Java
  const clientRng = new Mulberry32(((effect.seed ?? 1337) ^ 0x9e3779b9) | 0);

  const durationTicks = Math.max(0, Math.round((effect.emitter.duration ?? 0) * 20));
  const nowTick = elapsedSeconds * 20;
  const maxParticles = Math.min(500, effect.emitter.maxParticles ?? 500);
  const speed = effect.motion.speed ?? 0.1;
  const isParametric = effect.motion.mode === 'parametric';
  const paramLifeTicks = Math.max(1, Math.round((effect.motion.particleLifetime ?? 1) * 20));
  const gravity = effect.motion.gravity ?? 0;
  const drag = effect.motion.drag ?? 0;
  const orbitRadPerTick = ((effect.motion.orbitSpeed ?? 0) * Math.PI) / 180 / 20;
  const gravPerTick = gravity / 400;
  const center = effect.emitter.shape.offset ?? [0, 0, 0];
  const dustScale = def.dataKind === 'dust' || def.dataKind === 'dust_transition'
    ? Math.min(4, Math.max(0.1, effect.data?.scale ?? 1))
    : 1;

  const out: SimulatedParticle[] = [];
  let emitted = 0;
  let accumulator = 0;

  for (let dt = 0; dt <= durationTicks && emitted < maxParticles; dt++) {
    let toEmit = 0;
    if (effect.emitter.rateMode === 'instant') {
      toEmit = dt === 0 ? Math.round(effect.emitter.count) : 0;
    } else {
      accumulator += effect.emitter.count / 20;
      toEmit = Math.floor(accumulator);
      accumulator -= toEmit;
    }
    const emitterProgress = durationTicks > 0 ? dt / durationTicks : 0;

    for (let i = 0; i < toEmit && emitted < maxParticles; i++) {
      const pos = sampleShape(rng, effect);
      const dir = computeDirection(rng, effect, pos);
      emitted++;

      // Deterministic per-particle client rolls
      const lifeRoll = clientRng.next();
      const paletteRoll = clientRng.next();
      const jx = (clientRng.next() * 2 - 1) * def.jitter;
      const jy = (clientRng.next() * 2 - 1) * def.jitter;
      const jz = (clientRng.next() * 2 - 1) * def.jitter;

      const baseLife = def.lifetimeTicks[0] + lifeRoll * (def.lifetimeTicks[1] - def.lifetimeTicks[0]);
      const vanillaLife = (def.dataKind === 'dust' || def.dataKind === 'dust_transition')
        ? Math.max(4, baseLife * dustScale)
        : Math.max(1, baseLife);
      const lifeTicks = isParametric ? paramLifeTicks : vanillaLife;

      const age = nowTick - dt;
      if (age < 0 || age > lifeTicks) continue;

      const ageProgress = Math.min(1, Math.max(0, age / lifeTicks));
      let [px, py, pz] = pos;

      if (isParametric) {
        let [vx, vy, vz] = [dir[0] * speed, dir[1] * speed, dir[2] * speed];
        const wholeSteps = Math.floor(age);
        const frac = age - wholeSteps;
        for (let s = 0; s < wholeSteps; s++) {
          px += vx;
          py += vy;
          pz += vz;
          vy -= gravPerTick;
          if (drag > 0) {
            const damp = Math.max(0, 1 - drag * 0.05);
            vx *= damp;
            vy *= damp;
            vz *= damp;
          }
          if (orbitRadPerTick !== 0) {
            const rx = px - center[0];
            const rz = pz - center[2];
            const cos = Math.cos(orbitRadPerTick);
            const sin = Math.sin(orbitRadPerTick);
            px = center[0] + rx * cos - rz * sin;
            pz = center[2] + rx * sin + rz * cos;
          }
        }
        // Smooth sub-tick interpolation
        px += vx * frac;
        py += vy * frac;
        pz += vz * frac;
      } else {
        // Authentic Java Edition client-side particle physics
        let vx = dir[0] * speed;
        let vy = dir[1] * speed;
        let vz = dir[2] * speed;

        if (def.velocityBehavior === 'portal_inward') {
          // Vanilla PortalParticle curves from (pos + vel) back to pos
          const f = 1 - ageProgress;
          const curve = 1 - f * f;
          px = pos[0] + vx * curve;
          py = pos[1] + vy * curve + (1 - f) * (1 - f) * 0.4;
          pz = pos[2] + vz * curve;
        } else if (def.velocityBehavior === 'enchant_glyph') {
          // Vanilla FlyTowardsPositionParticle arcs from (pos + vel) to pos
          const inv = 1 - ageProgress;
          const arc = inv * inv;
          px = pos[0] + vx * inv;
          py = pos[1] + vy * inv - arc * 1.2;
          pz = pos[2] + vz * inv;
        } else {
          if (def.velocityBehavior === 'scaled_01' || def.velocityBehavior === 'crit') {
            vx = vx * 0.1 + jx;
            vy = vy * 0.1 + jy;
            vz = vz * 0.1 + jz;
          } else if (def.velocityBehavior === 'static_burst') {
            vx = jx;
            vy = jy;
            vz = jz;
          } else if (def.velocityBehavior === 'drip_fall') {
            vx = 0;
            vy = 0;
            vz = 0;
          } else {
            vx += jx;
            vy += jy;
            vz += jz;
          }

          const wholeSteps = Math.floor(age);
          const frac = age - wholeSteps;
          for (let s = 0; s < wholeSteps; s++) {
            px += vx;
            py += py + vy < -100 ? 0 : vy;
            pz += vz;
            vy -= def.gravity;
            vx *= def.friction;
            vy *= def.friction;
            vz *= def.friction;
          }
          px += vx * frac;
          py += vy * frac;
          pz += vz * frac;
        }
      }

      const [r, g, b, baseA] = sampleColor(effect, def, ageProgress, emitterProgress, paletteRoll);
      const size = applySizeCurve(def.baseSize * dustScale, def.sizeCurve, ageProgress);
      const a = applyAlphaCurve(baseA, def.alphaCurve, ageProgress);
      const frames = def.flipbookFrames ?? 1;
      const frame = frames > 1 ? Math.min(frames - 1, Math.floor(ageProgress * frames)) : 0;

      out.push({
        x: px,
        y: py,
        z: pz,
        r,
        g,
        b,
        a,
        size,
        sprite: def.sprite,
        frame,
        emissive: def.emissive,
        ageProgress,
      });
    }
  }
  return out;
}
