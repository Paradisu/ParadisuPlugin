/**
 * Accurate main-viewport Java particle overlay for Blockbench:
 * - Resolves both Group (bone) and Locator world positions + world rotations
 * - Renders sprite-textured, distance-attenuated particles matching Particle Studio
 * - Supports live Idle-Loop preview for Particle Emitter nodes while positioning in Animate mode
 */
import type { JavaParticleEffect } from '@paradisu/animation-format';
import { readEmitterConfig } from './emitter-nodes.ts';
import type { EffectKeyframeData } from './overlay.ts';
import { getParticleDef, type SpriteKind } from './particle-catalog.ts';
import { simulateParticlesAt } from './particle-sim.ts';
import { buildParticlePoints, createParticleAtlasTexture } from './particle-sprites.ts';

const BLOCK = 16;

interface ResolvedTransform {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

/** Resolves a bone (`Group.all`) or Blockbench `Locator` (`Locator.all`) into `Project.model_3d` local space. */
export function resolveAttachmentTransform(name: string | undefined): ResolvedTransform {
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  if (!name || !Project) return { position, quaternion };

  const lower = name.toLowerCase();
  const group = Group.all.find(g => g.name.toLowerCase() === lower);
  const locator = !group && typeof Locator !== 'undefined'
    ? Locator.all.find(l => l.name.toLowerCase() === lower)
    : undefined;
  const targetMesh = group?.mesh ?? locator?.mesh;

  if (targetMesh) {
    targetMesh.getWorldPosition(position);
    Project.model_3d.worldToLocal(position);
    targetMesh.getWorldQuaternion(quaternion);
    const rootQuat = new THREE.Quaternion();
    Project.model_3d.getWorldQuaternion(rootQuat);
    quaternion.premultiply(rootQuat.invert());
  }
  return { position, quaternion };
}

export class ParticleOverlay {
  private points: THREE.Points | undefined;
  private atlasTex: THREE.CanvasTexture | undefined;
  private idleRaf = 0;
  private idleStartMs = 0;
  private lastKeyframes: EffectKeyframeData[] = [];
  private lastPresets: Record<string, JavaParticleEffect> = {};
  private lastTime = 0;

  draw(
    time: number,
    keyframes: EffectKeyframeData[],
    presets: Record<string, JavaParticleEffect>,
  ): void {
    this.lastTime = time;
    this.lastKeyframes = keyframes;
    this.lastPresets = presets;
    this.renderFrame(time, keyframes, presets);
    this.syncIdleLoop();
  }

  private renderFrame(
    time: number,
    keyframes: EffectKeyframeData[],
    presets: Record<string, JavaParticleEffect>,
  ): void {
    this.clearPoints();
    if (!Project || !Modes.animate) return;

    const particles: {
      x: number; y: number; z: number;
      r: number; g: number; b: number; a: number;
      size: number; sprite: SpriteKind;
    }[] = [];

    const appendSim = (effect: JavaParticleEffect, elapsed: number, locatorName: string | undefined) => {
      const sim = simulateParticlesAt(effect, elapsed);
      if (sim.length === 0) return;
      const { position, quaternion } = resolveAttachmentTransform(locatorName);
      const local = new THREE.Vector3();
      for (const p of sim) {
        // Minecraft +X/+Z are negated in Blockbench local space
        local.set(-p.x * BLOCK, p.y * BLOCK, -p.z * BLOCK).applyQuaternion(quaternion).add(position);
        particles.push({
          x: local.x,
          y: local.y,
          z: local.z,
          r: p.r,
          g: p.g,
          b: p.b,
          a: p.a,
          size: p.size,
          sprite: p.sprite,
        });
      }
    };

    // 1. Keyframe-triggered particles on the Effects track
    const activeEmitterBones = new Set<string>();
    for (const kf of keyframes) {
      if (kf.channel !== 'particle') continue;
      const elapsed = time - kf.time;
      if (elapsed < 0 || elapsed > 15) continue;
      for (const dp of kf.data_points) {
        const presetName = (dp as { paradisu_preset?: string }).paradisu_preset;
        if (!presetName || !presets[presetName]) continue;
        if (dp.locator) activeEmitterBones.add(dp.locator.toLowerCase());
        appendSim(presets[presetName], elapsed, dp.locator);
      }
    }

    // 2. Idle-Loop preview for Particle Emitter nodes (when not already driven by an active keyframe)
    const nowSec = (performance.now() - (this.idleStartMs || (this.idleStartMs = performance.now()))) / 1000;
    for (const group of Group.all) {
      const cfg = readEmitterConfig(group);
      if (!cfg?.previewLoop || !cfg.preset || !presets[cfg.preset]) continue;
      if (activeEmitterBones.has(group.name.toLowerCase())) continue;
      const fx = presets[cfg.preset];
      const def = getParticleDef(fx.particle);
      const maxLife = fx.motion.mode === 'parametric' ? (fx.motion.particleLifetime ?? 1) : def.lifetimeTicks[1] / 20;
      const loopDur = Math.max(1.2, (fx.emitter.duration ?? 0) + maxLife + 0.3);
      appendSim(fx, nowSec % loopDur, group.name);
    }

    if (particles.length === 0) return;
    if (!this.atlasTex) this.atlasTex = createParticleAtlasTexture();
    const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 720;
    this.points = buildParticlePoints(particles, this.atlasTex, BLOCK, viewportHeight);
    this.points.name = 'paradisu_particles';
    Project.model_3d.add(this.points);
  }

  private syncIdleLoop(): void {
    const hasIdle = Boolean(
      Project &&
      Modes.animate &&
      !Timeline.playing &&
      Group.all.some(g => {
        const cfg = readEmitterConfig(g);
        return Boolean(cfg?.previewLoop && cfg.preset && this.lastPresets[cfg.preset]);
      }),
    );
    if (hasIdle && !this.idleRaf && typeof requestAnimationFrame === 'function') {
      const step = () => {
        if (!Project || !Modes.animate || Timeline.playing) {
          this.idleRaf = 0;
          return;
        }
        this.renderFrame(this.lastTime, this.lastKeyframes, this.lastPresets);
        this.idleRaf = requestAnimationFrame(step);
      };
      this.idleRaf = requestAnimationFrame(step);
    } else if (!hasIdle && this.idleRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.idleRaf);
      this.idleRaf = 0;
    }
  }

  private clearPoints(): void {
    if (!this.points) return;
    this.points.parent?.remove(this.points);
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.points = undefined;
  }

  clear(): void {
    if (this.idleRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.idleRaf);
      this.idleRaf = 0;
    }
    this.clearPoints();
  }
}
