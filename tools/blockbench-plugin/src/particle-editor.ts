/**
 * Snowstorm-style Java Particle Editor dialog, built-in templates, and live 3D viewport particle overlay.
 */
import {
  defaultParticleEffect,
  importSnowstormJson,
  type JavaParticleEffect,
} from '@paradisu/animation-format';
import { simulateParticlesAt } from './particle-sim.ts';

const BLOCK = 16;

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
};

/** Draws live simulated particles for all active particle preset keyframes in Blockbench's 3D viewport. */
export class ParticleOverlay {
  private points: THREE.Points | undefined;

  draw(
    time: number,
    keyframes: import('./overlay.ts').EffectKeyframeData[],
    presets: Record<string, JavaParticleEffect>,
  ): void {
    this.clear();
    if (!Project || !Modes.animate) return;
    const positions: number[] = [];
    const colors: number[] = [];

    for (const kf of keyframes) {
      if (kf.channel !== 'particle') continue;
      const elapsed = time - kf.time;
      if (elapsed < 0 || elapsed > 10) continue;
      for (const dp of kf.data_points) {
        const presetName = (dp as { paradisu_preset?: string }).paradisu_preset;
        if (!presetName || !presets[presetName]) continue;
        const sim = simulateParticlesAt(presets[presetName], elapsed);
        if (sim.length === 0) continue;

        const base = new THREE.Vector3();
        const bone = dp.locator ? Group.all.find(g => g.name.toLowerCase() === dp.locator!.toLowerCase()) : undefined;
        if (bone) {
          bone.mesh.getWorldPosition(base);
          Project.model_3d.worldToLocal(base);
        }
        for (const p of sim) {
          positions.push(base.x - p.x * BLOCK, base.y + p.y * BLOCK, base.z - p.z * BLOCK);
          colors.push(p.r, p.g, p.b);
        }
      }
    }
    if (positions.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({ size: 5, vertexColors: true, transparent: true, opacity: 0.9 });
    this.points = new THREE.Points(geo, mat);
    this.points.name = 'paradisu_particles';
    Project.model_3d.add(this.points);
  }

  clear(): void {
    if (!this.points) return;
    this.points.parent?.remove(this.points);
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.points = undefined;
  }
}

/** Opens the Snowstorm-style Java Particle Effect Editor dialog. */
export function openParticleEditorDialog(
  initial: JavaParticleEffect,
  onSave: (effect: JavaParticleEffect) => void,
): void {
  const draft: JavaParticleEffect = JSON.parse(JSON.stringify(initial));
  if (!draft.data) draft.data = { color: '#ffffff', toColor: '#ffaa00', scale: 1 };
  if (!draft.emitter.shape.offset) draft.emitter.shape.offset = [0, 0, 0];
  if (!draft.emitter.shape.halfExtents) draft.emitter.shape.halfExtents = [0.5, 0.5, 0.5];
  if (!draft.motion.vector) draft.motion.vector = [0, 1, 0];

  new Dialog({
    id: 'paradisu_particle_editor',
    title: `Particle Editor: ${draft.name}`,
    width: 680,
    form: {
      name: { label: 'Preset Name', value: draft.name },
      template: {
        label: 'Load Template (optional)',
        type: 'select',
        value: '',
        options: {
          '': '— Keep current —',
          flame_fountain: 'Flame Fountain',
          magic_spiral: 'Magic Dust Spiral',
          dust_burst: 'Dust Transition Burst',
          ring_shockwave: 'End Rod Ring Shockwave',
        },
      },
      particle: { label: 'Java Particle ID', value: draft.particle },
      color: { label: 'Color (#RRGGBB, for dust/entity_effect)', type: 'color', value: draft.data.color ?? '#ffffff' },
      toColor: { label: 'To Color (for dust_color_transition)', type: 'color', value: draft.data.toColor ?? '#ffaa00' },
      scale: { label: 'Dust Scale (0.1–4.0)', type: 'number', value: draft.data.scale ?? 1, min: 0.1, max: 4, step: 0.1 },
      block: { label: 'Block / Item ID (for block/item particles)', value: draft.data.block ?? draft.data.item ?? '' },
      force: { label: 'Long-distance (force 512 blocks)', type: 'checkbox', value: Boolean(draft.force) },
      rateMode: {
        label: 'Emitter Rate Mode',
        type: 'select',
        value: draft.emitter.rateMode,
        options: { instant: 'Instant Burst', steady: 'Steady Rate (per second)' },
      },
      count: { label: 'Count (per burst or per second)', type: 'number', value: draft.emitter.count, min: 1, max: 300 },
      duration: { label: 'Emitter Duration (seconds)', type: 'number', value: draft.emitter.duration, min: 0, max: 30, step: 0.1 },
      shape: {
        label: 'Emitter Shape',
        type: 'select',
        value: draft.emitter.shape.type,
        options: { point: 'Point', sphere: 'Sphere', box: 'Box', disc: 'Disc', ring: 'Ring', line: 'Line' },
      },
      radius: { label: 'Shape Radius (blocks)', type: 'number', value: draft.emitter.shape.radius ?? 0.5, min: 0, max: 16, step: 0.1 },
      surfaceOnly: { label: 'Emit on surface only', type: 'checkbox', value: Boolean(draft.emitter.shape.surfaceOnly) },
      motionMode: {
        label: 'Motion Mode',
        type: 'select',
        value: draft.motion.mode,
        options: { velocity: 'Native Velocity (lightweight)', parametric: 'Pre-Baked Trajectory (gravity/orbit/spiral)' },
      },
      direction: {
        label: 'Direction',
        type: 'select',
        value: draft.motion.direction ?? 'outward',
        options: { outward: 'Outward from center', inward: 'Inward to center', custom: 'Custom vector (0, 1, 0)' },
      },
      speed: { label: 'Speed (blocks/tick)', type: 'number', value: draft.motion.speed ?? 0.1, min: 0, max: 4, step: 0.02 },
      spread: { label: 'Spread (degrees)', type: 'number', value: draft.motion.spread ?? 15, min: 0, max: 180 },
      gravity: { label: 'Gravity (parametric, blocks/s²)', type: 'number', value: draft.motion.gravity ?? 0, min: -40, max: 40 },
      orbitSpeed: { label: 'Orbit Speed (parametric, deg/s)', type: 'number', value: draft.motion.orbitSpeed ?? 0, min: -720, max: 720 },
      particleLifetime: { label: 'Particle Lifetime (parametric, s)', type: 'number', value: draft.motion.particleLifetime ?? 1, min: 0.1, max: 10, step: 0.1 },
      seed: { label: 'Deterministic Seed', type: 'number', value: draft.seed ?? 1337 },
    },
    onConfirm(res) {
      const tpl = String(res.template ?? '');
      if (tpl && PARTICLE_TEMPLATES[tpl]) {
        const loaded = PARTICLE_TEMPLATES[tpl]();
        loaded.name = String(res.name || loaded.name).trim();
        onSave(loaded);
        return;
      }
      const next: JavaParticleEffect = {
        name: String(res.name || draft.name).trim() || 'particle',
        particle: String(res.particle || 'minecraft:flame').trim(),
        force: Boolean(res.force),
        data: {
          color: String(res.color || '#ffffff'),
          toColor: String(res.toColor || '#ffaa00'),
          scale: Number(res.scale ?? 1),
          ...(String(res.block ?? '').trim() ? { block: String(res.block).trim(), item: String(res.block).trim() } : {}),
        },
        emitter: {
          rateMode: String(res.rateMode) as JavaParticleEffect['emitter']['rateMode'],
          count: Number(res.count ?? 10),
          duration: Number(res.duration ?? 1),
          maxParticles: 250,
          shape: {
            type: String(res.shape) as JavaParticleEffect['emitter']['shape']['type'],
            radius: Number(res.radius ?? 0.5),
            surfaceOnly: Boolean(res.surfaceOnly),
            plane: 'xz',
          },
        },
        motion: {
          mode: String(res.motionMode) as JavaParticleEffect['motion']['mode'],
          direction: String(res.direction) as JavaParticleEffect['motion']['direction'],
          vector: [0, 1, 0],
          speed: Number(res.speed ?? 0.1),
          spread: Number(res.spread ?? 0),
          gravity: Number(res.gravity ?? 0),
          orbitSpeed: Number(res.orbitSpeed ?? 0),
          particleLifetime: Number(res.particleLifetime ?? 1),
          sampleIntervalTicks: 2,
        },
        seed: Number(res.seed ?? 1337),
      };
      onSave(next);
    },
  }).show();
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
