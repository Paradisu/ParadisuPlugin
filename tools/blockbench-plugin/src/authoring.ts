/**
 * Registers Paradisu's keyframe properties in Blockbench.
 * Call before models are opened: Blockbench drops unknown properties when loading a `.bbmodel`.
 *
 * - `emit` (ParadisuParticleEmitterAnimator): optional preset & audience overrides
 * - `cut` (ParadisuCameraAnimator): attach / release action & audience
 * - `text` (ParadisuTextDisplayAnimator): timed text, duration, & audience
 * - `sound` (native EffectAnimator): volume, pitch, variance, category, positional, stop_on_end, seed, audience
 */
import { CAMERA_TYPE, TEXT_SECONDS } from '@paradisu/animation-format';

type FieldDef = [string, 'string' | 'number' | 'boolean', string, string[], string | number | boolean];

/** Fields shown in the keyframe panel and saved with the keyframe, scoped to their exact channels. */
const KEYFRAME_FIELDS: FieldDef[] = [
  // ParadisuTextDisplayAnimator `text` channel
  ['paradisu_text', 'string', 'Text (MiniMessage)', ['text'], ''],
  ['paradisu_seconds', 'number', 'Shown for (seconds)', ['text'], TEXT_SECONDS],
  // ParadisuParticleEmitterAnimator `emit` channel (blank inherits from emitter element)
  ['paradisu_preset', 'string', 'Preset override (optional)', ['emit'], ''],
  // ParadisuCameraAnimator `cut` channel ('attach' or 'release')
  ['paradisu_camera_action', 'string', 'Action (attach or release)', ['cut'], 'attach'],
  // Native Effects `sound` channel
  ['paradisu_volume', 'number', 'Volume (0-10)', ['sound'], 1],
  ['paradisu_pitch', 'number', 'Pitch (0.5-2.0)', ['sound'], 1],
  ['paradisu_pitch_variance', 'number', 'Pitch variance', ['sound'], 0],
  ['paradisu_sound_source', 'string', 'Category (block, master, music, ambient, ...)', ['sound'], 'block'],
  ['paradisu_positional', 'boolean', 'Positional (3D at bone)', ['sound'], true],
  ['paradisu_stop_on_end', 'boolean', 'Stop when animation ends', ['sound'], false],
  ['paradisu_seed', 'string', 'Seed (optional integer)', ['sound'], ''],
  // Shared audience field
  ['paradisu_audience', 'string', 'Audience (all, trigger, permission:...)', ['sound', 'emit', 'cut', 'text'], ''],
];

/**
 * Call before models are opened: Blockbench drops what it does not know about as it loads a file.
 *
 * @return removes all registered keyframe properties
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
  // Hide Z-axis input on ParadisuCamera rotation keyframes (Minecraft Java cameras do not support Z roll)
  const zProp = KeyframeDataPoint?.properties?.z;
  const origZCondition = zProp?.condition;
  if (zProp) {
    zProp.condition = point => {
      if (point?.keyframe?.channel === 'rotation' && point.keyframe.animator?.type === CAMERA_TYPE) {
        return false;
      }
      return typeof origZCondition === 'function' ? origZCondition(point) : Boolean(point?.keyframe?.transform);
    };
  }

  return () => {
    properties.forEach(property => property.delete());
    if (zProp) zProp.condition = origZCondition;
  };
}
