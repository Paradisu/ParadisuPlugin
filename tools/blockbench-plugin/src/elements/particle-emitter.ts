/**
 * Custom `OutlinerElement` type for Paradisu Particle Emitters.
 * - Exposes ONLY `position`, `rotation`, and `emit` timeline channels (no `scale`).
 * - Clicking `+` on `Emit` on the emitter's own timeline track (or "Emit at Playhead") fires the
 *   emitter's particle preset directly at that point on the timeline — no Effects track needed.
 * - Renders a live 3D emitter shape wireframe via `NodePreviewController`.
 */
import { PARTICLE_EMITTER_TYPE, type JavaParticleEffect } from '@paradisu/animation-format';
import { buildEmitterShapeWireframe } from '../emitter-shapes.ts';
import { ICON_PARTICLE_EMITTER } from '../icons.ts';
import {
  applyElementPosition,
  applyElementRotation,
  deleteParadisuElements,
  getElementWorldCenter,
  syncElementFixTransform,
} from './index.ts';

const BLOCK = 16;

export interface ParticleEmitterElement extends OutlinerElement {
  preset: string;
  showShape: boolean;
  shapeColor: string;
  previewLoop: boolean;
  audience: string;
}

export interface ParticleEmitterRegistration {
  ElementClass: Omit<typeof OutlinerElement, 'all' | 'selected'> & { all: ParticleEmitterElement[]; selected: ParticleEmitterElement[] };
  create: (preset?: string, name?: string, parent?: BlockbenchGroup) => ParticleEmitterElement | undefined;
  emitAtPlayhead: (emitter: ParticleEmitterElement) => boolean;
  listEmitKeyframes: (emitter: ParticleEmitterElement) => { time: number; preset: string }[];
  syncAll: (presets: Record<string, JavaParticleEffect>, selectedUuid?: string) => void;
  clear: () => void;
  unregister: () => void;
}

export function registerParticleEmitterElement(deps: {
  getPresets: () => Record<string, JavaParticleEffect>;
  onChange: () => void;
  onEditPreset: (presetName: string) => void;
}): ParticleEmitterRegistration {
  const properties: Property[] = [];
  const wireframes = new Map<string, { lines: THREE.LineSegments; key: string }>();

  function disposeWireframe(uuid: string): void {
    const entry = wireframes.get(uuid);
    if (!entry) return;
    wireframes.delete(uuid);
    entry.lines.parent?.remove(entry.lines);
    entry.lines.geometry.dispose();
    entry.lines.material.dispose();
  }

  function updateWireframe(
    element: ParticleEmitterElement,
    presets: Record<string, JavaParticleEffect>,
    selectedUuid?: string,
  ): void {
    if (!element.mesh) return;
    const preset = element.preset ? presets[element.preset] : undefined;
    if (element.showShape === false || element.visibility === false || !preset) {
      disposeWireframe(element.uuid);
      return;
    }
    const isSelected = element.uuid === selectedUuid || element.selected;
    const color = element.shapeColor || '#38bdf8';
    const opacity = isSelected ? 0.95 : 0.45;
    const key = `${JSON.stringify(preset.emitter.shape)}|${preset.motion.direction}|${JSON.stringify(preset.motion.vector)}|${color}|${opacity}`;
    const existing = wireframes.get(element.uuid);
    if (!existing || existing.key !== key || existing.lines.parent !== element.mesh) {
      if (existing) disposeWireframe(element.uuid);
      const lines = buildEmitterShapeWireframe(preset, BLOCK, color, opacity, true);
      lines.name = `paradisu_emitter_${element.uuid}`;
      element.mesh.add(lines);
      wireframes.set(element.uuid, { lines, key });
    }
  }

  function emitAtPlayhead(emitter: ParticleEmitterElement): boolean {
    const anim = (globalThis.Animation as unknown as BlockbenchAnimations)?.selected;
    if (!anim?.getBoneAnimator) return false;
    const animator = anim.getBoneAnimator(emitter);
    if (!animator) return false;
    animator.addToTimeline?.();
    Undo.initEdit({ keyframes: [] });
    const kf = animator.addKeyframe({
      channel: 'emit',
      time: Timeline.time,
      data_points: [{ paradisu_preset: '', paradisu_audience: '' }],
    });
    Undo.finishEdit('Add Paradisu Particle Emit Keyframe');
    return Boolean(kf);
  }

  function listEmitKeyframes(emitter: ParticleEmitterElement): { time: number; preset: string }[] {
    const anim = (globalThis.Animation as unknown as BlockbenchAnimations)?.selected;
    const animator = anim?.animators?.[emitter.uuid] as {
      emit?: { time: number; data_points?: { paradisu_preset?: string }[] }[];
    } | undefined;
    const list = animator?.emit;
    if (!Array.isArray(list)) return [];
    return list
      .map(kf => ({
        time: kf.time,
        preset: kf.data_points?.[0]?.paradisu_preset || emitter.preset || '(none)',
      }))
      .sort((a, b) => a.time - b.time);
  }

  class ParadisuParticleEmitterAnimator extends BoneAnimator {
    constructor(uuid?: string, animation?: BlockbenchAnimation, name?: string) {
      super(uuid, animation, name);
      this.position = [];
      this.rotation = [];
      this.emit = [];
    }
    get name(): string {
      const el = this.getElement();
      return el ? el.name : (this._name ?? 'particle_emitter');
    }
    set name(value: string) {
      this._name = value;
    }
    getElement(): ParticleEmitterElement | undefined {
      this.element = OutlinerNode.uuids[this.uuid] as ParticleEmitterElement | undefined;
      return this.element as ParticleEmitterElement | undefined;
    }
    override select(elementIsSelected?: boolean): this {
      const el = this.getElement();
      if (!el) {
        if (typeof unselectAllElements === 'function') unselectAllElements();
        return this;
      }
      if (el.locked) return this;
      if (elementIsSelected !== true) el.select();
      GeneralAnimator.prototype.select.call(this);
      if (el.parent && el.parent !== 'root') el.parent.openUp?.();
      return this;
    }
    override displayPosition(arr?: number[], multiplier = 1): this {
      applyElementPosition(this.getElement()?.mesh, arr, multiplier);
      return this;
    }
    override displayRotation(arr?: number[], multiplier = 1): this {
      applyElementRotation(this.getElement()?.mesh, arr, multiplier);
      return this;
    }
    override displayFrame(multiplier = 1): void {
      const el = this.getElement();
      if (!el?.mesh) return;
      if (!this.muted?.position) this.displayPosition(this.interpolate('position'), multiplier);
      if (!this.muted?.rotation) this.displayRotation(this.interpolate('rotation'), multiplier);
    }
  }
  ParadisuParticleEmitterAnimator.prototype.type = PARTICLE_EMITTER_TYPE;
  ParadisuParticleEmitterAnimator.prototype.channels = {
    position: { name: 'Position', mutable: true, transform: true, max_data_points: 2 },
    rotation: { name: 'Rotation', mutable: true, transform: true, max_data_points: 2 },
    emit: { name: 'Emit', mutable: false, transform: false, max_data_points: 1 },
  };

  class ParadisuParticleEmitter extends OutlinerElement {
    preset = '';
    showShape = true;
    shapeColor = '#38bdf8';
    previewLoop = true;
    audience = 'all';

    constructor(data?: Record<string, any>, uuid?: string) {
      super(data, uuid);
      for (const key in ParadisuParticleEmitter.properties) {
        ParadisuParticleEmitter.properties[key].reset(this);
      }
      if (data) this.extend(data);
    }
    get origin(): [number, number, number] {
      return this.position;
    }
    getWorldCenter(): THREE.Vector3 {
      return getElementWorldCenter(this);
    }
    override extend(data: Record<string, any>): this {
      for (const key in ParadisuParticleEmitter.properties) {
        ParadisuParticleEmitter.properties[key].merge(this, data);
      }
      this.sanitizeName?.();
      return this;
    }
    override select(event?: unknown, isOutlinerClick?: boolean): this {
      super.select(event, isOutlinerClick);
      const anim = (globalThis.Animation as unknown as BlockbenchAnimations)?.selected;
      if (typeof Animator !== 'undefined' && Animator.open && anim?.getBoneAnimator) {
        anim.getBoneAnimator(this)?.select(true);
      }
      return this;
    }
    override unselect(...args: unknown[]): this {
      if (typeof Animator !== 'undefined' && Animator.open && Timeline.selected_animator?.element === this) {
        Timeline.selected_animator.selected = false;
      }
      return super.unselect(...args);
    }
    static override behavior = {
      movable: true,
      rotatable: true,
      unique_name: true,
    };
  }

  ParadisuParticleEmitter.prototype.title = 'Particle Emitter';
  ParadisuParticleEmitter.prototype.type = PARTICLE_EMITTER_TYPE;
  ParadisuParticleEmitter.prototype.icon = ICON_PARTICLE_EMITTER;
  ParadisuParticleEmitter.prototype.visibility = true;
  ParadisuParticleEmitter.prototype.buttons = [
    Outliner.buttons.locked,
    Outliner.buttons.visibility,
  ].filter(Boolean);
  ParadisuParticleEmitter.prototype.menu = new Menu([
    {
      name: 'Emit at Playhead',
      icon: ICON_PARTICLE_EMITTER,
      click: (em: ParticleEmitterElement) => {
        emitAtPlayhead(em);
        deps.onChange();
      },
    },
    {
      name: 'Edit Preset in Studio…',
      icon: 'auto_awesome',
      click: (em: ParticleEmitterElement) => {
        if (em.preset) deps.onEditPreset(em.preset);
      },
    },
    new MenuSeparator('manage'),
    ...(Outliner.control_menu_group ?? []),
    'rename',
    'toggle_visibility',
    {
      name: 'Delete',
      icon: 'delete',
      click: (em: ParticleEmitterElement) => deleteParadisuElements([em], deps.onChange),
    },
  ]);
  ParadisuParticleEmitter.animator = ParadisuParticleEmitterAnimator;

  const prop = (
    type: 'string' | 'number' | 'boolean' | 'vector',
    name: string,
    opts?: ConstructorParameters<typeof Property>[3],
  ) => {
    properties.push(new Property(ParadisuParticleEmitter, type, name, opts));
  };

  prop('string', 'name', { default: 'particle_emitter' });
  prop('vector', 'position');
  prop('vector', 'rotation');
  prop('boolean', 'visibility', { default: true });
  prop('boolean', 'locked', { default: false });
  prop('string', 'preset', {
    default: '',
    inputs: {
      element_panel: { input: { label: 'Particle Preset', type: 'text' }, onChange: deps.onChange },
    },
  });
  prop('string', 'shapeColor', {
    default: '#38bdf8',
    inputs: {
      element_panel: { input: { label: 'Shape Color', type: 'color' }, onChange: deps.onChange },
    },
  });
  prop('string', 'audience', {
    default: 'all',
    inputs: {
      element_panel: { input: { label: 'Audience', type: 'text' }, onChange: deps.onChange },
    },
  });
  prop('boolean', 'showShape', {
    default: true,
    inputs: {
      element_panel: { input: { label: 'Show Shape', type: 'checkbox' }, onChange: deps.onChange },
    },
  });
  prop('boolean', 'previewLoop', {
    default: true,
    inputs: {
      element_panel: { input: { label: 'Idle Loop Preview', type: 'checkbox' }, onChange: deps.onChange },
    },
  });

  OutlinerElement.registerType(ParadisuParticleEmitter, PARTICLE_EMITTER_TYPE);

  new NodePreviewController(ParadisuParticleEmitter, {
    setup(element: ParticleEmitterElement) {
      const mesh = new THREE.Object3D();
      if (Project?.nodes_3d) Project.nodes_3d[element.uuid] = mesh;
      mesh.name = element.uuid;
      mesh.visible = element.visibility !== false;
      this.updateTransform?.(element);
      updateWireframe(element, deps.getPresets());
      this.dispatchEvent('setup', { element });
    },
    updateTransform(element: ParticleEmitterElement) {
      NodePreviewController.prototype.updateTransform?.call(this, element);
      syncElementFixTransform(element.mesh);
      updateWireframe(element, deps.getPresets());
      this.dispatchEvent('update_transform', { element });
    },
    updateSelection(element: ParticleEmitterElement) {
      updateWireframe(element, deps.getPresets(), element.selected ? element.uuid : undefined);
      this.dispatchEvent('update_selection', { element });
    },
    updateGeometry(element: ParticleEmitterElement) {
      updateWireframe(element, deps.getPresets());
    },
    remove(element: ParticleEmitterElement) {
      disposeWireframe(element.uuid);
      NodePreviewController.prototype.remove?.call(this, element);
    },
  });

  const TypedClass = ParadisuParticleEmitter as unknown as Omit<typeof OutlinerElement, 'all' | 'selected'> & {
    all: ParticleEmitterElement[];
    selected: ParticleEmitterElement[];
  };

  return {
    ElementClass: TypedClass,
    create(preset = '', name = 'particle_emitter', parent?: BlockbenchGroup): ParticleEmitterElement | undefined {
      if (!Project) return undefined;
      const elements: OutlinerElement[] = [];
      Undo.initEdit({ elements, outliner: true });
      const el = new ParadisuParticleEmitter({ name, preset }) as unknown as ParticleEmitterElement;
      el.addTo(parent).init();
      el.createUniqueName();
      el.select();
      elements.push(el);
      Undo.finishEdit('Add Paradisu Particle Emitter');
      return el;
    },
    emitAtPlayhead,
    listEmitKeyframes,
    syncAll(presets: Record<string, JavaParticleEffect>, selectedUuid?: string): void {
      if (!Project) {
        [...wireframes.keys()].forEach(disposeWireframe);
        return;
      }
      const active = new Set<string>();
      for (const el of TypedClass.all ?? []) {
        active.add(el.uuid);
        updateWireframe(el, presets, selectedUuid);
      }
      for (const uuid of [...wireframes.keys()]) {
        if (!active.has(uuid)) disposeWireframe(uuid);
      }
    },
    clear(): void {
      [...wireframes.keys()].forEach(disposeWireframe);
    },
    unregister(): void {
      [...wireframes.keys()].forEach(disposeWireframe);
      properties.forEach(p => p.delete());
      if (OutlinerElement.types) delete OutlinerElement.types[PARTICLE_EMITTER_TYPE];
    },
  };
}
