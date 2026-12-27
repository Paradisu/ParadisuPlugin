/**
 * Shows in Blockbench what only the game would otherwise draw: text, and roughly where particles happen. Sounds, and
 * particle files, Blockbench plays by itself.
 */
import { TEXT_CHANNEL, TEXT_SECONDS } from '@paradisu/animation-format';

/** Seconds a particle is marked for. */
const PARTICLE_SECONDS = 0.5;
/** Model units per block. */
const BLOCK = 16;
/** The height of a line of text in game, in model units. */
const LINE = 4;

export interface EffectKeyframeData {
  channel: string;
  time: number;
  data_points: {
    effect?: string;
    file?: string;
    locator?: string;
    paradisu_text?: string;
    paradisu_seconds?: number;
    paradisu_bone?: string;
    paradisu_height?: number;
  }[];
}

export interface Mark {
  text: string;
  /** The bone it is at, or the model's origin. */
  bone?: string;
  /** Blocks from there. */
  offset: [number, number, number];
}

/** What shows at a time of an animation, on top of the model's lasting texts. */
export function marksAt(
  time: number,
  keyframes: EffectKeyframeData[],
  lasting: { text: string; locator?: string; offset?: number[] }[],
): Mark[] {
  // In game ticks, as the server does
  const tick = time * 20;
  const within = (start: number, seconds: number) =>
    tick >= Math.round(start * 20) && tick < Math.round(start * 20) + Math.round(seconds * 20);
  const plain = (text: string) => text.replace(/<[^<>]*>/g, '');
  const marks: Mark[] = lasting.map(({ text, locator, offset }) => ({
    text: plain(text),
    bone: locator,
    offset: [offset?.[0] ?? 0, offset?.[1] ?? 0, offset?.[2] ?? 0],
  }));
  for (const keyframe of keyframes) {
    for (const point of keyframe.data_points) {
      if (keyframe.channel === TEXT_CHANNEL && point.paradisu_text) {
        if (!within(keyframe.time, Number(point.paradisu_seconds ?? TEXT_SECONDS))) continue;
        marks.push({
          text: plain(point.paradisu_text),
          bone: point.paradisu_bone || undefined,
          offset: [0, Number(point.paradisu_height ?? 0), 0],
        });
      } else if (keyframe.channel === 'particle' && point.effect && !point.file && within(keyframe.time, PARTICLE_SECONDS)) {
        marks.push({ text: `✦ ${point.effect} (approximate)`, bone: point.locator || undefined, offset: [0, 0, 0] });
      }
    }
  }
  return marks;
}

export class Overlay {
  private root: THREE.Group | undefined;
  private readonly sprites = new Map<string, THREE.Sprite>();

  /** Draws these marks and nothing else. */
  draw(marks: Mark[]): void {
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
        sprite = label(mark.text);
        this.sprites.set(key, sprite);
        this.root!.add(sprite);
      }
      const position = new THREE.Vector3();
      const group = mark.bone && Group.all.find(g => g.name.toLowerCase() === mark.bone!.toLowerCase());
      if (group) {
        group.mesh.getWorldPosition(position);
        this.root!.worldToLocal(position);
      }
      // The game's x and z point the other way from Blockbench's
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

/** A line of text which always faces the camera. */
function label(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d')!;
  const font = '32px sans-serif';
  context.font = font;
  canvas.width = Math.ceil(context.measureText(text).width) + 16;
  canvas.height = 44;
  // Resizing a canvas forgets its settings
  context.font = font;
  context.textBaseline = 'middle';
  context.fillStyle = 'rgba(0, 0, 0, 0.4)';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#ffffff';
  context.fillText(text, 8, canvas.height / 2);
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false }),
  );
  sprite.scale.set((canvas.width / canvas.height) * LINE, LINE, 1);
  return sprite;
}
