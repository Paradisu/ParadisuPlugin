/**
 * Custom `OutlinerElement` type for Paradisu Cameras.
 * - Exposes ONLY `position`, `rotation`, and `cut` timeline channels (no `scale`).
 * - Renders a live 3D FOV frustum via `NodePreviewController` and 3D spline paths via `CameraPathOverlay`.
 * - Supports "Look Through Camera" viewport mode and one-click Attach/Detach In-Game Camera.
 */
import { CAMERA_TYPE, type Vec3 } from '@paradisu/animation-format';
import { CameraPathOverlay, sampleCameraPath, type CameraKeyframePoint } from '../camera-path.ts';
import { ICON_CAMERA } from '../icons.ts';
import {
  applyElementPosition,
  applyElementRotation,
  deleteParadisuElements,
  getElementWorldCenter,
  syncElementFixTransform,
} from './index.ts';

export interface CameraElement extends OutlinerElement {
  fov: number;
  lookAtBone: string;
  showPath: boolean;
  showFrustum: boolean;
  pathColor: string;
}

export interface CameraRegistration {
  ElementClass: Omit<typeof OutlinerElement, 'all' | 'selected'> & { all: CameraElement[]; selected: CameraElement[] };
  create: (name?: string, parent?: BlockbenchGroup) => CameraElement | undefined;
  activeLookThrough: () => CameraElement | undefined;
  toggleLookThrough: (uuid: string | undefined) => void;
  syncAll: (animation: BlockbenchAnimation | null) => void;
  clear: () => void;
  unregister: () => void;
}

/** Builds a 3D camera frustum wireframe facing +Z (in Blockbench units). */
function buildFrustumGeometry(fovDeg: number, depth = 14): THREE.BufferGeometry {
  const halfH = Math.tan(((fovDeg * Math.PI) / 180) / 2) * depth;
  const halfW = halfH * (16 / 9);
  const pts = [
    0, 0, 0, -halfW, halfH, depth,
    0, 0, 0, halfW, halfH, depth,
    0, 0, 0, halfW, -halfH, depth,
    0, 0, 0, -halfW, -halfH, depth,
    -halfW, halfH, depth, halfW, halfH, depth,
    halfW, halfH, depth, halfW, -halfH, depth,
    halfW, -halfH, depth, -halfW, -halfH, depth,
    -halfW, -halfH, depth, -halfW, halfH, depth,
    -halfW * 0.35, halfH, depth, 0, halfH * 1.25, depth,
    halfW * 0.35, halfH, depth, 0, halfH * 1.25, depth,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geo;
}

export function registerCameraElement(deps: {
  onChange: () => void;
  onToggleAttachInGame: (camera: CameraElement) => void;
  isAttachedInGame: (camera: CameraElement) => boolean;
}): CameraRegistration {
  const properties: Property[] = [];
  const frustums = new Map<string, { lines: THREE.LineSegments; key: string }>();
  const pathOverlay = new CameraPathOverlay();
  let lookThroughUuid: string | undefined;
  let savedFov: number | undefined;

  function disposeFrustum(uuid: string): void {
    const entry = frustums.get(uuid);
    if (!entry) return;
    frustums.delete(uuid);
    entry.lines.parent?.remove(entry.lines);
    entry.lines.geometry.dispose();
    entry.lines.material.dispose();
  }

  function updateFrustum(element: CameraElement): void {
    if (!element.mesh) return;
    if (element.showFrustum === false || element.visibility === false) {
      disposeFrustum(element.uuid);
      return;
    }
    const fov = Number(element.fov) || 70;
    const color = element.pathColor || '#38bdf8';
    const key = `${fov}|${color}`;
    const existing = frustums.get(element.uuid);
    if (!existing || existing.key !== key || existing.lines.parent !== element.mesh) {
      if (existing) disposeFrustum(element.uuid);
      const geo = buildFrustumGeometry(fov);
      const mat = new THREE.LineBasicMaterial({ color });
      const lines = new THREE.LineSegments(geo, mat);
      lines.name = `paradisu_camera_${element.uuid}`;
      element.mesh.add(lines);
      frustums.set(element.uuid, { lines, key });
    }
  }

  /** Hides the Z-axis ring and raycast picker on Blockbench's rotate gizmo when a ParadisuCamera is selected. */
  function syncRotateGizmoZAxis(hideZ: boolean): void {
    if (typeof Transformer === 'undefined' || !Array.isArray(Transformer.children)) return;
    const RotateCtor = (THREE as unknown as { TransformGizmoRotate?: new (...args: unknown[]) => unknown }).TransformGizmoRotate;
    for (const gizmo of Transformer.children) {
      const isRotate = RotateCtor
        ? gizmo instanceof RotateCtor
        : gizmo.constructor?.name === 'TransformGizmoRotate';
      if (!isRotate) continue;
      for (const group of [gizmo.handles, gizmo.pickers]) {
        for (const child of group?.children ?? []) {
          if (child.name === 'Z') child.visible = !hideZ;
        }
      }
    }
  }

  /** Clamps Z rotation to 0 on all rotation keyframes of a camera's animator so Z roll never interpolates. */
  function clampCameraRotationKeyframes(anim: BlockbenchAnimation | null, uuid: string): void {
    const animator = anim?.animators?.[uuid] as BoneAnimatorData | undefined;
    const rotKfs = animator?.rotation ?? animator?.keyframes?.filter(k => k.channel === 'rotation') ?? [];
    for (const kf of rotKfs) {
      for (const dp of kf.data_points ?? []) {
        if (dp.z !== 0 && dp.z !== '0') dp.z = 0;
      }
    }
  }

  function toggleLookThrough(uuid: string | undefined): void {
    if (lookThroughUuid === uuid || !uuid) {
      lookThroughUuid = undefined;
      if (savedFov !== undefined && Preview.selected?.camera) {
        Preview.selected.camera.fov = savedFov;
        Preview.selected.camera.updateProjectionMatrix();
        savedFov = undefined;
      }
      return;
    }
    if (savedFov === undefined && Preview.selected?.camera) {
      savedFov = Preview.selected.camera.fov;
    }
    lookThroughUuid = uuid;
    syncViewportCamera();
  }

  function findTargetMesh(name: string | undefined): THREE.Object3D | undefined {
    if (!name) return undefined;
    const lower = name.toLowerCase();
    const group = Group.all.find(g => g.name.toLowerCase() === lower);
    if (group?.mesh) return group.mesh;
    const el = (typeof Outliner !== 'undefined' ? Outliner.elements : []).find(e => e.name.toLowerCase() === lower);
    return el?.mesh;
  }

  function syncViewportCamera(): void {
    if (!lookThroughUuid || !Preview.selected?.camera) return;
    const camEl = (TypedClass.all ?? []).find(c => c.uuid === lookThroughUuid);
    if (!camEl?.mesh) {
      toggleLookThrough(undefined);
      return;
    }
    const cam = Preview.selected.camera;
    const pos = new THREE.Vector3();
    camEl.mesh.getWorldPosition(pos);
    cam.position.copy(pos);
    cam.fov = Number(camEl.fov) || 70;
    cam.updateProjectionMatrix();

    const target = new THREE.Vector3();
    const lookMesh = findTargetMesh(camEl.lookAtBone);
    if (lookMesh) {
      lookMesh.getWorldPosition(target);
    } else {
      const q = new THREE.Quaternion();
      camEl.mesh.getWorldQuaternion(q);
      target.copy(pos).add(new THREE.Vector3(0, 0, 16).applyQuaternion(q));
    }
    if (Preview.selected.controls) {
      Preview.selected.controls.target.copy(target);
      Preview.selected.controls.update();
    } else {
      cam.lookAt(target);
    }
  }

  class ParadisuCameraAnimator extends BoneAnimator {
    constructor(uuid?: string, animation?: BlockbenchAnimation, name?: string) {
      super(uuid, animation, name);
      this.position = [];
      this.rotation = [];
      this.cut = [];
    }
    get name(): string {
      const el = this.getElement();
      return el ? el.name : (this._name ?? 'camera');
    }
    set name(value: string) {
      this._name = value;
    }
    getElement(): CameraElement | undefined {
      this.element = OutlinerNode.uuids[this.uuid] as CameraElement | undefined;
      return this.element as CameraElement | undefined;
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
      if (arr) applyElementRotation(this.getElement()?.mesh, [arr[0], arr[1], 0], multiplier);
      return this;
    }
    override displayFrame(multiplier = 1): void {
      const el = this.getElement();
      if (!el?.mesh) return;
      if (!this.muted?.position) this.displayPosition(this.interpolate('position'), multiplier);
      if (!this.muted?.rotation) this.displayRotation(this.interpolate('rotation'), multiplier);
      syncViewportCamera();
    }
  }
  ParadisuCameraAnimator.prototype.type = CAMERA_TYPE;
  ParadisuCameraAnimator.prototype.channels = {
    position: { name: 'Position', mutable: true, transform: true, max_data_points: 2 },
    rotation: { name: 'Rotation', mutable: true, transform: true, max_data_points: 2 },
    cut: { name: 'Camera Cut', mutable: false, transform: false, max_data_points: 1 },
  };

  class ParadisuCamera extends OutlinerElement {
    fov = 70;
    lookAtBone = '';
    showPath = true;
    showFrustum = true;
    pathColor = '#38bdf8';

    constructor(data?: Record<string, any>, uuid?: string) {
      super(data, uuid);
      for (const key in ParadisuCamera.properties) {
        ParadisuCamera.properties[key].reset(this);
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
      for (const key in ParadisuCamera.properties) {
        ParadisuCamera.properties[key].merge(this, data);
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

  ParadisuCamera.prototype.title = 'Camera';
  ParadisuCamera.prototype.type = CAMERA_TYPE;
  ParadisuCamera.prototype.icon = ICON_CAMERA;
  ParadisuCamera.prototype.visibility = true;
  ParadisuCamera.prototype.buttons = [
    Outliner.buttons.locked,
    Outliner.buttons.visibility,
  ].filter(Boolean);
  ParadisuCamera.prototype.menu = new Menu([
    {
      name: 'Look Through Camera',
      icon: 'visibility',
      click: (cam: CameraElement) => {
        toggleLookThrough(cam.uuid);
        deps.onChange();
      },
    },
    {
      name: 'Toggle In-Game Camera',
      icon: ICON_CAMERA,
      click: (cam: CameraElement) => deps.onToggleAttachInGame(cam),
    },
    new MenuSeparator('manage'),
    ...(Outliner.control_menu_group ?? []),
    'rename',
    'toggle_visibility',
    {
      name: 'Delete',
      icon: 'delete',
      click: (cam: CameraElement) => deleteParadisuElements([cam], deps.onChange),
    },
  ]);
  ParadisuCamera.animator = ParadisuCameraAnimator;

  const prop = (
    type: 'string' | 'number' | 'boolean' | 'vector',
    name: string,
    opts?: ConstructorParameters<typeof Property>[3],
  ) => {
    properties.push(new Property(ParadisuCamera, type, name, opts));
  };

  prop('string', 'name', { default: 'camera' });
  prop('vector', 'position');
  prop('vector', 'rotation');
  prop('boolean', 'visibility', { default: true });
  prop('boolean', 'locked', { default: false });
  prop('number', 'fov', {
    default: 70,
    inputs: {
      element_panel: { input: { label: 'FOV', type: 'number', min: 10, max: 150 }, onChange: deps.onChange },
    },
  });
  prop('string', 'lookAtBone', {
    default: '',
    inputs: {
      element_panel: { input: { label: 'Look-At Target', type: 'text' }, onChange: deps.onChange },
    },
  });
  prop('string', 'pathColor', {
    default: '#38bdf8',
    inputs: {
      element_panel: { input: { label: 'Path Color', type: 'color' }, onChange: deps.onChange },
    },
  });
  prop('boolean', 'showPath', {
    default: true,
    inputs: {
      element_panel: { input: { label: 'Show Path', type: 'checkbox' }, onChange: deps.onChange },
    },
  });
  prop('boolean', 'showFrustum', {
    default: true,
    inputs: {
      element_panel: { input: { label: 'Show Frustum', type: 'checkbox' }, onChange: deps.onChange },
    },
  });

  OutlinerElement.registerType(ParadisuCamera, CAMERA_TYPE);

  new NodePreviewController(ParadisuCamera, {
    setup(element: CameraElement) {
      const mesh = new THREE.Object3D();
      if (Project?.nodes_3d) Project.nodes_3d[element.uuid] = mesh;
      mesh.name = element.uuid;
      mesh.visible = element.visibility !== false;
      (mesh.rotation as unknown as { order: string }).order = 'YXZ';
      this.updateTransform?.(element);
      updateFrustum(element);
      this.dispatchEvent('setup', { element });
    },
    updateTransform(element: CameraElement) {
      if (element.rotation && element.rotation[2] !== 0) element.rotation[2] = 0;
      NodePreviewController.prototype.updateTransform?.call(this, element);
      if (element.mesh) {
        (element.mesh.rotation as unknown as { order: string }).order = 'YXZ';
        element.mesh.rotation.z = 0;
      }
      syncElementFixTransform(element.mesh);
      updateFrustum(element);
      this.dispatchEvent('update_transform', { element });
    },
    updateGeometry(element: CameraElement) {
      updateFrustum(element);
    },
    remove(element: CameraElement) {
      if (lookThroughUuid === element.uuid) toggleLookThrough(undefined);
      disposeFrustum(element.uuid);
      NodePreviewController.prototype.remove?.call(this, element);
    },
  });

  const TypedClass = ParadisuCamera as unknown as Omit<typeof OutlinerElement, 'all' | 'selected'> & {
    all: CameraElement[];
    selected: CameraElement[];
  };

  return {
    ElementClass: TypedClass,
    create(name = 'camera', parent?: BlockbenchGroup): CameraElement | undefined {
      if (!Project) return undefined;
      const elements: OutlinerElement[] = [];
      Undo.initEdit({ elements, outliner: true });
      const el = new ParadisuCamera({ name }) as unknown as CameraElement;
      el.addTo(parent).init();
      el.createUniqueName();
      el.select();
      elements.push(el);
      Undo.finishEdit('Add Paradisu Camera');
      return el;
    },
    activeLookThrough(): CameraElement | undefined {
      return lookThroughUuid ? (TypedClass.all ?? []).find(c => c.uuid === lookThroughUuid) : undefined;
    },
    toggleLookThrough,
    syncAll(animation: BlockbenchAnimation | null): void {
      const onlyCamerasSelected = Boolean(
        TypedClass.selected?.length &&
        (typeof Outliner === 'undefined' || Outliner.selected.every(e => e.type === CAMERA_TYPE)),
      );
      syncRotateGizmoZAxis(onlyCamerasSelected);

      if (!Project) {
        toggleLookThrough(undefined);
        [...frustums.keys()].forEach(disposeFrustum);
        pathOverlay.clear();
        return;
      }
      const active = new Set<string>();
      const paths: { color: string; sampled: ReturnType<typeof sampleCameraPath>; lookAtLine?: [Vec3, Vec3] }[] = [];

      for (const camEl of TypedClass.all ?? []) {
        active.add(camEl.uuid);
        if (camEl.rotation && camEl.rotation[2] !== 0) camEl.rotation[2] = 0;
        clampCameraRotationKeyframes(animation, camEl.uuid);
        updateFrustum(camEl);

        if (camEl.showPath !== false && animation?.animators) {
          const anim = animation.animators[camEl.uuid] as BoneAnimatorData | undefined;
          const rawKfs = anim?.position ?? anim?.keyframes?.filter(k => k.channel === 'position') ?? [];
          const points: CameraKeyframePoint[] = rawKfs.map(kf => {
            const dp = kf.data_points?.[0] ?? { x: 0, y: 0, z: 0 };
            return {
              time: kf.time,
              position: [Number(dp.x) || 0, Number(dp.y) || 0, Number(dp.z) || 0],
              interpolation: (kf.interpolation ?? 'linear') as CameraKeyframePoint['interpolation'],
              bezierLeftTime: kf.bezier_left_time,
              bezierLeftValue: kf.bezier_left_value,
              bezierRightTime: kf.bezier_right_time,
              bezierRightValue: kf.bezier_right_value,
            };
          });
          if (points.length >= 2) {
            let lookAtLine: [Vec3, Vec3] | undefined;
            const targetMesh = findTargetMesh(camEl.lookAtBone);
            if (targetMesh && camEl.mesh) {
              const a = new THREE.Vector3();
              const b = new THREE.Vector3();
              camEl.mesh.getWorldPosition(a);
              targetMesh.getWorldPosition(b);
              Project.model_3d.worldToLocal(a);
              Project.model_3d.worldToLocal(b);
              lookAtLine = [
                [a.x, a.y, a.z],
                [b.x, b.y, b.z],
              ];
            }
            paths.push({
              color: camEl.pathColor || '#38bdf8',
              sampled: sampleCameraPath(camEl.position ?? [0, 0, 0], points, 20, animation.loop === 'loop'),
              lookAtLine,
            });
          }
        }
      }

      for (const uuid of [...frustums.keys()]) {
        if (!active.has(uuid)) disposeFrustum(uuid);
      }
      pathOverlay.draw(paths);
      syncViewportCamera();
    },
    clear(): void {
      toggleLookThrough(undefined);
      [...frustums.keys()].forEach(disposeFrustum);
      pathOverlay.clear();
    },
    unregister(): void {
      syncRotateGizmoZAxis(false);
      toggleLookThrough(undefined);
      [...frustums.keys()].forEach(disposeFrustum);
      pathOverlay.clear();
      properties.forEach(p => p.delete());
      if (OutlinerElement.types) delete OutlinerElement.types[CAMERA_TYPE];
    },
  };
}
