/** Splits effects out of the model: the server reads them from `animation.json`, not from the model. */
import type { AnimationData, BBModel, EffectKeyframe, Issue } from './types.ts';

export const FORMAT_VERSION = 2;
const RESOURCE_ID = /^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/;

export interface EffectOptions {
  /** Custom sound ids from the pack (`namespace:name`). When given, unknown custom sounds are errors. */
  knownSounds?: ReadonlySet<string>;
}

export function extractEffects(model: BBModel, options: EffectOptions, issues: Issue[]) {
  const data: AnimationData = {
    formatVersion: FORMAT_VERSION,
    animations: {},
    triggers: model.paradisu?.triggers ?? [],
    textDisplays: model.paradisu?.textDisplays ?? [],
    bones: {},
  };
  const animations = (model.animations ?? []).map(animation => {
    const effects: EffectKeyframe[] = [];
    const animators: NonNullable<typeof animation.animators> = {};
    let offGrid = false;
    for (const [id, animator] of Object.entries(animation.animators ?? {})) {
      for (const keyframe of animator.keyframes ?? []) {
        if (Math.abs(keyframe.time * 20 - Math.round(keyframe.time * 20)) > 1e-3) offGrid = true;
      }
      if (id !== 'effects' && animator.type !== 'effect') {
        animators[id] = animator;
        continue;
      }
      for (const keyframe of animator.keyframes ?? []) {
        if (keyframe.channel !== 'sound' && keyframe.channel !== 'particle') {
          issues.push({
            severity: 'warning',
            message: `Animation \`${animation.name}\`: "${keyframe.channel}" keyframes on the effects track are ignored`,
          });
          continue;
        }
        const at = `Animation \`${animation.name}\` at ${keyframe.time}s`;
        for (const point of keyframe.data_points ?? []) {
          const effect = (point.effect ?? '').trim();
          if (!effect) continue;
          if (!RESOURCE_ID.test(effect)) {
            issues.push({ severity: 'error', message: `${at}: "${effect}" is not a Minecraft ${keyframe.channel} id` });
            continue;
          }
          const full = effect.includes(':') ? effect : `minecraft:${effect}`;
          if (keyframe.channel === 'sound' && options.knownSounds && !full.startsWith('minecraft:') && !options.knownSounds.has(full)) {
            issues.push({ severity: 'error', message: `${at}: the pack has no sound called "${full}"` });
          }
          effects.push({
            tick: Math.round(keyframe.time * 20),
            type: keyframe.channel,
            id: full,
            ...(point.locator ? { locator: point.locator } : {}),
          });
        }
      }
    }
    if (offGrid) {
      issues.push({
        severity: 'warning',
        message: `Animation \`${animation.name}\`: some keyframes are between game ticks (0.05s) and will be rounded`,
      });
    }
    effects.sort((a, b) => a.tick - b.tick || a.type.localeCompare(b.type) || a.id.localeCompare(b.id));
    data.animations[animation.name] = { length: animation.length ?? 0, loop: animation.loop ?? 'once', effects };
    return animation.animators ? { ...animation, animators } : animation;
  });
  const { paradisu: _, ...rest } = model;
  return { model: model.animations ? { ...rest, animations } : rest, data };
}
