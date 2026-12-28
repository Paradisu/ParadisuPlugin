/**
 * Deterministic seeded Java particle simulator matching Java's `ParticleBaker.java` (Mulberry32 PRNG).
 * Pure TypeScript (no Blockbench globals) so it can be unit-tested and shared between the Particle Editor
 * preview canvas and the main 3D viewport.
 */
import type { JavaParticleEffect } from '@paradisu/animation-format';

export interface SimulatedParticle {
  /** Position in blocks relative to emitter origin. */
  x: number;
  y: number;
  z: number;
  /** RGB in 0..1. */
  r: number;
  g: number;
  b: number;
  /** Visual size multiplier. */
  size: number;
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

function parseHexRgb(hex: string | undefined): [number, number, number] {
  const clean = (hex ?? '#ffffff').replace(/^#/, '');
  const rgb = clean.length === 8 ? clean.slice(2) : clean;
  const n = parseInt(rgb, 16);
  if (Number.isNaN(n)) return [1, 1, 1];
  return [((n >> 16) & 0xff) / 255, ((n >> 8) & 0xff) / 255, (n & 0xff) / 255];
}

function sampleColor(effect: JavaParticleEffect, progress: number): [number, number, number] {
  const grad = effect.data?.colorGradient;
  if (grad && grad.length > 0) {
    const sorted = [...grad].sort((a, b) => a.stop - b.stop);
    if (progress <= sorted[0].stop) return parseHexRgb(sorted[0].color);
    if (progress >= sorted[sorted.length - 1].stop) return parseHexRgb(sorted[sorted.length - 1].color);
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      if (progress >= a.stop && progress <= b.stop) {
        const f = b.stop === a.stop ? 0 : (progress - a.stop) / (b.stop - a.stop);
        const ca = parseHexRgb(a.color);
        const cb = parseHexRgb(b.color);
        return [ca[0] + (cb[0] - ca[0]) * f, ca[1] + (cb[1] - ca[1]) * f, ca[2] + (cb[2] - ca[2]) * f];
      }
    }
  }
  if (effect.data?.color) return parseHexRgb(effect.data.color);
  // Sensible default preview tint by vanilla particle id
  const id = effect.particle.replace(/^minecraft:/, '');
  if (id.includes('flame')) return [1, 0.55, 0.1];
  if (id.includes('soul')) return [0.2, 0.85, 0.95];
  if (id.includes('smoke') || id.includes('ash')) return [0.45, 0.45, 0.45];
  if (id.includes('portal') || id.includes('witch')) return [0.7, 0.2, 1];
  if (id.includes('heart')) return [1, 0.2, 0.3];
  return [0.95, 0.95, 1];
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

/**
 * Simulates all particles visible at `elapsedSeconds` since the effect was triggered.
 */
export function simulateParticlesAt(effect: JavaParticleEffect, elapsedSeconds: number): SimulatedParticle[] {
  if (elapsedSeconds < 0) return [];
  const rng = new Mulberry32(effect.seed ?? 1337);
  const durationTicks = Math.max(0, Math.round((effect.emitter.duration ?? 0) * 20));
  const lifeTicks = Math.max(1, Math.round((effect.motion.particleLifetime ?? 1) * 20));
  const nowTick = elapsedSeconds * 20;
  const maxParticles = Math.min(500, effect.emitter.maxParticles ?? 500);
  const speed = effect.motion.speed ?? 0.1;
  const gravity = effect.motion.gravity ?? 0;
  const drag = effect.motion.drag ?? 0;
  const orbitRadPerTick = ((effect.motion.orbitSpeed ?? 0) * Math.PI) / 180 / 20;
  const gravPerTick = gravity / 400;
  const center = effect.emitter.shape.offset ?? [0, 0, 0];
  const size = effect.data?.scale ?? 1;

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
    for (let i = 0; i < toEmit && emitted < maxParticles; i++) {
      const pos = sampleShape(rng, effect);
      const dir = computeDirection(rng, effect, pos);
      emitted++;
      const age = nowTick - dt;
      if (age < 0 || age > lifeTicks) continue;

      let [px, py, pz] = pos;
      let [vx, vy, vz] = [dir[0] * speed, dir[1] * speed, dir[2] * speed];
      const steps = Math.floor(age);
      for (let s = 0; s < steps; s++) {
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
      const [r, g, b] = sampleColor(effect, age / lifeTicks);
      out.push({ x: px, y: py, z: pz, r, g, b, size });
    }
  }
  return out;
}
