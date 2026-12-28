/**
 * Registers Paradisu's timeline channels, keyframe properties, and Group node properties in Blockbench.
 * Call before models are opened: Blockbench drops unknown properties when loading a `.bbmodel`.
 */
import { CAMERA_CHANNEL, TEXT_CHANNEL, TEXT_SECONDS } from '@paradisu/animation-format';

type FieldDef = [string, 'string' | 'number' | 'boolean', string, string[], string | number | boolean];

/** Fields shown in the keyframe panel and saved with the keyframe, by the channels they belong to. */
const KEYFRAME_FIELDS: FieldDef[] = [
  // Timed text channel
  ['paradisu_text', 'string', 'Text (MiniMessage)', [TEXT_CHANNEL], ''],
  ['paradisu_seconds', 'number', 'Shown for (seconds)', [TEXT_CHANNEL], TEXT_SECONDS],
  ['paradisu_bone', 'string', 'At bone (optional)', [TEXT_CHANNEL], ''],
  ['paradisu_height', 'number', 'Blocks above', [TEXT_CHANNEL], 0],
  // Rich sound fields
  ['paradisu_volume', 'number', 'Volume (0–10)', ['sound'], 1],
  ['paradisu_pitch', 'number', 'Pitch (0.5–2.0)', ['sound'], 1],
  ['paradisu_pitch_variance', 'number', 'Pitch variance (±)', ['sound'], 0],
  ['paradisu_sound_source', 'string', 'Category (block, master, music, ambient, ...)', ['sound'], 'block'],
  ['paradisu_positional', 'boolean', 'Positional (3D at bone)', ['sound'], true],
  ['paradisu_stop_on_end', 'boolean', 'Stop when animation ends', ['sound'], false],
  ['paradisu_seed', 'string', 'Seed (optional integer)', ['sound'], ''],
  // Particle preset reference
  ['paradisu_preset', 'string', 'Paradisu particle preset', ['particle'], ''],
  // Camera cutscene channel
  ['paradisu_camera_node', 'string', 'Camera bone (or "release")', [CAMERA_CHANNEL], ''],
  // Shared audience field
  ['paradisu_audience', 'string', 'Audience (all, trigger, permission:…)', ['sound', 'particle', TEXT_CHANNEL, CAMERA_CHANNEL], ''],
];

/**
 * Call before models are opened: Blockbench drops what it does not know about as it loads a file.
 *
 * @return removes it all again
 */
export function registerAuthoring(): () => void {
  const properties: Property[] = KEYFRAME_FIELDS.map(
    ([name, type, label, channels, initial]) =>
      new Property(KeyframeDataPoint, type, name, {
        label,
        default: initial,
        condition: point => channels.includes(point.keyframe.channel),
      }),
  );

  // Decorated Group properties for Text Display, Camera, and Particle Emitter nodes (persisted in `.bbmodel` `groups[]`)
  properties.push(
    new Property(Group, 'string', 'paradisu_text_display', { default: '', exposed: false }),
    new Property(Group, 'string', 'paradisu_camera', { default: '', exposed: false }),
    new Property(Group, 'string', 'paradisu_particle_emitter', { default: '', exposed: false }),
  );

  EffectAnimator.addChannel(TEXT_CHANNEL, { name: 'Paradisu text', mutable: false, max_data_points: 1 });
  EffectAnimator.addChannel(CAMERA_CHANNEL, { name: 'Paradisu camera', mutable: false, max_data_points: 1 });

  for (const animation of (globalThis.Animation as unknown as BlockbenchAnimations).all) {
    const effects = animation.animators?.effects;
    if (effects) {
      if (!effects[TEXT_CHANNEL]) Vue.set(effects, TEXT_CHANNEL, []);
      if (!effects[CAMERA_CHANNEL]) Vue.set(effects, CAMERA_CHANNEL, []);
    }
  }
  return () => {
    properties.forEach(property => property.delete());
    delete EffectAnimator.prototype.channels[TEXT_CHANNEL];
    delete EffectAnimator.prototype.channels[CAMERA_CHANNEL];
  };
}
