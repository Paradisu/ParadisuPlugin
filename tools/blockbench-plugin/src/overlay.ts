/**
 * Minimal viewport marker overlay for raw vanilla `Effects -> particle` keyframes
 * that do not have a Bedrock `.particle.json` file.
 */
import type { FontRegistry } from './font-loader.ts';
import { renderTextDisplayCanvas } from './text-renderer.ts';

/** Seconds a raw particle marker is shown for. */
const PARTICLE_SECONDS = 0.5;
/** Model units per block. */
const BLOCK = 16;
/** 1 Minecraft pixel = 1/40 block = 0.4 Blockbench units. */
const UNITS_PER_PIXEL = 0.4;

export interface EffectKeyframeData {
  channel: string;
  time: number;
  data_points: {
    effect?: string;
    file?: string;
    locator?: string;
  }[];
}

export interface Mark {
  text: string;
  /** The bone it is at, or the model's origin. */
  bone?: string;
  /** Blocks from there. */
  offset: [number, number, number];
}

/** Raw vanilla particle markers active at `time` on the Effects track. */
export function marksAt(time: number, keyframes: EffectKeyframeData[]): Mark[] {
  const tick = time * 20;
  const within = (start: number, seconds: number) =>
    tick >= Math.round(start * 20) && tick < Math.round(start * 20) + Math.round(seconds * 20);
  const marks: Mark[] = [];
  for (const keyframe of keyframes) {
    if (keyframe.channel !== 'particle') continue;
    for (const point of keyframe.data_points) {
      if (point.effect && !point.file && within(keyframe.time, PARTICLE_SECONDS)) {
        marks.push({
          text: `<gray>${point.effect} (approximate)`,
          bone: point.locator || undefined,
          offset: [0, 0, 0],
        });
      }
    }
  }
  return marks;
}

export class Overlay {
  private root: THREE.Group | undefined;
  private readonly sprites = new Map<string, THREE.Sprite>();

  /** Draws these marks and nothing else. */
  draw(marks: Mark[], fonts?: FontRegistry): void {
    if (!Project || marks.length === 0) return this.clear();
    if (this.root?.parent !== Project.model_3d) {
      this.clear();
      this.root = new THREE.Group();
      Project.model_3d.add(this.root);
    }
    const unused = new Set(this.sprites.keys());
    marks.forEach((mark, i) => {
      const key = `${i} ${mark.text}`;
      unused.delete(key);
      let sprite = this.sprites.get(key);
      if (!sprite) {
        sprite = label(mark.text, fonts);
        this.sprites.set(key, sprite);
        this.root!.add(sprite);
      }
      const position = new THREE.Vector3();
      const group = mark.bone ? Group.all.find(g => g.name.toLowerCase() === mark.bone!.toLowerCase()) : undefined;
      const locator = !group && mark.bone && typeof Locator !== 'undefined'
        ? Locator.all.find(l => l.name.toLowerCase() === mark.bone!.toLowerCase())
        : undefined;
      const targetMesh = group?.mesh ?? locator?.mesh;
      if (targetMesh) {
        targetMesh.getWorldPosition(position);
        this.root!.worldToLocal(position);
      }
      position.x -= mark.offset[0] * BLOCK;
      position.y += mark.offset[1] * BLOCK;
      position.z -= mark.offset[2] * BLOCK;
      sprite.position.copy(position);
    });
    unused.forEach(key => this.remove(key));
  }

  clear(): void {
    [...this.sprites.keys()].forEach(key => this.remove(key));
    this.root?.parent?.remove(this.root);
    this.root = undefined;
  }

  private remove(key: string): void {
    const sprite = this.sprites.get(key)!;
    this.sprites.delete(key);
    this.root?.remove(sprite);
    sprite.material.map?.dispose();
    sprite.material.dispose();
  }
}

function label(text: string, fonts?: FontRegistry): THREE.Sprite {
  const { canvas, pixelWidth, pixelHeight } = renderTextDisplayCanvas(
    { text, backgroundColor: 'default', alignment: 'center', shadow: true, lineWidth: 200 },
    fonts,
  );
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearFilter;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(pixelWidth * UNITS_PER_PIXEL, pixelHeight * UNITS_PER_PIXEL, 1);
  return sprite;
}
