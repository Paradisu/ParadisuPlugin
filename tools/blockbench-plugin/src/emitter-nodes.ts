/**
 * First-class Particle Emitter Group nodes in Blockbench:
 * - Creatable & positionable directly from Animate (and Edit) mode
 * - Renders live 3D emitter shape wireframes attached to `group.mesh`
 * - One-click "Trigger at Playhead" keyframe authoring on the Effects track
 */
import type { JavaParticleEffect, ParticleEmitterNodeConfig } from '@paradisu/animation-format';
import { buildEmitterShapeWireframe } from './emitter-shapes.ts';

const BLOCK = 16;

export function defaultEmitterNodeConfig(preset = ''): ParticleEmitterNodeConfig {
  return {
    preset,
    showShape: true,
    shapeColor: '#38bdf8',
    previewLoop: true,
    audience: 'all',
  };
}

export function readEmitterConfig(group: BlockbenchGroup | null | undefined): ParticleEmitterNodeConfig | undefined {
  const raw = group?.paradisu_particle_emitter;
  if (!raw) return undefined;
  try {
    return typeof raw === 'string'
      ? (JSON.parse(raw) as ParticleEmitterNodeConfig)
      : (raw as ParticleEmitterNodeConfig);
  } catch {
    return undefined;
  }
}

export function writeEmitterConfig(group: BlockbenchGroup, config: ParticleEmitterNodeConfig): void {
  group.paradisu_particle_emitter = JSON.stringify(config);
  if (Project) Project.saved = false;
}

/** Manages 3D emitter shape wireframes attached to Particle Emitter Group nodes. */
export class EmitterNodeRenderer {
  private readonly wireframes = new Map<string, { lines: THREE.LineSegments; key: string }>();

  sync(presets: Record<string, JavaParticleEffect>, selectedUuid?: string): void {
    if (!Project) return this.clear();
    const active = new Set<string>();

    for (const group of Group.all) {
      const cfg = readEmitterConfig(group);
      if (!cfg) continue;
      active.add(group.uuid);

      const preset = cfg.preset ? presets[cfg.preset] : undefined;
      if (cfg.showShape === false || !preset) {
        if (this.wireframes.has(group.uuid)) this.dispose(group.uuid);
        continue;
      }

      const isSelected = group.uuid === selectedUuid;
      const color = cfg.shapeColor || '#38bdf8';
      const opacity = isSelected ? 0.95 : 0.45;
      const key = `${JSON.stringify(preset.emitter.shape)}|${preset.motion.direction}|${JSON.stringify(preset.motion.vector)}|${color}|${opacity}`;
      const existing = this.wireframes.get(group.uuid);

      if (!existing || existing.key !== key || existing.lines.parent !== group.mesh) {
        if (existing) this.dispose(group.uuid);
        const lines = buildEmitterShapeWireframe(preset, BLOCK, color, opacity, true);
        lines.name = `paradisu_emitter_${group.uuid}`;
        group.mesh.add(lines);
        this.wireframes.set(group.uuid, { lines, key });
      }
    }

    for (const uuid of [...this.wireframes.keys()]) {
      if (!active.has(uuid)) this.dispose(uuid);
    }
  }

  clear(): void {
    [...this.wireframes.keys()].forEach(uuid => this.dispose(uuid));
  }

  private dispose(uuid: string): void {
    const entry = this.wireframes.get(uuid);
    if (!entry) return;
    this.wireframes.delete(uuid);
    entry.lines.parent?.remove(entry.lines);
    entry.lines.geometry.dispose();
    entry.lines.material.dispose();
  }
}

function selectedGroup(): BlockbenchGroup | undefined {
  if (Group.first_selected) return Group.first_selected;
  return Array.isArray(Group.selected) ? Group.selected[0] : (Group.selected ?? undefined);
}

/** Creates a new Particle Emitter Group node (works in both Animate and Edit modes). */
export function createParticleEmitterNode(preset = '', name = 'particle_emitter'): BlockbenchGroup | undefined {
  if (!Project) return undefined;
  const parent = selectedGroup();
  const origin: [number, number, number] = parent?.origin ? [...parent.origin] : [0, 0, 0];
  Undo.initEdit({ outliner: true });
  const group = new Group({ name, origin });
  group.createUniqueName();
  group.paradisu_particle_emitter = JSON.stringify(defaultEmitterNodeConfig(preset));
  group.addTo(parent).init();
  group.select();
  Undo.finishEdit('Add Paradisu Particle Emitter');
  return group;
}

/** Updates a Particle Emitter node's base origin directly from Animate or Edit mode. */
export function setEmitterOrigin(group: BlockbenchGroup, origin: [number, number, number]): void {
  Undo.initEdit({ groups: [group] });
  group.origin[0] = origin[0];
  group.origin[1] = origin[1];
  group.origin[2] = origin[2];
  group.mesh?.position.set(origin[0], origin[1], origin[2]);
  Undo.finishEdit('Move Paradisu Particle Emitter Origin');
}

/** Inserts a `particle` keyframe on the active animation's Effects track targeting this emitter node. */
export function triggerEmitterAtPlayhead(group: BlockbenchGroup, cfg: ParticleEmitterNodeConfig): boolean {
  const anim = (globalThis.Animation as unknown as BlockbenchAnimations).selected;
  if (!anim) return false;
  const effects = anim.animators?.effects;
  if (!effects || typeof effects.addKeyframe !== 'function') return false;
  Undo.initEdit({ keyframes: [] });
  const kf = effects.addKeyframe({
    channel: 'particle',
    time: Timeline.time,
    data_points: [
      {
        effect: '',
        locator: group.name,
        script: '',
        paradisu_preset: cfg.preset,
        paradisu_audience: cfg.audience && cfg.audience !== 'all' ? cfg.audience : '',
      },
    ],
  });
  Undo.finishEdit('Trigger Paradisu Particle Emitter');
  return Boolean(kf);
}

/** Lists all particle keyframes in the active animation targeting this emitter bone. */
export function listEmitterKeyframes(group: BlockbenchGroup): { time: number; preset: string }[] {
  const anim = (globalThis.Animation as unknown as BlockbenchAnimations).selected;
  const list = anim?.animators?.effects?.particle;
  if (!Array.isArray(list)) return [];
  const target = group.name.toLowerCase();
  const out: { time: number; preset: string }[] = [];
  for (const kf of list) {
    for (const dp of kf.data_points ?? []) {
      if ((dp.locator ?? '').toLowerCase() === target) {
        out.push({ time: kf.time, preset: (dp as { paradisu_preset?: string }).paradisu_preset || dp.effect || '' });
      }
    }
  }
  return out.sort((a, b) => a.time - b.time);
}
