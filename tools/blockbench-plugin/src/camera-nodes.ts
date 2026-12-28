/**
 * Manages Camera Group nodes in Blockbench:
 * - FOV frustum wireframe attached to `group.mesh`
 * - Look-At target bone tracking
 * - "Look Through Camera" viewport preview toggle
 * - Extraction of `BoneAnimator` position keyframes into `CameraPathOverlay`
 */
import type { CameraConfig, Vec3 } from '@paradisu/animation-format';
import { CameraPathOverlay, sampleCameraPath, type CameraKeyframePoint } from './camera-path.ts';

export function defaultCameraConfig(): CameraConfig {
  return {
    fov: 70,
    lookAtBone: '',
    showPath: true,
    showFrustum: true,
    pathColor: '#38bdf8',
  };
}

export function readCameraConfig(group: BlockbenchGroup | null | undefined): CameraConfig | undefined {
  const raw = group?.paradisu_camera;
  if (!raw) return undefined;
  try {
    return typeof raw === 'string' ? (JSON.parse(raw) as CameraConfig) : (raw as CameraConfig);
  } catch {
    return undefined;
  }
}

export function writeCameraConfig(group: BlockbenchGroup, config: CameraConfig): void {
  group.paradisu_camera = JSON.stringify(config);
  if (Project) Project.saved = false;
}

/** Builds a 3D camera frustum wireframe facing +Z (in Blockbench units). */
function buildFrustumGeometry(fovDeg: number, depth = 14): THREE.BufferGeometry {
  const halfH = Math.tan(((fovDeg * Math.PI) / 180) / 2) * depth;
  const halfW = halfH * (16 / 9);
  const pts = [
    // Pyramid edges from origin to far plane corners
    0, 0, 0, -halfW, halfH, depth,
    0, 0, 0, halfW, halfH, depth,
    0, 0, 0, halfW, -halfH, depth,
    0, 0, 0, -halfW, -halfH, depth,
    // Far plane rectangle
    -halfW, halfH, depth, halfW, halfH, depth,
    halfW, halfH, depth, halfW, -halfH, depth,
    halfW, -halfH, depth, -halfW, -halfH, depth,
    -halfW, -halfH, depth, -halfW, halfH, depth,
    // Up-indicator triangle on top of frustum
    -halfW * 0.35, halfH, depth, 0, halfH * 1.25, depth,
    halfW * 0.35, halfH, depth, 0, halfH * 1.25, depth,
  ];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return geo;
}

export class CameraNodeRenderer {
  private readonly frustums = new Map<string, { lines: THREE.LineSegments; key: string }>();
  private readonly pathOverlay = new CameraPathOverlay();
  private lookThroughUuid: string | undefined;
  private savedFov: number | undefined;

  get activeLookThrough(): string | undefined {
    return this.lookThroughUuid;
  }

  /** Toggles "Look Through Camera" viewport mode for a camera group. */
  toggleLookThrough(uuid: string | undefined): void {
    if (this.lookThroughUuid === uuid || !uuid) {
      this.lookThroughUuid = undefined;
      if (this.savedFov !== undefined && Preview.selected?.camera) {
        Preview.selected.camera.fov = this.savedFov;
        Preview.selected.camera.updateProjectionMatrix();
        this.savedFov = undefined;
      }
      return;
    }
    if (this.savedFov === undefined && Preview.selected?.camera) {
      this.savedFov = Preview.selected.camera.fov;
    }
    this.lookThroughUuid = uuid;
    this.syncViewportCamera();
  }

  /** Syncs frustums, 3D spline paths, and look-through viewport camera. */
  sync(animation: BlockbenchAnimation | null): void {
    if (!Project) return this.clear();
    const active = new Set<string>();
    const paths: { color: string; sampled: ReturnType<typeof sampleCameraPath>; lookAtLine?: [Vec3, Vec3] }[] = [];

    for (const group of Group.all) {
      const cfg = readCameraConfig(group);
      if (!cfg) continue;
      active.add(group.uuid);

      // 1. Frustum wireframe
      if (cfg.showFrustum !== false) {
        const key = `${cfg.fov ?? 70}|${cfg.pathColor ?? '#38bdf8'}`;
        const existing = this.frustums.get(group.uuid);
        if (!existing || existing.key !== key || existing.lines.parent !== group.mesh) {
          if (existing) this.disposeFrustum(group.uuid);
          const geo = buildFrustumGeometry(cfg.fov ?? 70);
          const mat = new THREE.LineBasicMaterial({ color: cfg.pathColor ?? '#38bdf8' });
          const lines = new THREE.LineSegments(geo, mat);
          lines.name = `paradisu_camera_${group.uuid}`;
          group.mesh.add(lines);
          this.frustums.set(group.uuid, { lines, key });
        }
      } else if (this.frustums.has(group.uuid)) {
        this.disposeFrustum(group.uuid);
      }

      // 2. 3D spline path when an animation is selected
      if (cfg.showPath !== false && animation?.animators) {
        const anim = animation.animators[group.uuid] as BoneAnimatorData | undefined;
        const rawKfs = anim?.position ?? anim?.keyframes?.filter(k => k.channel === 'position') ?? [];
        const points: CameraKeyframePoint[] = rawKfs.map(kf => {
          const dp = kf.data_points?.[0] ?? { x: 0, y: 0, z: 0 };
          return {
            time: kf.time,
            position: [Number(dp.x) || 0, Number(dp.y) || 0, Number(dp.z) || 0],
            interpolation: kf.interpolation ?? 'linear',
          };
        });
        if (points.length >= 2) {
          let lookAtLine: [Vec3, Vec3] | undefined;
          if (cfg.lookAtBone) {
            const target = Group.all.find(g => g.name.toLowerCase() === cfg.lookAtBone!.toLowerCase());
            if (target) {
              const a = new THREE.Vector3();
              const b = new THREE.Vector3();
              group.mesh.getWorldPosition(a);
              target.mesh.getWorldPosition(b);
              Project.model_3d.worldToLocal(a);
              Project.model_3d.worldToLocal(b);
              lookAtLine = [
                [a.x, a.y, a.z],
                [b.x, b.y, b.z],
              ];
            }
          }
          paths.push({
            color: cfg.pathColor ?? '#38bdf8',
            sampled: sampleCameraPath(group.origin ?? [0, 0, 0], points),
            lookAtLine,
          });
        }
      }
    }

    for (const uuid of [...this.frustums.keys()]) {
      if (!active.has(uuid)) this.disposeFrustum(uuid);
    }
    this.pathOverlay.draw(paths);
    this.syncViewportCamera();
  }

  /** Aligns Blockbench's viewport camera to the active Look-Through camera node. */
  syncViewportCamera(): void {
    if (!this.lookThroughUuid || !Preview.selected?.camera) return;
    const group = Group.all.find(g => g.uuid === this.lookThroughUuid);
    const cfg = readCameraConfig(group);
    if (!group || !cfg) {
      this.toggleLookThrough(undefined);
      return;
    }
    const cam = Preview.selected.camera;
    const pos = new THREE.Vector3();
    group.mesh.getWorldPosition(pos);
    cam.position.copy(pos);
    cam.fov = cfg.fov ?? 70;
    cam.updateProjectionMatrix();

    const target = new THREE.Vector3();
    const lookGroup = cfg.lookAtBone
      ? Group.all.find(g => g.name.toLowerCase() === cfg.lookAtBone!.toLowerCase())
      : undefined;
    if (lookGroup) {
      lookGroup.mesh.getWorldPosition(target);
    } else {
      const q = new THREE.Quaternion();
      group.mesh.getWorldQuaternion(q);
      target.copy(pos).add(new THREE.Vector3(0, 0, 16).applyQuaternion(q));
    }
    if (Preview.selected.controls) {
      Preview.selected.controls.target.copy(target);
      Preview.selected.controls.update();
    } else {
      cam.lookAt(target);
    }
  }

  clear(): void {
    this.toggleLookThrough(undefined);
    [...this.frustums.keys()].forEach(uuid => this.disposeFrustum(uuid));
    this.pathOverlay.clear();
  }

  private disposeFrustum(uuid: string): void {
    const entry = this.frustums.get(uuid);
    if (!entry) return;
    this.frustums.delete(uuid);
    entry.lines.parent?.remove(entry.lines);
    entry.lines.geometry.dispose();
    entry.lines.material.dispose();
  }
}

function selectedGroup(): BlockbenchGroup | undefined {
  if (Group.first_selected) return Group.first_selected;
  return Array.isArray(Group.selected) ? Group.selected[0] : (Group.selected ?? undefined);
}

/** Creates a new Camera Group node in the active Blockbench project. */
export function createCameraNode(name = 'camera'): BlockbenchGroup | undefined {
  if (!Project) return undefined;
  Undo.initEdit({ outliner: true });
  const group = new Group({ name });
  group.createUniqueName();
  group.paradisu_camera = JSON.stringify(defaultCameraConfig());
  group.addTo(selectedGroup()).init();
  group.select();
  Undo.finishEdit('Add Paradisu Camera');
  return group;
}
