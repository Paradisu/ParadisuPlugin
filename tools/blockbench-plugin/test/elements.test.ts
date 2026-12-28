import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerAuthoring } from '../src/authoring.ts';
import { registerParadisuElements } from '../src/elements/index.ts';
import { FontRegistry } from '../src/font-loader.ts';
import { ICON_CAMERA, ICON_PARTICLE_EMITTER, ICON_TEXT_DISPLAY } from '../src/icons.ts';

test('custom Paradisu elements register with element-specific channels and clean icons', () => {
  const registeredTypes: Record<string, any> = {};
  const addedEffectChannels: string[] = [];

  class StubOutlinerElement {
    uuid = 'u1';
    name = '';
    position: [number, number, number] = [0, 0, 0];
    rotation: [number, number, number] = [0, 0, 0];
    visibility = true;
    locked = false;
    selected = false;
    static types = registeredTypes;
    static properties: Record<string, any> = {};
    static registerType(ctor: any, id: string) {
      registeredTypes[id] = ctor;
      ctor.prototype.type = id;
    }
  }
  class StubGeneralAnimator {
    select() {}
  }
  class StubBoneAnimator extends StubGeneralAnimator {}

  Object.assign(globalThis, {
    OutlinerElement: StubOutlinerElement,
    GeneralAnimator: StubGeneralAnimator,
    BoneAnimator: StubBoneAnimator,
    NodePreviewController: class {},
    Outliner: { buttons: { locked: 'locked', visibility: 'visibility' }, control_menu_group: [] },
    Menu: class {
      structure: unknown[];
      constructor(structure: unknown[]) {
        this.structure = structure;
      }
    },
    MenuSeparator: class {
      id?: string;
      constructor(id?: string) {
        this.id = id;
      }
    },
    Property: class {
      delete() {}
      reset() {}
      merge() {}
    },
    KeyframeDataPoint: {},
    EffectAnimator: {
      addChannel(ch: string) {
        addedEffectChannels.push(ch);
      },
      prototype: { channels: {} },
    },
  });

  const cleanupAuthoring = registerAuthoring();
  assert.deepEqual(addedEffectChannels, [], 'Effects track must not get redundant Paradisu channels');

  const reg = registerParadisuElements({
    fonts: new FontRegistry(),
    getPresets: () => ({}),
    onChange: () => {},
    onEditPreset: () => {},
    onToggleAttachInGame: () => {},
    isAttachedInGame: () => false,
  });

  assert.ok(registeredTypes.paradisu_text_display);
  assert.ok(registeredTypes.paradisu_camera);
  assert.ok(registeredTypes.paradisu_particle_emitter);

  assert.equal(registeredTypes.paradisu_text_display.prototype.icon, ICON_TEXT_DISPLAY);
  assert.equal(registeredTypes.paradisu_camera.prototype.icon, ICON_CAMERA);
  assert.equal(registeredTypes.paradisu_particle_emitter.prototype.icon, ICON_PARTICLE_EMITTER);

  assert.deepEqual(Object.keys(registeredTypes.paradisu_text_display.animator.prototype.channels), [
    'position',
    'rotation',
    'scale',
    'text',
  ]);
  assert.deepEqual(Object.keys(registeredTypes.paradisu_camera.animator.prototype.channels), [
    'position',
    'rotation',
    'cut',
  ]);
  assert.deepEqual(Object.keys(registeredTypes.paradisu_particle_emitter.animator.prototype.channels), [
    'position',
    'rotation',
    'emit',
  ]);

  reg.unregister();
  cleanupAuthoring();
  assert.equal(registeredTypes.paradisu_text_display, undefined);
  assert.equal(registeredTypes.paradisu_camera, undefined);
  assert.equal(registeredTypes.paradisu_particle_emitter, undefined);
});
