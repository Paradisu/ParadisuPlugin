/**
 * Builds 3D emitter shape wireframes (Point, Sphere, Box, Disc, Ring, Line + direction arrow)
 * at exact block scale for both the Snowstorm Particle Studio (unitScale = 1) and the Blockbench viewport (unitScale = 16).
 */
import type { JavaParticleEffect } from '@paradisu/animation-format';

function pushSeg(out: number[], x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): void {
  out.push(x1, y1, z1, x2, y2, z2);
}

function pushCircle(
  out: number[],
  cx: number,
  cy: number,
  cz: number,
  r: number,
  plane: 'xz' | 'xy' | 'yz',
  segments = 32,
): void {
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 1) / segments) * Math.PI * 2;
    const c0 = Math.cos(a0) * r;
    const s0 = Math.sin(a0) * r;
    const c1 = Math.cos(a1) * r;
    const s1 = Math.sin(a1) * r;
    if (plane === 'xy') pushSeg(out, cx + c0, cy + s0, cz, cx + c1, cy + s1, cz);
    else if (plane === 'yz') pushSeg(out, cx, cy + c0, cz + s0, cx, cy + c1, cz + s1);
    else pushSeg(out, cx + c0, cy, cz + s0, cx + c1, cy, cz + s1);
  }
}

/**
 * Generates flat `[x1, y1, z1, x2, y2, z2, ...]` line segment coordinates for an emitter shape.
 * @param effect particle effect
 * @param unitScale 1 for Particle Studio, 16 for Blockbench model units
 * @param invertXZ true for Blockbench viewport (where +X/+Z are negated relative to Minecraft)
 */
export function buildEmitterShapeSegments(
  effect: JavaParticleEffect,
  unitScale = 1,
  invertXZ = false,
): number[] {
  const shape = effect.emitter.shape;
  const sx = invertXZ ? -unitScale : unitScale;
  const sy = unitScale;
  const sz = invertXZ ? -unitScale : unitScale;
  const off = shape.offset ?? [0, 0, 0];
  const cx = off[0] * sx;
  const cy = off[1] * sy;
  const cz = off[2] * sz;
  const out: number[] = [];

  if (shape.type === 'point') {
    const arm = 0.25 * unitScale;
    pushSeg(out, cx - arm, cy, cz, cx + arm, cy, cz);
    pushSeg(out, cx, cy - arm, cz, cx, cy + arm, cz);
    pushSeg(out, cx, cy, cz - arm, cx, cy, cz + arm);
  } else if (shape.type === 'sphere') {
    const r = Math.max(0.02, shape.radius ?? 0.5) * unitScale;
    pushCircle(out, cx, cy, cz, r, 'xz', 32);
    pushCircle(out, cx, cy, cz, r, 'xy', 32);
    pushCircle(out, cx, cy, cz, r, 'yz', 32);
    if (!shape.surfaceOnly) {
      pushCircle(out, cx, cy, cz, r * 0.5, 'xz', 16);
    }
  } else if (shape.type === 'box') {
    const he = shape.halfExtents ?? [0.5, 0.5, 0.5];
    const hx = Math.abs(he[0]) * unitScale;
    const hy = Math.abs(he[1]) * unitScale;
    const hz = Math.abs(he[2]) * unitScale;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    // Bottom face
    pushSeg(out, x0, y0, z0, x1, y0, z0);
    pushSeg(out, x1, y0, z0, x1, y0, z1);
    pushSeg(out, x1, y0, z1, x0, y0, z1);
    pushSeg(out, x0, y0, z1, x0, y0, z0);
    // Top face
    pushSeg(out, x0, y1, z0, x1, y1, z0);
    pushSeg(out, x1, y1, z0, x1, y1, z1);
    pushSeg(out, x1, y1, z1, x0, y1, z1);
    pushSeg(out, x0, y1, z1, x0, y1, z0);
    // Vertical edges
    pushSeg(out, x0, y0, z0, x0, y1, z0);
    pushSeg(out, x1, y0, z0, x1, y1, z0);
    pushSeg(out, x1, y0, z1, x1, y1, z1);
    pushSeg(out, x0, y0, z1, x0, y1, z1);
  } else if (shape.type === 'disc' || shape.type === 'ring') {
    const r = Math.max(0.02, shape.radius ?? 0.5) * unitScale;
    const plane = shape.plane ?? 'xz';
    pushCircle(out, cx, cy, cz, r, plane, 36);
    if (shape.type === 'ring') {
      pushCircle(out, cx, cy, cz, r * 0.92, plane, 36);
    } else if (!shape.surfaceOnly) {
      // Cross spokes to indicate filled disc
      if (plane === 'xy') {
        pushSeg(out, cx - r, cy, cz, cx + r, cy, cz);
        pushSeg(out, cx, cy - r, cz, cx, cy + r, cz);
      } else if (plane === 'yz') {
        pushSeg(out, cx, cy - r, cz, cx, cy + r, cz);
        pushSeg(out, cx, cy, cz - r, cx, cy, cz + r);
      } else {
        pushSeg(out, cx - r, cy, cz, cx + r, cy, cz);
        pushSeg(out, cx, cy, cz - r, cx, cy, cz + r);
      }
    }
  } else if (shape.type === 'line') {
    const end = shape.endOffset ?? [0, 1, 0];
    const ex = cx + end[0] * sx;
    const ey = cy + end[1] * sy;
    const ez = cz + end[2] * sz;
    pushSeg(out, cx, cy, cz, ex, ey, ez);
    const tick = 0.1 * unitScale;
    pushSeg(out, cx - tick, cy, cz, cx + tick, cy, cz);
    pushSeg(out, ex - tick, ey, ez, ex + tick, ey, ez);
  }

  // Direction indicator arrow for custom vector
  if (effect.motion.direction === 'custom') {
    const v = effect.motion.vector ?? [0, 1, 0];
    const len = Math.hypot(v[0], v[1], v[2]);
    if (len > 1e-4) {
      const arrowLen = 0.45 * unitScale;
      const dx = (v[0] / len) * (invertXZ ? -arrowLen : arrowLen);
      const dy = (v[1] / len) * arrowLen;
      const dz = (v[2] / len) * (invertXZ ? -arrowLen : arrowLen);
      pushSeg(out, cx, cy, cz, cx + dx, cy + dy, cz + dz);
    }
  }

  return out;
}

/** Builds a Three.js `LineSegments` wireframe for an emitter shape. */
export function buildEmitterShapeWireframe(
  effect: JavaParticleEffect,
  unitScale = 1,
  color = '#38bdf8',
  opacity = 0.85,
  invertXZ = false,
): THREE.LineSegments {
  const pts = buildEmitterShapeSegments(effect, unitScale, invertXZ);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const mat = new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
  return new THREE.LineSegments(geo, mat);
}
