/**
 * Pure 3D camera spline path sampler (Linear, Catmull-Rom, Bezier, Step) and Three.js viewport overlay.
 */
import type { Vec3 } from '@paradisu/animation-format';

export interface CameraKeyframePoint {
  time: number;
  position: Vec3;
  interpolation: 'linear' | 'catmullrom' | 'bezier' | 'step';
}

export interface SampledPath {
  /** Sampled 3D points along the spline (in Blockbench units). */
  points: Vec3[];
  /** Keyframe knot positions. */
  knots: { time: number; position: Vec3 }[];
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/** Samples a camera's position keyframes into a smooth 3D spline at `samplesPerSecond` (default 20). */
export function sampleCameraPath(
  origin: Vec3,
  keyframes: CameraKeyframePoint[],
  samplesPerSecond = 20,
): SampledPath {
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const knots = sorted.map(k => ({
    time: k.time,
    position: [origin[0] + k.position[0], origin[1] + k.position[1], origin[2] + k.position[2]] as Vec3,
  }));
  if (knots.length < 2) {
    return { points: knots.map(k => k.position), knots };
  }

  const points: Vec3[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const p0 = knots[Math.max(0, i - 1)].position;
    const p1 = knots[i].position;
    const p2 = knots[i + 1].position;
    const p3 = knots[Math.min(knots.length - 1, i + 2)].position;
    const dt = Math.max(0, b.time - a.time);
    const steps = Math.max(1, Math.round(dt * samplesPerSecond));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      if (a.interpolation === 'step') {
        points.push(p1);
      } else if (a.interpolation === 'catmullrom' || a.interpolation === 'bezier') {
        points.push([
          catmullRom(p0[0], p1[0], p2[0], p3[0], t),
          catmullRom(p0[1], p1[1], p2[1], p3[1], t),
          catmullRom(p0[2], p1[2], p2[2], p3[2], t),
        ]);
      } else {
        points.push([
          p1[0] + (p2[0] - p1[0]) * t,
          p1[1] + (p2[1] - p1[1]) * t,
          p1[2] + (p2[2] - p1[2]) * t,
        ]);
      }
    }
  }
  points.push(knots[knots.length - 1].position);
  return { points, knots };
}

/** Draws 3D camera spline paths, keyframe knot spheres, and velocity tick dots in Blockbench's viewport. */
export class CameraPathOverlay {
  private root: THREE.Group | undefined;
  private readonly disposables: { dispose(): void }[] = [];

  draw(
    paths: {
      color: string;
      sampled: SampledPath;
      lookAtLine?: [Vec3, Vec3];
    }[],
  ): void {
    this.clear();
    if (!Project || paths.length === 0) return;
    this.root = new THREE.Group();
    this.root.name = 'paradisu_camera_paths';
    Project.model_3d.add(this.root);

    for (const entry of paths) {
      const { points, knots } = entry.sampled;
      if (points.length >= 2) {
        const lineGeo = new THREE.BufferGeometry().setFromPoints(
          points.map(p => new THREE.Vector3(p[0], p[1], p[2])),
        );
        const lineMat = new THREE.LineBasicMaterial({ color: entry.color });
        this.disposables.push(lineGeo, lineMat);
        this.root.add(new THREE.Line(lineGeo, lineMat));

        // Velocity tick dots every 2 samples
        const tickPts: number[] = [];
        for (let i = 0; i < points.length; i += 2) {
          tickPts.push(points[i][0], points[i][1], points[i][2]);
        }
        const ptsGeo = new THREE.BufferGeometry();
        ptsGeo.setAttribute('position', new THREE.Float32BufferAttribute(tickPts, 3));
        const ptsMat = new THREE.PointsMaterial({ color: entry.color, size: 3 });
        this.disposables.push(ptsGeo, ptsMat);
        this.root.add(new THREE.Points(ptsGeo, ptsMat));
      }

      // Keyframe knot spheres
      const knotGeo = new THREE.SphereGeometry(0.9, 8, 8);
      const knotMat = new THREE.MeshBasicMaterial({ color: entry.color });
      this.disposables.push(knotGeo, knotMat);
      for (const knot of knots) {
        const sphere = new THREE.Mesh(knotGeo, knotMat);
        sphere.position.set(knot.position[0], knot.position[1], knot.position[2]);
        this.root.add(sphere);
      }

      if (entry.lookAtLine) {
        const [a, b] = entry.lookAtLine;
        const sightGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(a[0], a[1], a[2]),
          new THREE.Vector3(b[0], b[1], b[2]),
        ]);
        const sightMat = new THREE.LineBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.65 });
        this.disposables.push(sightGeo, sightMat);
        this.root.add(new THREE.Line(sightGeo, sightMat));
      }
    }
  }

  clear(): void {
    this.root?.parent?.remove(this.root);
    this.root = undefined;
    this.disposables.splice(0).forEach(d => d.dispose());
  }
}
