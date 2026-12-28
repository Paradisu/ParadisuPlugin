/**
 * Custom `OutlinerElement` type for 3D-rigged Paradisu Text Displays.
 * - Exposes native `position`, `rotation`, `scale`, and `text` timeline channels.
 * - Renders a live Minecraft-scale `CanvasTexture` plane via `NodePreviewController`.
 * - Persists all properties directly on the element in `.bbmodel` `elements[]`.
 */
import { TEXT_DISPLAY_TYPE, TEXT_SECONDS, type TextAlignment, type TextBillboard, type TextDisplayConfig } from '@paradisu/animation-format';
import type { FontRegistry } from '../font-loader.ts';
import { ICON_TEXT_DISPLAY } from '../icons.ts';
import { renderTextDisplayCanvas } from '../text-renderer.ts';
import {
  applyElementPosition,
  applyElementRotation,
  applyElementScale,
  deleteParadisuElements,
  getElementWorldCenter,
  syncElementFixTransform,
} from './index.ts';

/** 1 Minecraft pixel = 1/40 block = 0.4 Blockbench units. */
const UNITS_PER_PIXEL = 0.4;

export interface TextDisplayElement extends OutlinerElement {
  text: string;
  lineWidth: number;
  backgroundColor: string;
  textOpacity: number;
  alignment: TextAlignment;
  shadow: boolean;
  seeThrough: boolean;
  billboard: TextBillboard;
  audience: string;
  scale: [number, number, number];
}

export interface TextDisplayRegistration {
  ElementClass: Omit<typeof OutlinerElement, 'all' | 'selected'> & { all: TextDisplayElement[]; selected: TextDisplayElement[] };
  create: (name?: string, parent?: BlockbenchGroup) => TextDisplayElement | undefined;
  syncAll: () => void;
  clear: () => void;
  unregister: () => void;
}

export function registerTextDisplayElement(deps: {
  fonts: FontRegistry;
  onChange: () => void;
}): TextDisplayRegistration {
  const properties: Property[] = [];
  const planes = new Map<string, { mesh: THREE.Mesh; key: string; billboard: TextBillboard }>();

  function disposePlane(uuid: string): void {
    const entry = planes.get(uuid);
    if (!entry) return;
    planes.delete(uuid);
    entry.mesh.parent?.remove(entry.mesh);
    entry.mesh.geometry.dispose();
    entry.mesh.material.map?.dispose();
    entry.mesh.material.dispose();
  }

  function activeTimedText(element: TextDisplayElement): string | undefined {
    if (!Modes.animate) return undefined;
    const anim = (globalThis.Animation as unknown as BlockbenchAnimations)?.selected;
    const animator = anim?.animators?.[element.uuid] as { text?: { time: number; data_points?: { paradisu_text?: string; paradisu_seconds?: number }[] }[] } | undefined;
    const kfs = animator?.text;
    if (!Array.isArray(kfs) || kfs.length === 0) return undefined;
    const tick = Timeline.time * 20;
    for (const kf of kfs) {
      for (const dp of kf.data_points ?? []) {
        if (!dp.paradisu_text) continue;
        const start = Math.round(kf.time * 20);
        const end = start + Math.round(Number(dp.paradisu_seconds ?? TEXT_SECONDS) * 20);
        if (tick >= start && tick < end) return dp.paradisu_text;
      }
    }
    return undefined;
  }

  function applyBillboard(mesh: THREE.Mesh, billboard: TextBillboard): void {
    if (billboard === 'fixed') {
      mesh.rotation.set(0, 0, 0);
      return;
    }
    const cam = Preview.selected?.camera;
    if (!cam) return;
    const camPos = new THREE.Vector3();
    cam.getWorldPosition(camPos);
    if (billboard === 'center') {
      mesh.lookAt(camPos);
    } else if (billboard === 'vertical') {
      const selfPos = new THREE.Vector3();
      mesh.getWorldPosition(selfPos);
      mesh.lookAt(new THREE.Vector3(camPos.x, selfPos.y, camPos.z));
    } else if (billboard === 'horizontal') {
      const selfPos = new THREE.Vector3();
      mesh.getWorldPosition(selfPos);
      mesh.lookAt(new THREE.Vector3(selfPos.x, camPos.y, camPos.z));
    }
  }

  function updatePlane(element: TextDisplayElement): void {
    if (!element.mesh) return;
    const displayText = activeTimedText(element) ?? element.text ?? '';
    const cfg: TextDisplayConfig = {
      text: displayText,
      lineWidth: Number(element.lineWidth) || 200,
      backgroundColor: element.backgroundColor || 'default',
      textOpacity: Number(element.textOpacity ?? 255),
      alignment: (element.alignment || 'center') as TextAlignment,
      shadow: Boolean(element.shadow),
      seeThrough: Boolean(element.seeThrough),
      billboard: (element.billboard || 'fixed') as TextBillboard,
      audience: element.audience || 'all',
    };
    const key = JSON.stringify(cfg);
    const existing = planes.get(element.uuid);
    if (!existing || existing.key !== key || existing.mesh.parent !== element.mesh) {
      if (existing) disposePlane(element.uuid);
      const { canvas, pixelWidth, pixelHeight } = renderTextDisplayCanvas(cfg, deps.fonts);
      const tex = new THREE.CanvasTexture(canvas);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.LinearFilter;
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        side: THREE.DoubleSide,
        depthTest: !cfg.seeThrough,
      });
      const geo = new THREE.PlaneGeometry(pixelWidth * UNITS_PER_PIXEL, pixelHeight * UNITS_PER_PIXEL);
      const plane = new THREE.Mesh(geo, mat);
      plane.name = `paradisu_text_${element.uuid}`;
      element.mesh.add(plane);
      planes.set(element.uuid, { mesh: plane, key, billboard: cfg.billboard ?? 'fixed' });
    }
    const entry = planes.get(element.uuid)!;
    entry.mesh.visible = element.visibility !== false;
    applyBillboard(entry.mesh, entry.billboard);
  }

  class ParadisuTextDisplayAnimator extends BoneAnimator {
    constructor(uuid?: string, animation?: BlockbenchAnimation, name?: string) {
      super(uuid, animation, name);
      this.position = [];
      this.rotation = [];
      this.scale = [];
      this.text = [];
    }
    get name(): string {
      const el = this.getElement();
      return el ? el.name : (this._name ?? 'text_display');
    }
    set name(value: string) {
      this._name = value;
    }
    getElement(): TextDisplayElement | undefined {
      this.element = OutlinerNode.uuids[this.uuid] as TextDisplayElement | undefined;
      return this.element as TextDisplayElement | undefined;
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
    override displayScale(arr?: number[], multiplier = 1): this {
      applyElementScale(this.getElement()?.mesh, arr, multiplier);
      return this;
    }
    override displayFrame(multiplier = 1): void {
      const el = this.getElement();
      if (!el?.mesh) return;
      if (!this.muted?.position) this.displayPosition(this.interpolate('position'), multiplier);
      if (!this.muted?.rotation) this.displayRotation(this.interpolate('rotation'), multiplier);
      if (!this.muted?.scale) this.displayScale(this.interpolate('scale'), multiplier);
      updatePlane(el);
    }
  }
  ParadisuTextDisplayAnimator.prototype.type = TEXT_DISPLAY_TYPE;
  ParadisuTextDisplayAnimator.prototype.channels = {
    position: { name: 'Position', mutable: true, transform: true, max_data_points: 2 },
    rotation: { name: 'Rotation', mutable: true, transform: true, max_data_points: 2 },
    scale: { name: 'Scale', mutable: true, transform: true, max_data_points: 2 },
    text: { name: 'Text', mutable: false, transform: false, max_data_points: 1 },
  };

  class ParadisuTextDisplay extends OutlinerElement {
    text = '<gold>Text Display';
    lineWidth = 200;
    backgroundColor = 'default';
    textOpacity = 255;
    alignment: TextAlignment = 'center';
    shadow = false;
    seeThrough = false;
    billboard: TextBillboard = 'fixed';
    audience = 'all';
    override scale: [number, number, number] = [1, 1, 1];

    constructor(data?: Record<string, any>, uuid?: string) {
      super(data, uuid);
      for (const key in ParadisuTextDisplay.properties) {
        ParadisuTextDisplay.properties[key].reset(this);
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
      for (const key in ParadisuTextDisplay.properties) {
        ParadisuTextDisplay.properties[key].merge(this, data);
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
      scalable: true,
      unique_name: true,
    };
  }

  ParadisuTextDisplay.prototype.title = 'Text Display';
  ParadisuTextDisplay.prototype.type = TEXT_DISPLAY_TYPE;
  ParadisuTextDisplay.prototype.icon = ICON_TEXT_DISPLAY;
  ParadisuTextDisplay.prototype.visibility = true;
  ParadisuTextDisplay.prototype.buttons = [
    Outliner.buttons.locked,
    Outliner.buttons.visibility,
  ].filter(Boolean);
  ParadisuTextDisplay.prototype.menu = new Menu([
    ...(Outliner.control_menu_group ?? []),
    new MenuSeparator('manage'),
    'rename',
    'toggle_visibility',
    {
      name: 'Delete',
      icon: 'delete',
      click: (el: TextDisplayElement) => deleteParadisuElements([el], deps.onChange),
    },
  ]);
  ParadisuTextDisplay.animator = ParadisuTextDisplayAnimator;

  const prop = (
    type: 'string' | 'number' | 'boolean' | 'vector',
    name: string,
    opts?: ConstructorParameters<typeof Property>[3],
  ) => {
    properties.push(new Property(ParadisuTextDisplay, type, name, opts));
  };

  prop('string', 'name', { default: 'text_display' });
  prop('vector', 'position');
  prop('vector', 'rotation');
  prop('vector', 'scale', { default: [1, 1, 1] });
  prop('boolean', 'visibility', { default: true });
  prop('boolean', 'locked', { default: false });
  prop('string', 'text', {
    default: '<gold>Text Display',
    inputs: {
      element_panel: {
        input: { label: 'Text (MiniMessage)', type: 'textarea' },
        onChange: deps.onChange,
      },
    },
  });
  prop('number', 'lineWidth', {
    default: 200,
    inputs: {
      element_panel: {
        input: { label: 'Line Width', type: 'number', min: 1 },
        onChange: deps.onChange,
      },
    },
  });
  prop('number', 'textOpacity', {
    default: 255,
    inputs: {
      element_panel: {
        input: { label: 'Opacity (0-255)', type: 'number', min: 0, max: 255 },
        onChange: deps.onChange,
      },
    },
  });
  prop('string', 'backgroundColor', {
    default: 'default',
    inputs: {
      element_panel: {
        input: { label: 'Background', type: 'text' },
        onChange: deps.onChange,
      },
    },
  });
  prop('string', 'alignment', {
    default: 'center',
    inputs: {
      element_panel: {
        input: { label: 'Alignment', type: 'select', options: { left: 'Left', center: 'Center', right: 'Right' } },
        onChange: deps.onChange,
      },
    },
  });
  prop('string', 'billboard', {
    default: 'fixed',
    inputs: {
      element_panel: {
        input: {
          label: 'Billboard',
          type: 'select',
          options: { fixed: 'Fixed (3D)', center: 'Center', vertical: 'Vertical', horizontal: 'Horizontal' },
        },
        onChange: deps.onChange,
      },
    },
  });
  prop('boolean', 'shadow', {
    default: false,
    inputs: {
      element_panel: { input: { label: 'Shadow', type: 'checkbox' }, onChange: deps.onChange },
    },
  });
  prop('boolean', 'seeThrough', {
    default: false,
    inputs: {
      element_panel: { input: { label: 'See Through', type: 'checkbox' }, onChange: deps.onChange },
    },
  });
  prop('string', 'audience', {
    default: 'all',
    inputs: {
      element_panel: { input: { label: 'Audience', type: 'text' }, onChange: deps.onChange },
    },
  });

  OutlinerElement.registerType(ParadisuTextDisplay, TEXT_DISPLAY_TYPE);

  new NodePreviewController(ParadisuTextDisplay, {
    setup(element: TextDisplayElement) {
      const mesh = new THREE.Object3D();
      if (Project?.nodes_3d) Project.nodes_3d[element.uuid] = mesh;
      mesh.name = element.uuid;
      mesh.visible = element.visibility !== false;
      this.updateTransform?.(element);
      updatePlane(element);
      this.dispatchEvent('setup', { element });
    },
    updateTransform(element: TextDisplayElement) {
      NodePreviewController.prototype.updateTransform?.call(this, element);
      if (element.mesh && element.scale) {
        element.mesh.scale.set(element.scale[0] ?? 1, element.scale[1] ?? 1, element.scale[2] ?? 1);
      }
      syncElementFixTransform(element.mesh);
      updatePlane(element);
      this.dispatchEvent('update_transform', { element });
    },
    updateGeometry(element: TextDisplayElement) {
      updatePlane(element);
    },
    remove(element: TextDisplayElement) {
      disposePlane(element.uuid);
      NodePreviewController.prototype.remove?.call(this, element);
    },
  });

  const TypedClass = ParadisuTextDisplay as unknown as Omit<typeof OutlinerElement, 'all' | 'selected'> & {
    all: TextDisplayElement[];
    selected: TextDisplayElement[];
  };

  return {
    ElementClass: TypedClass,
    create(name = 'text_display', parent?: BlockbenchGroup): TextDisplayElement | undefined {
      if (!Project) return undefined;
      const elements: OutlinerElement[] = [];
      Undo.initEdit({ elements, outliner: true });
      const el = new ParadisuTextDisplay({ name }) as unknown as TextDisplayElement;
      el.addTo(parent).init();
      el.createUniqueName();
      el.select();
      elements.push(el);
      Undo.finishEdit('Add Paradisu Text Display');
      return el;
    },
    syncAll(): void {
      if (!Project) {
        [...planes.keys()].forEach(disposePlane);
        return;
      }
      const active = new Set<string>();
      for (const el of TypedClass.all ?? []) {
        active.add(el.uuid);
        updatePlane(el);
      }
      for (const uuid of [...planes.keys()]) {
        if (!active.has(uuid)) disposePlane(uuid);
      }
    },
    clear(): void {
      [...planes.keys()].forEach(disposePlane);
    },
    unregister(): void {
      [...planes.keys()].forEach(disposePlane);
      properties.forEach(p => p.delete());
      if (OutlinerElement.types) delete OutlinerElement.types[TEXT_DISPLAY_TYPE];
    },
  };
}
