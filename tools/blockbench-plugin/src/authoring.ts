/** Adds what the server needs and Blockbench lacks to the Effects timeline: audiences, and a row for timed text. */
import { TEXT_CHANNEL, TEXT_SECONDS } from '@paradisu/animation-format';

/** Fields shown in the keyframe panel and saved with the keyframe, by the channels they belong to. */
const FIELDS: [string, 'string' | 'number', string, string[], string | number][] = [
  ['paradisu_text', 'string', 'Text (MiniMessage)', [TEXT_CHANNEL], ''],
  ['paradisu_seconds', 'number', 'Shown for (seconds)', [TEXT_CHANNEL], TEXT_SECONDS],
  ['paradisu_bone', 'string', 'At bone (optional)', [TEXT_CHANNEL], ''],
  ['paradisu_height', 'number', 'Blocks above', [TEXT_CHANNEL], 0],
  ['paradisu_audience', 'string', 'Audience (all, trigger, permission:…)', ['sound', 'particle', TEXT_CHANNEL], ''],
];

/**
 * Call before models are opened: Blockbench drops what it does not know about as it loads a file.
 *
 * @return removes it all again
 */
export function registerAuthoring(): () => void {
  const properties = FIELDS.map(
    ([name, type, label, channels, initial]) =>
      new Property(KeyframeDataPoint, type, name, {
        label,
        default: initial,
        condition: point => channels.includes(point.keyframe.channel),
      }),
  );
  EffectAnimator.addChannel(TEXT_CHANNEL, { name: 'Paradisu text', mutable: false, max_data_points: 1 });
  // addChannel leaves the animations of open models without the row
  for (const animation of (globalThis.Animation as unknown as BlockbenchAnimations).all) {
    const effects = animation.animators?.effects;
    if (effects && !effects[TEXT_CHANNEL]) Vue.set(effects, TEXT_CHANNEL, []);
  }
  return () => {
    properties.forEach(property => property.delete());
    delete EffectAnimator.prototype.channels[TEXT_CHANNEL];
  };
}
