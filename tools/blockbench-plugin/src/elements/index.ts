/**
 * Shared registry and helpers for all Paradisu custom Blockbench `OutlinerElement` types.
 */
import type { JavaParticleEffect } from '@paradisu/animation-format';
import type { FontRegistry } from '../font-loader.ts';
import { registerCameraElement, type CameraElement, type CameraRegistration } from './camera.ts';
import {
  registerParticleEmitterElement,
  type ParticleEmitterElement,
  type ParticleEmitterRegistration,
} from './particle-emitter.ts';
import { registerTextDisplayElement, type TextDisplayElement, type TextDisplayRegistration } from './text-display.ts';

export type { CameraElement, ParticleEmitterElement, TextDisplayElement };

export type SelectedParadisuNode =
  | { kind: 'text'; element: TextDisplayElement }
  | { kind: 'camera'; element: CameraElement }
  | { kind: 'emitter'; element: ParticleEmitterElement };

export interface ParadisuElements {
  textDisplay: TextDisplayRegistration;
  camera: CameraRegistration;
  particleEmitter: ParticleEmitterRegistration;
  selected: () => SelectedParadisuNode | undefined;
  clear: () => void;
  unregister: () => void;
}

/** Returns the currently selected parent Group in the Outliner, if any. */
export function selectedParentGroup(): BlockbenchGroup | undefined {
  if (typeof Group === 'undefined') return undefined;
  if (Group.first_selected) return Group.first_selected;
  return Array.isArray(Group.selected) ? Group.selected[0] : (Group.selected ?? undefined);
}

/** Stores an element's rest-pose `fix_position` and `fix_rotation` on `mesh` so `Animator.showDefaultPose()` resets it before each animation frame. */
export function syncElementFixTransform(mesh: THREE.Object3D | undefined): void {
  if (!mesh) return;
  const m = mesh as THREE.Object3D & {
    fix_position?: THREE.Vector3;
    fix_rotation?: { x: number; y: number; z: number; copy?: (r: unknown) => void };
  };
  if (!m.fix_position) m.fix_position = new THREE.Vector3();
  m.fix_position.copy(mesh.position);
  if (!m.fix_rotation && typeof (mesh.rotation as { clone?: () => unknown }).clone === 'function') {
    m.fix_rotation = (mesh.rotation as unknown as { clone(): { x: number; y: number; z: number; copy(r: unknown): void } }).clone();
  } else if (m.fix_rotation?.copy) {
    m.fix_rotation.copy(mesh.rotation);
  }
}

/** Deletes one or more Paradisu custom elements cleanly with Undo support (works in Edit and Animate modes). */
export function deleteParadisuElements(list: OutlinerElement[], onChange: () => void): boolean {
  const targets = list.filter(el => el && !el.locked);
  if (targets.length === 0) return false;
  Undo.initEdit({ elements: targets, outliner: true });
  for (const el of targets) {
    el.remove();
  }
  Undo.finishEdit('Delete Paradisu element');
  if (typeof updateSelection === 'function') updateSelection();
  onChange();
  return true;
}

/** Returns the world-space center of a custom `OutlinerElement` (used by Blockbench's motion trail). */
export function getElementWorldCenter(element: OutlinerElement): THREE.Vector3 {
  const pos = new THREE.Vector3();
  if (element.mesh) {
    element.mesh.getWorldPosition(pos);
    return pos;
  }
  const p = element.position ?? [0, 0, 0];
  return pos.set(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0);
}

/** Applies an animated position offset directly to an element's `mesh`. */
export function applyElementPosition(mesh: THREE.Object3D | undefined, arr: number[] | undefined, multiplier = 1): void {
  if (!mesh || !arr) return;
  mesh.position.x += arr[0] * multiplier;
  mesh.position.y += arr[1] * multiplier;
  mesh.position.z += arr[2] * multiplier;
}

/** Applies an animated Euler rotation (degrees) directly to an element's `mesh`. */
export function applyElementRotation(mesh: THREE.Object3D | undefined, arr: number[] | undefined, multiplier = 1): void {
  if (!mesh || !arr) return;
  const degToRad = Math.PI / 180;
  mesh.rotation.x += arr[0] * degToRad * multiplier;
  mesh.rotation.y += arr[1] * degToRad * multiplier;
  mesh.rotation.z += arr[2] * degToRad * multiplier;
}

/** Applies an animated scale multiplier directly to an element's `mesh`. */
export function applyElementScale(mesh: THREE.Object3D | undefined, arr: number[] | undefined, multiplier = 1): void {
  if (!mesh || !arr) return;
  const s = mesh.scale as unknown as { x: number; y: number; z: number };
  if (typeof s.x !== 'number') return;
  s.x *= (1 + (arr[0] - 1) * multiplier) || 0.00001;
  s.y *= (1 + (arr[1] - 1) * multiplier) || 0.00001;
  s.z *= (1 + (arr[2] - 1) * multiplier) || 0.00001;
}

/** Resolves a `Group`, custom `OutlinerElement`, or `Locator` world transform into `Project.model_3d` local space. */
export function resolveMeshLocalTransform(mesh: THREE.Object3D | undefined): {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
} {
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  if (!mesh || !Project) return { position, quaternion };
  mesh.getWorldPosition(position);
  Project.model_3d.worldToLocal(position);
  mesh.getWorldQuaternion(quaternion);
  const rootQuat = new THREE.Quaternion();
  Project.model_3d.getWorldQuaternion(rootQuat);
  quaternion.premultiply(rootQuat.invert());
  return { position, quaternion };
}

/** Registers all Paradisu custom `OutlinerElement` types and their animators. */
export function registerParadisuElements(deps: {
  fonts: FontRegistry;
  getPresets: () => Record<string, JavaParticleEffect>;
  onChange: () => void;
  onEditPreset: (presetName: string) => void;
  onToggleAttachInGame: (camera: CameraElement) => void;
  isAttachedInGame: (camera: CameraElement) => boolean;
}): ParadisuElements {
  const textDisplay = registerTextDisplayElement({ fonts: deps.fonts, onChange: deps.onChange });
  const camera = registerCameraElement({
    onChange: deps.onChange,
    onToggleAttachInGame: deps.onToggleAttachInGame,
    isAttachedInGame: deps.isAttachedInGame,
  });
  const particleEmitter = registerParticleEmitterElement({
    getPresets: deps.getPresets,
    onChange: deps.onChange,
    onEditPreset: deps.onEditPreset,
  });

  return {
    textDisplay,
    camera,
    particleEmitter,
    selected(): SelectedParadisuNode | undefined {
      const td = textDisplay.ElementClass.selected?.[0];
      if (td) return { kind: 'text', element: td };
      const cam = camera.ElementClass.selected?.[0];
      if (cam) return { kind: 'camera', element: cam };
      const em = particleEmitter.ElementClass.selected?.[0];
      if (em) return { kind: 'emitter', element: em };
      return undefined;
    },
    clear(): void {
      textDisplay.clear();
      camera.clear();
      particleEmitter.clear();
    },
    unregister(): void {
      textDisplay.unregister();
      camera.unregister();
      particleEmitter.unregister();
    },
  };
}
