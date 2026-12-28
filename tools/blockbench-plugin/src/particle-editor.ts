/**
 * Built-in Java particle effect templates, Snowstorm `.particle.json` importer,
 * and entry point to the Snowstorm-style Particle Studio dialog.
 */
import {
  defaultParticleEffect,
  importSnowstormJson,
  type JavaParticleEffect,
} from '@paradisu/animation-format';
import { openParticleStudioDialog } from './particle-studio.ts';

export const PARTICLE_TEMPLATES: Record<string, () => JavaParticleEffect> = {
  flame_fountain: () => ({
    ...defaultParticleEffect('flame_fountain'),
    particle: 'minecraft:flame',
    emitter: { duration: 1.5, rateMode: 'steady', count: 25, maxParticles: 120, shape: { type: 'disc', radius: 0.25, plane: 'xz' } },
    motion: { mode: 'parametric', direction: 'custom', vector: [0, 1, 0], speed: 0.22, spread: 18, gravity: 6, drag: 0.1, orbitSpeed: 0, particleLifetime: 1.0, sampleIntervalTicks: 2 },
  }),
  magic_spiral: () => ({
    ...defaultParticleEffect('magic_spiral'),
    particle: 'minecraft:dust',
    data: { color: '#38bdf8', scale: 1.2, colorGradient: [{ stop: 0, color: '#38bdf8' }, { stop: 1, color: '#a855f7' }] },
    emitter: { duration: 2.0, rateMode: 'steady', count: 20, maxParticles: 160, shape: { type: 'ring', radius: 0.8, plane: 'xz' } },
    motion: { mode: 'parametric', direction: 'custom', vector: [0, 1, 0], speed: 0.08, spread: 5, gravity: 0, drag: 0, orbitSpeed: 240, particleLifetime: 1.2, sampleIntervalTicks: 2 },
  }),
  dust_burst: () => ({
    ...defaultParticleEffect('dust_burst'),
    particle: 'minecraft:dust_color_transition',
    data: { color: '#fbbf24', toColor: '#ef4444', scale: 1.5 },
    emitter: { duration: 0, rateMode: 'instant', count: 35, maxParticles: 60, shape: { type: 'sphere', radius: 0.3, surfaceOnly: true } },
    motion: { mode: 'velocity', direction: 'outward', speed: 0.25, spread: 10 },
  }),
  ring_shockwave: () => ({
    ...defaultParticleEffect('ring_shockwave'),
    particle: 'minecraft:end_rod',
    emitter: { duration: 0, rateMode: 'instant', count: 40, maxParticles: 60, shape: { type: 'ring', radius: 0.5, plane: 'xz' } },
    motion: { mode: 'velocity', direction: 'outward', speed: 0.35, spread: 2 },
  }),
  campfire_smoke: () => ({
    ...defaultParticleEffect('campfire_smoke'),
    particle: 'minecraft:campfire_cosy_smoke',
    emitter: { duration: 3.0, rateMode: 'steady', count: 8, maxParticles: 80, shape: { type: 'disc', radius: 0.35, plane: 'xz' } },
    motion: { mode: 'velocity', direction: 'custom', vector: [0, 1, 0], speed: 0.06, spread: 8 },
  }),
  rain_shower: () => ({
    ...defaultParticleEffect('rain_shower'),
    particle: 'minecraft:falling_water',
    emitter: { duration: 2.5, rateMode: 'steady', count: 40, maxParticles: 200, shape: { type: 'box', offset: [0, 2, 0], halfExtents: [1.5, 0.1, 1.5] } },
    motion: { mode: 'velocity', direction: 'custom', vector: [0, -1, 0], speed: 0.05, spread: 5 },
  }),
  portal_vortex: () => ({
    ...defaultParticleEffect('portal_vortex'),
    particle: 'minecraft:portal',
    emitter: { duration: 2.0, rateMode: 'steady', count: 35, maxParticles: 150, shape: { type: 'sphere', radius: 1.2, surfaceOnly: true } },
    motion: { mode: 'velocity', direction: 'outward', speed: 0.8, spread: 20 },
  }),
  cherry_blossom: () => ({
    ...defaultParticleEffect('cherry_blossom'),
    particle: 'minecraft:cherry_leaves',
    emitter: { duration: 3.0, rateMode: 'steady', count: 16, maxParticles: 120, shape: { type: 'box', offset: [0, 2, 0], halfExtents: [1.5, 0.25, 1.5] } },
    motion: { mode: 'velocity', direction: 'custom', vector: [0.2, -0.3, 0.1], speed: 0.04, spread: 25 },
  }),
};

/** Opens the Snowstorm-style Java Particle Studio dialog. */
export function openParticleEditorDialog(
  initial: JavaParticleEffect,
  onSave: (effect: JavaParticleEffect) => void,
): void {
  openParticleStudioDialog(initial, onSave);
}

/** Prompts to import a Bedrock Snowstorm `.particle.json` file. */
export function importSnowstormDialog(onImport: (effect: JavaParticleEffect) => void): void {
  Blockbench.import({ extensions: ['json'], type: 'Snowstorm Particle (.particle.json)' }, files => {
    for (const file of files) {
      try {
        const stem = file.name.replace(/\.particle\.json$/i, '').replace(/\.json$/i, '');
        onImport(importSnowstormJson(file.content, stem));
      } catch (err) {
        Blockbench.showMessageBox({
          title: 'Paradisu',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
  });
}
