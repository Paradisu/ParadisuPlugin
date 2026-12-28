/**
 * Main-viewport Java particle overlay for Blockbench:
 * - Reads `emit` keyframes directly from `ParadisuParticleEmitter` animators
 * - Renders sprite-textured, distance-attenuated particles matching Particle Studio
 * - Supports live Idle-Loop preview for `ParadisuParticleEmitter` elements
 */
import type { JavaParticleEffect } from '@paradisu/animation-format';
import { resolveMeshLocalTransform, type ParticleEmitterElement } from './elements/index.ts';
import { getParticleDef, type SpriteKind } from './particle-catalog.ts';
import { simulateParticlesAt } from './particle-sim.ts';
import { buildParticlePoints, createParticleAtlasTexture } from './particle-sprites.ts';

const BLOCK = 16;

interface EmitKeyframe {
  time: number;
  data_points?: { paradisu_preset?: string }[];
}

export class ParticleOverlay {
  private points: THREE.Points | undefined;
  private atlasTex: THREE.CanvasTexture | undefined;
  private idleRaf = 0;
  private idleStartMs = 0;
  private lastEmitters: ParticleEmitterElement[] = [];
  private lastPresets: Record<string, JavaParticleEffect> = {};
  private lastTime = 0;

  draw(
    time: number,
    emitters: ParticleEmitterElement[],
    presets: Record<string, JavaParticleEffect>,
  ): void {
    this.lastTime = time;
    this.lastEmitters = emitters;
    this.lastPresets = presets;
    this.renderFrame(time, emitters, presets);
    this.syncIdleLoop();
  }

  private renderFrame(
    time: number,
    emitters: ParticleEmitterElement[],
    presets: Record<string, JavaParticleEffect>,
  ): void {
    this.clearPoints();
    if (!Project || !Modes.animate) return;

    const particles: {
      x: number; y: number; z: number;
      r: number; g: number; b: number; a: number;
      size: number; sprite: SpriteKind;
    }[] = [];

    const appendSim = (effect: JavaParticleEffect, elapsed: number, mesh: THREE.Object3D | undefined) => {
      const sim = simulateParticlesAt(effect, elapsed);
      if (sim.length === 0) return;
      const { position, quaternion } = resolveMeshLocalTransform(mesh);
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

    const anim = (globalThis.Animation as unknown as BlockbenchAnimations)?.selected;
    const nowSec = (performance.now() - (this.idleStartMs || (this.idleStartMs = performance.now()))) / 1000;

    for (const emitter of emitters) {
      if (emitter.visibility === false) continue;
      const animator = anim?.animators?.[emitter.uuid] as { emit?: EmitKeyframe[] } | undefined;
      const emitKfs = Array.isArray(animator?.emit) ? animator.emit : [];
      let hadActiveKeyframe = false;

      for (const kf of emitKfs) {
        const elapsed = time - kf.time;
        if (elapsed < 0 || elapsed > 15) continue;
        const presetName = kf.data_points?.[0]?.paradisu_preset || emitter.preset;
        const fx = presetName ? presets[presetName] : undefined;
        if (!fx) continue;
        hadActiveKeyframe = true;
        appendSim(fx, elapsed, emitter.mesh);
      }

      if (!hadActiveKeyframe && emitter.previewLoop && emitter.preset && presets[emitter.preset]) {
        const fx = presets[emitter.preset];
        const def = getParticleDef(fx.particle);
        const maxLife = fx.motion.mode === 'parametric' ? (fx.motion.particleLifetime ?? 1) : def.lifetimeTicks[1] / 20;
        const loopDur = Math.max(1.2, (fx.emitter.duration ?? 0) + maxLife + 0.3);
        appendSim(fx, nowSec % loopDur, emitter.mesh);
      }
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
      this.lastEmitters.some(e => Boolean(e.visibility !== false && e.previewLoop && e.preset && this.lastPresets[e.preset])),
    );
    if (hasIdle && !this.idleRaf && typeof requestAnimationFrame === 'function') {
      const step = () => {
        if (!Project || !Modes.animate || Timeline.playing) {
          this.idleRaf = 0;
          return;
        }
        this.renderFrame(this.lastTime, this.lastEmitters, this.lastPresets);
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
