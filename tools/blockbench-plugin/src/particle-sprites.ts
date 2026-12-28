/**
 * Procedural pixel-art sprite atlas and perspective-scaled Three.js ShaderMaterial renderer
 * for Java Edition particles. Shared between the Snowstorm Particle Studio and the main 3D viewport.
 */
import type { SpriteKind } from './particle-catalog.ts';
import type { SimulatedParticle } from './particle-sim.ts';

const CELL = 16;
const COLS = 8;
const ROWS = 4;

const SPRITE_LIST: SpriteKind[] = [
  'dot', 'flame', 'smoke', 'spark', 'heart', 'note', 'bubble', 'drip',
  'star', 'leaf', 'ring', 'sweep', 'explosion', 'block_crumb', 'skull', 'glint',
  'flash', 'bolt', 'cross', 'snowflake', 'sonic_ring', 'enchant_glyph', 'firefly',
];

const SPRITE_INDEX = new Map<SpriteKind, number>(SPRITE_LIST.map((k, i) => [k, i]));

let cachedAtlasCanvas: HTMLCanvasElement | undefined;
let cachedAtlasDataUrls: Map<SpriteKind, string> | undefined;

function px(ctx: CanvasRenderingContext2D, ox: number, oy: number, x: number, y: number, w = 1, h = 1, alpha = 1): void {
  ctx.fillStyle = `rgba(255,255,255,${alpha})`;
  ctx.fillRect(ox + x, oy + y, w, h);
}

function drawSprite(ctx: CanvasRenderingContext2D, kind: SpriteKind, ox: number, oy: number): void {
  switch (kind) {
    case 'dot':
      px(ctx, ox, oy, 5, 5, 6, 6, 1);
      px(ctx, ox, oy, 4, 6, 8, 4, 0.85);
      px(ctx, ox, oy, 6, 4, 4, 8, 0.85);
      break;
    case 'flame':
      px(ctx, ox, oy, 7, 2, 2, 3, 0.9);
      px(ctx, ox, oy, 6, 5, 4, 3, 1);
      px(ctx, ox, oy, 5, 8, 6, 4, 1);
      px(ctx, ox, oy, 6, 12, 4, 2, 0.9);
      px(ctx, ox, oy, 7, 8, 2, 3, 1);
      break;
    case 'smoke':
      px(ctx, ox, oy, 4, 4, 8, 8, 0.85);
      px(ctx, ox, oy, 3, 6, 10, 4, 0.7);
      px(ctx, ox, oy, 6, 3, 4, 10, 0.7);
      px(ctx, ox, oy, 5, 5, 6, 6, 1);
      break;
    case 'spark':
      px(ctx, ox, oy, 7, 2, 2, 12, 0.9);
      px(ctx, ox, oy, 2, 7, 12, 2, 0.9);
      px(ctx, ox, oy, 5, 5, 6, 6, 1);
      break;
    case 'heart':
      px(ctx, ox, oy, 3, 4, 4, 3, 1);
      px(ctx, ox, oy, 9, 4, 4, 3, 1);
      px(ctx, ox, oy, 2, 5, 12, 4, 1);
      px(ctx, ox, oy, 4, 9, 8, 2, 1);
      px(ctx, ox, oy, 6, 11, 4, 2, 1);
      px(ctx, ox, oy, 7, 13, 2, 1, 1);
      break;
    case 'note':
      px(ctx, ox, oy, 9, 2, 2, 9, 1);
      px(ctx, ox, oy, 11, 2, 3, 3, 1);
      px(ctx, ox, oy, 5, 9, 6, 4, 1);
      px(ctx, ox, oy, 6, 8, 4, 6, 1);
      break;
    case 'bubble':
      px(ctx, ox, oy, 4, 3, 8, 1, 0.9);
      px(ctx, ox, oy, 4, 12, 8, 1, 0.9);
      px(ctx, ox, oy, 3, 4, 1, 8, 0.9);
      px(ctx, ox, oy, 12, 4, 1, 8, 0.9);
      px(ctx, ox, oy, 5, 5, 2, 2, 0.95);
      px(ctx, ox, oy, 4, 4, 8, 8, 0.25);
      break;
    case 'drip':
      px(ctx, ox, oy, 7, 2, 2, 3, 0.9);
      px(ctx, ox, oy, 6, 5, 4, 3, 1);
      px(ctx, ox, oy, 5, 8, 6, 4, 1);
      px(ctx, ox, oy, 6, 12, 4, 2, 0.95);
      break;
    case 'star':
      px(ctx, ox, oy, 7, 1, 2, 14, 1);
      px(ctx, ox, oy, 1, 7, 14, 2, 1);
      px(ctx, ox, oy, 4, 4, 8, 8, 0.8);
      break;
    case 'leaf':
      px(ctx, ox, oy, 4, 4, 8, 4, 1);
      px(ctx, ox, oy, 3, 6, 10, 4, 0.95);
      px(ctx, ox, oy, 5, 10, 6, 2, 0.9);
      break;
    case 'ring':
      px(ctx, ox, oy, 5, 2, 6, 2, 0.95);
      px(ctx, ox, oy, 5, 12, 6, 2, 0.95);
      px(ctx, ox, oy, 2, 5, 2, 6, 0.95);
      px(ctx, ox, oy, 12, 5, 2, 6, 0.95);
      px(ctx, ox, oy, 3, 3, 2, 2, 0.8);
      px(ctx, ox, oy, 11, 3, 2, 2, 0.8);
      px(ctx, ox, oy, 3, 11, 2, 2, 0.8);
      px(ctx, ox, oy, 11, 11, 2, 2, 0.8);
      break;
    case 'sweep':
      px(ctx, ox, oy, 2, 9, 12, 2, 0.95);
      px(ctx, ox, oy, 4, 7, 10, 2, 0.8);
      px(ctx, ox, oy, 7, 5, 6, 2, 0.55);
      break;
    case 'explosion':
      px(ctx, ox, oy, 3, 3, 10, 10, 0.85);
      px(ctx, ox, oy, 1, 5, 14, 6, 0.75);
      px(ctx, ox, oy, 5, 1, 6, 14, 0.75);
      px(ctx, ox, oy, 5, 5, 6, 6, 1);
      break;
    case 'block_crumb':
      px(ctx, ox, oy, 4, 4, 8, 8, 1);
      px(ctx, ox, oy, 4, 4, 4, 4, 0.75);
      px(ctx, ox, oy, 8, 8, 4, 4, 0.65);
      break;
    case 'skull':
      px(ctx, ox, oy, 4, 3, 8, 7, 1);
      px(ctx, ox, oy, 5, 10, 6, 3, 0.95);
      ctx.clearRect(ox + 5, oy + 6, 2, 2);
      ctx.clearRect(ox + 9, oy + 6, 2, 2);
      break;
    case 'glint':
      px(ctx, ox, oy, 7, 1, 2, 14, 1);
      px(ctx, ox, oy, 1, 7, 14, 2, 1);
      px(ctx, ox, oy, 6, 6, 4, 4, 1);
      break;
    case 'flash':
      px(ctx, ox, oy, 2, 2, 12, 12, 0.55);
      px(ctx, ox, oy, 4, 4, 8, 8, 0.85);
      px(ctx, ox, oy, 6, 6, 4, 4, 1);
      break;
    case 'bolt':
      px(ctx, ox, oy, 8, 2, 3, 4, 1);
      px(ctx, ox, oy, 5, 6, 6, 3, 1);
      px(ctx, ox, oy, 6, 9, 3, 5, 1);
      break;
    case 'cross':
      px(ctx, ox, oy, 3, 3, 3, 3, 1);
      px(ctx, ox, oy, 10, 3, 3, 3, 1);
      px(ctx, ox, oy, 6, 6, 4, 4, 1);
      px(ctx, ox, oy, 3, 10, 3, 3, 1);
      px(ctx, ox, oy, 10, 10, 3, 3, 1);
      break;
    case 'snowflake':
      px(ctx, ox, oy, 7, 2, 2, 12, 0.95);
      px(ctx, ox, oy, 2, 7, 12, 2, 0.95);
      px(ctx, ox, oy, 4, 4, 2, 2, 0.85);
      px(ctx, ox, oy, 10, 4, 2, 2, 0.85);
      px(ctx, ox, oy, 4, 10, 2, 2, 0.85);
      px(ctx, ox, oy, 10, 10, 2, 2, 0.85);
      break;
    case 'sonic_ring':
      px(ctx, ox, oy, 4, 1, 8, 2, 1);
      px(ctx, ox, oy, 4, 13, 8, 2, 1);
      px(ctx, ox, oy, 1, 4, 2, 8, 1);
      px(ctx, ox, oy, 13, 4, 2, 8, 1);
      px(ctx, ox, oy, 5, 4, 6, 1, 0.65);
      px(ctx, ox, oy, 5, 11, 6, 1, 0.65);
      break;
    case 'enchant_glyph':
      px(ctx, ox, oy, 4, 3, 8, 2, 1);
      px(ctx, ox, oy, 7, 5, 2, 8, 1);
      px(ctx, ox, oy, 4, 9, 3, 2, 0.9);
      px(ctx, ox, oy, 10, 6, 2, 5, 0.9);
      break;
    case 'firefly':
      px(ctx, ox, oy, 6, 6, 4, 4, 1);
      px(ctx, ox, oy, 4, 4, 8, 8, 0.35);
      break;
  }
}

/** Builds (or returns cached) procedural 128×64 pixel-art sprite atlas canvas. */
export function getParticleAtlasCanvas(): HTMLCanvasElement {
  if (cachedAtlasCanvas) return cachedAtlasCanvas;
  const canvas = document.createElement('canvas');
  canvas.width = COLS * CELL;
  canvas.height = ROWS * CELL;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  SPRITE_LIST.forEach((kind, idx) => {
    const col = idx % COLS;
    const row = Math.floor(idx / COLS);
    drawSprite(ctx, kind, col * CELL, row * CELL);
  });
  cachedAtlasCanvas = canvas;
  return canvas;
}

/** Returns a tinted 16×16 data URL thumbnail for the Particle Picker UI. */
export function getSpriteThumbnailUrl(kind: SpriteKind, hexColor: string): string {
  if (!cachedAtlasDataUrls) cachedAtlasDataUrls = new Map();
  const key = `${kind}:${hexColor}` as unknown as SpriteKind;
  const existing = cachedAtlasDataUrls.get(key);
  if (existing) return existing;
  const canvas = document.createElement('canvas');
  canvas.width = CELL;
  canvas.height = CELL;
  const ctx = canvas.getContext('2d')!;
  drawSprite(ctx, kind, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = hexColor;
  ctx.fillRect(0, 0, CELL, CELL);
  const url = canvas.toDataURL();
  cachedAtlasDataUrls.set(key, url);
  return url;
}

const VERTEX_SHADER = `
attribute float aSize;
attribute vec4 aColor;
attribute float aSprite;
varying vec4 vColor;
varying float vSprite;
uniform float uScale;
void main() {
  vColor = aColor;
  vSprite = aSprite;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float dist = max(0.5, -mvPosition.z);
  gl_PointSize = clamp(aSize * uScale / dist, 2.0, 128.0);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const FRAGMENT_SHADER = `
uniform sampler2D uAtlas;
uniform float uCols;
uniform float uRows;
varying vec4 vColor;
varying float vSprite;
void main() {
  float idx = floor(vSprite + 0.5);
  float col = mod(idx, uCols);
  float row = floor(idx / uCols);
  vec2 uv = vec2((col + gl_PointCoord.x) / uCols, 1.0 - (row + gl_PointCoord.y) / uRows);
  vec4 tex = texture2D(uAtlas, uv);
  float alpha = tex.a * vColor.a;
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(tex.rgb * vColor.rgb, alpha);
}
`;

/** Creates a Three.js CanvasTexture for the procedural sprite atlas. */
export function createParticleAtlasTexture(): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(getParticleAtlasCanvas());
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a perspective-attenuated, sprite-textured Three.js Points object for simulated particles.
 * @param particles simulated particles
 * @param atlasTexture shared atlas texture
 * @param unitScale 1 for Particle Studio (1 unit = 1 block), 16 for Blockbench viewport (16 units = 1 block)
 * @param viewportHeight viewport pixel height for accurate perspective size attenuation
 */
export function buildParticlePoints(
  particles: { x: number; y: number; z: number; r: number; g: number; b: number; a: number; size: number; sprite: SpriteKind }[],
  atlasTexture: THREE.CanvasTexture,
  unitScale: number,
  viewportHeight = 600,
): THREE.Points {
  const count = particles.length;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 4);
  const sizes = new Float32Array(count);
  const sprites = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const p = particles[i];
    positions[i * 3] = p.x;
    positions[i * 3 + 1] = p.y;
    positions[i * 3 + 2] = p.z;
    colors[i * 4] = p.r;
    colors[i * 4 + 1] = p.g;
    colors[i * 4 + 2] = p.b;
    colors[i * 4 + 3] = p.a;
    sizes[i] = p.size * unitScale;
    sprites[i] = SPRITE_INDEX.get(p.sprite) ?? 0;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 4));
  geo.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  geo.setAttribute('aSprite', new THREE.Float32BufferAttribute(sprites, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uAtlas: { value: atlasTexture },
      uCols: { value: COLS },
      uRows: { value: ROWS },
      uScale: { value: viewportHeight * 0.9 },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });

  return new THREE.Points(geo, mat);
}
