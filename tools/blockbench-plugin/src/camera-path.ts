/**
 * Pure 3D camera spline path sampler (Linear, Smooth/Catmull-Rom with loop wrapping,
 * Cubic Bezier with Blockbench per-axis handles, and Step) and Three.js viewport overlay.
 */
import type { Vec3 } from '@paradisu/animation-format';

export interface CameraKeyframePoint {
  time: number;
  position: Vec3;
  interpolation: 'linear' | 'catmullrom' | 'smooth' | 'bezier' | 'step';
  bezierLeftTime?: Vec3;
  bezierLeftValue?: Vec3;
  bezierRightTime?: Vec3;
  bezierRightValue?: Vec3;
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

/** Evaluates a 1D cubic Bezier curve at parameter `u` in [0, 1]. */
function cubicBezier(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const inv = 1 - u;
  return inv * inv * inv * p0 + 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u * p3;
}

/**
 * Evaluates a Blockbench 1D cubic Bezier segment between `(t0, v0)` and `(t1, v1)` at time `targetTime`,
 * given relative handle offsets `(rt, rv)` from `a` and `(lt, lv)` from `b`.
 */
function evalBezierAtTime(
  t0: number,
  v0: number,
  t1: number,
  v1: number,
  rt: number,
  rv: number,
  lt: number,
  lv: number,
  targetTime: number,
): number {
  const dt = t1 - t0;
  if (dt <= 1e-6) return v0;
  const ct0 = t0 + Math.max(0, Math.min(dt, rt));
  const ct1 = t1 + Math.min(0, Math.max(-dt, lt));
  const cv0 = v0 + rv;
  const cv1 = v1 + lv;

  // Binary search parameter u in [0, 1] such that cubicBezier(t0, ct0, ct1, t1, u) ~= targetTime
  let lo = 0;
  let hi = 1;
  for (let iter = 0; iter < 12; iter++) {
    const mid = (lo + hi) * 0.5;
    if (cubicBezier(t0, ct0, ct1, t1, mid) < targetTime) lo = mid;
    else hi = mid;
  }
  return cubicBezier(v0, cv0, cv1, v1, (lo + hi) * 0.5);
}

/**
 * Samples a camera's position keyframes into a smooth 3D spline at `samplesPerSecond` (default 20).
 * When `loop` is true, Catmull-Rom / Smooth tangents wrap seamlessly across the start/end seam.
 */
export function sampleCameraPath(
  origin: Vec3,
  keyframes: CameraKeyframePoint[],
  samplesPerSecond = 20,
  loop = false,
): SampledPath {
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const knots = sorted.map(k => ({
    time: k.time,
    position: [origin[0] + k.position[0], origin[1] + k.position[1], origin[2] + k.position[2]] as Vec3,
  }));
  const n = knots.length;
  if (n < 2) {
    return { points: knots.map(k => k.position), knots };
  }

  // Detect closed loop when first and last knots coincide (e.g. 0s and 10s at same position)
  const firstPos = knots[0].position;
  const lastPos = knots[n - 1].position;
  const closedSeam =
    loop &&
    n >= 3 &&
    Math.hypot(firstPos[0] - lastPos[0], firstPos[1] - lastPos[1], firstPos[2] - lastPos[2]) < 1e-3;

  const points: Vec3[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    // For closed loops, wrap p0 at i=0 to knots[n-2] and p3 at i=n-2 to knots[1]
    const p0 =
      i === 0
        ? closedSeam
          ? knots[n - 2].position
          : loop
            ? knots[n - 1].position
            : knots[0].position
        : knots[i - 1].position;
    const p1 = knots[i].position;
    const p2 = knots[i + 1].position;
    const p3 =
      i === n - 2
        ? closedSeam
          ? knots[1].position
          : loop
            ? knots[0].position
            : knots[n - 1].position
        : knots[i + 2].position;

    const dt = Math.max(0, b.time - a.time);
    const steps = Math.max(1, Math.round(dt * samplesPerSecond));
    const hasBezier =
      a.interpolation === 'bezier' &&
      (a.bezierRightTime || a.bezierRightValue || b.bezierLeftTime || b.bezierLeftValue);

    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      if (a.interpolation === 'step') {
        points.push(p1);
      } else if (hasBezier) {
        const targetTime = a.time + dt * t;
        const rt = a.bezierRightTime ?? [dt / 3, dt / 3, dt / 3];
        const rv = a.bezierRightValue ?? [0, 0, 0];
        const lt = b.bezierLeftTime ?? [-dt / 3, -dt / 3, -dt / 3];
        const lv = b.bezierLeftValue ?? [0, 0, 0];
        points.push([
          evalBezierAtTime(a.time, p1[0], b.time, p2[0], rt[0], rv[0], lt[0], lv[0], targetTime),
          evalBezierAtTime(a.time, p1[1], b.time, p2[1], rt[1], rv[1], lt[1], lv[1], targetTime),
          evalBezierAtTime(a.time, p1[2], b.time, p2[2], rt[2], rv[2], lt[2], lv[2], targetTime),
        ]);
      } else if (a.interpolation === 'catmullrom' || a.interpolation === 'smooth' || a.interpolation === 'bezier') {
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
  points.push(knots[n - 1].position);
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
