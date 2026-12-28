import assert from 'node:assert/strict';
import { test } from 'node:test';
import { marksAt, Overlay, type EffectKeyframeData } from '../src/overlay.ts';

const keyframes: EffectKeyframeData[] = [
  { channel: 'particle', time: 0, data_points: [{ effect: 'flame', locator: 'hand' }] },
  { channel: 'particle', time: 0, data_points: [{ effect: 'own', file: '/effects/own.json' }] },
  { channel: 'sound', time: 0, data_points: [{ effect: 'bell' }] },
];

test('raw vanilla particles show for their time only', () => {
  const texts = (time: number) => marksAt(time, keyframes).map(m => m.text);
  assert.deepEqual(texts(0), ['<gray>flame (approximate)']);
  assert.deepEqual(texts(0.45), ['<gray>flame (approximate)']);
  assert.deepEqual(texts(0.5), []);
});

test('the overlay keeps a sprite per mark and removes the rest', () => {
  class Vector3 {
    x = 0;
    y = 0;
    z = 0;
    copy(from: Vector3) {
      Object.assign(this, from);
    }
  }
  class Object3D {
    parent: Object3D | null = null;
    children: Object3D[] = [];
    position = new Vector3();
    scale = { set() {} };
    add(child: Object3D) {
      child.parent = this;
      this.children.push(child);
    }
    remove(child: Object3D) {
      child.parent = null;
      this.children.splice(this.children.indexOf(child), 1);
    }
  }
  class Sprite extends Object3D {
    material: unknown;
    constructor(material: unknown) {
      super();
      this.material = material;
    }
  }
  const model = new Object3D();
  const context = { measureText: () => ({ width: 50 }), fillRect() {}, fillText() {} };
  Object.assign(globalThis, {
    Project: { model_3d: model },
    Group: { all: [] },
    document: { createElement: () => ({ getContext: () => context }) },
    THREE: {
      Vector3,
      Group: Object3D,
      Sprite,
      CanvasTexture: class {
        dispose() {}
      },
      SpriteMaterial: class {
        dispose() {}
      },
    },
  });

  const overlay = new Overlay();
  overlay.draw([{ text: 'a', offset: [0, 1, 0] }, { text: 'b', offset: [1, 0, 0] }]);
  const root = model.children[0];
  assert.equal(root.children.length, 2);
  const first = root.children[0];
  assert.equal(first.position.y, 16);
  overlay.draw([{ text: 'a', offset: [0, 2, 0] }]);
  assert.deepEqual(root.children, [first]);
  assert.equal(first.position.y, 32);
  overlay.draw([]);
  assert.equal(model.children.length, 0);
});
