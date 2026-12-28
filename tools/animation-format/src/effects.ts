/** Splits effects out of the model: the server reads them from `animation.json`, not from the model. */
import { validateParticleEffects } from './particles.ts';
import type {
  AnimationData,
  BBDataPoint,
  BBGroup,
  BBModel,
  CameraConfig,
  CameraCutKeyframe,
  CameraSpec,
  EffectKeyframe,
  Issue,
  SoundSource,
  TextAlignment,
  TextBillboard,
  TextDisplayConfig,
  TextKeyframe,
  TextNodeSpec,
} from './types.ts';

export const FORMAT_VERSION = 4;
/** The channel of the effects track which the Paradisu Blockbench plugin adds. */
export const TEXT_CHANNEL = 'paradisu_text';
/** The channel for camera cuts on the effects track. */
export const CAMERA_CHANNEL = 'paradisu_camera';
/** How long a text keyframe without a length is shown, in seconds. */
export const TEXT_SECONDS = 2;
const RESOURCE_ID = /^([a-z0-9_.-]+:)?[a-z0-9_./-]+$/;
const AUDIENCE = /^(permission:[A-Za-z0-9_.*-]+|[a-z0-9_.-]+)$/;
const ALIGNMENTS = new Set<string>(['left', 'center', 'right']);
const BILLBOARDS = new Set<string>(['fixed', 'vertical', 'horizontal', 'center']);
const SOUND_SOURCES = new Set<string>([
  'master',
  'music',
  'record',
  'weather',
  'block',
  'hostile',
  'neutral',
  'player',
  'ambient',
  'voice',
]);
const HEX_COLOR = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function parseJsonOrObj<T>(raw: T | string | undefined): T | undefined {
  if (!raw) return undefined;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return undefined;
    }
  }
  return raw;
}

function extractGroupNodes(model: BBModel, issues: Issue[]): { textNodes: TextNodeSpec[]; cameras: CameraSpec[] } {
  const textNodes: TextNodeSpec[] = [];
  const cameras: CameraSpec[] = [];
  const seen = new Set<string>();
  const inspect = (group: BBGroup) => {
    const bone = (group.name ?? '').toLowerCase();
    if (!bone || seen.has(bone)) return;
    seen.add(bone);

    const textCfg = parseJsonOrObj<TextDisplayConfig>(group.paradisu_text_display);
    if (textCfg && typeof textCfg === 'object') {
      const at = `Text Display bone \`${bone}\``;
      const lineWidth = Number(textCfg.lineWidth ?? 200);
      const textOpacity = Number(textCfg.textOpacity ?? 255);
      const alignment = String(textCfg.alignment ?? 'center') as TextAlignment;
      const billboard = String(textCfg.billboard ?? 'fixed') as TextBillboard;
      const bg = String(textCfg.backgroundColor ?? 'default').trim();
      if (!(lineWidth > 0 && Number.isFinite(lineWidth))) {
        issues.push({ severity: 'error', message: `${at}: lineWidth must be > 0` });
      }
      if (!(textOpacity >= 0 && textOpacity <= 255 && Number.isFinite(textOpacity))) {
        issues.push({ severity: 'error', message: `${at}: textOpacity must be 0..255` });
      }
      if (!ALIGNMENTS.has(alignment)) {
        issues.push({ severity: 'error', message: `${at}: invalid alignment "${alignment}"` });
      }
      if (!BILLBOARDS.has(billboard)) {
        issues.push({ severity: 'error', message: `${at}: invalid billboard "${billboard}"` });
      }
      if (bg !== 'default' && bg !== 'transparent' && !HEX_COLOR.test(bg)) {
        issues.push({ severity: 'error', message: `${at}: backgroundColor must be "default", "transparent", or #RRGGBB/#AARRGGBB` });
      }
      const aud = String(textCfg.audience ?? '').trim();
      if (aud && aud !== 'all' && !AUDIENCE.test(aud)) {
        issues.push({ severity: 'error', message: `${at}: invalid audience "${aud}"` });
      }
      textNodes.push({
        bone,
        text: String(textCfg.text ?? ''),
        lineWidth: Math.round(lineWidth),
        backgroundColor: bg,
        textOpacity: Math.round(textOpacity),
        alignment,
        shadow: Boolean(textCfg.shadow),
        seeThrough: Boolean(textCfg.seeThrough),
        billboard,
        ...(textCfg.brightness ? { brightness: textCfg.brightness } : {}),
        ...(aud && aud !== 'all' ? { audience: aud } : {}),
      });
    }

    const camCfg = parseJsonOrObj<CameraConfig>(group.paradisu_camera);
    if (camCfg && typeof camCfg === 'object') {
      const fov = Number(camCfg.fov ?? 70);
      const lookAtBone = String(camCfg.lookAtBone ?? '').trim().toLowerCase() || undefined;
      cameras.push({
        bone,
        fov: Number.isFinite(fov) && fov >= 10 && fov <= 150 ? fov : 70,
        ...(lookAtBone ? { lookAtBone } : {}),
      });
    }
  };
  for (const g of model.groups ?? []) inspect(g);
  const walkOutliner = (nodes: BBModel['outliner']) => {
    for (const node of nodes ?? []) {
      if (typeof node !== 'string') {
        inspect(node);
        walkOutliner(node.children);
      }
    }
  };
  walkOutliner(model.outliner);
  return { textNodes, cameras };
}

/** The `audience` entry of an effect or text, left out when everyone is meant. */
function audience(point: BBDataPoint, at: string, issues: Issue[]): { audience?: string } {
  const value = String(point.paradisu_audience ?? '').trim();
  if (!value || value === 'all') return {};
  if (!AUDIENCE.test(value)) {
    issues.push({ severity: 'error', message: `${at}: "${value}" is not an audience (all, trigger or permission:<node>)` });
  }
  return { audience: value };
}

export interface EffectOptions {
  /** Custom sound ids from the pack (`namespace:name`). When given, unknown custom sounds are errors. */
  knownSounds?: ReadonlySet<string>;
}

export function extractEffects(model: BBModel, options: EffectOptions, issues: Issue[]) {
  const { textNodes, cameras } = extractGroupNodes(model, issues);
  const particles = validateParticleEffects(model.paradisu?.particles, issues);
  const boneNames = new Set<string>();
  const collectBones = (nodes: BBModel['outliner']) => {
    for (const node of nodes ?? []) {
      if (typeof node !== 'string') {
        if (node.name) boneNames.add(node.name.toLowerCase());
        collectBones(node.children);
      }
    }
  };
  for (const g of model.groups ?? []) if (g.name) boneNames.add(g.name.toLowerCase());
  collectBones(model.outliner);
  const rawLocatorNames = new Set(
    (model.elements ?? [])
      .filter(e => e.type === 'locator' && e.name)
      .map(e => e.name!.toLowerCase()),
  );
  const checkLocator = (loc: string | undefined, at: string) => {
    if (!loc) return;
    const lower = loc.toLowerCase();
    if (!boneNames.has(lower) && rawLocatorNames.has(lower)) {
      issues.push({
        severity: 'warning',
        message: `${at}: "${loc}" is a Blockbench locator element (not a bone) and will spawn at the model origin in-game. Use a Paradisu Particle Emitter node instead.`,
      });
    }
  };
  const data: AnimationData = {
    formatVersion: FORMAT_VERSION,
    animations: {},
    triggers: model.paradisu?.triggers ?? [],
    textDisplays: model.paradisu?.textDisplays ?? [],
    textNodes,
    cameras,
    particles,
    bones: {},
  };
  const animations = (model.animations ?? []).map(animation => {
    const effects: EffectKeyframe[] = [];
    const texts: TextKeyframe[] = [];
    const cameraCuts: CameraCutKeyframe[] = [];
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
        if (keyframe.channel === CAMERA_CHANNEL) {
          const tick = Math.round(keyframe.time * 20);
          const at = `Animation \`${animation.name}\` at ${keyframe.time}s`;
          for (const point of keyframe.data_points ?? []) {
            const cam = String(point.paradisu_camera_node ?? '').trim().toLowerCase();
            cameraCuts.push({
              tick,
              camera: cam === 'release' ? '' : cam,
              ...audience(point, at, issues),
            });
          }
          continue;
        }
        if (keyframe.channel === TEXT_CHANNEL) {
          const start = Math.round(keyframe.time * 20);
          for (const point of keyframe.data_points ?? []) {
            const text = String(point.paradisu_text ?? '').trim();
            if (!text) continue;
            const seconds = Number(point.paradisu_seconds ?? TEXT_SECONDS);
            const height = Number(point.paradisu_height ?? 0);
            const at = `Animation \`${animation.name}\` at ${keyframe.time}s`;
            if (!(Math.round(seconds * 20) > 0) || !Number.isFinite(height)) {
              issues.push({ severity: 'error', message: `${at}: a text needs a length above 0 and a height that is a number` });
              continue;
            }
            const bone = String(point.paradisu_bone ?? '').trim();
            texts.push({
              start,
              end: start + Math.round(seconds * 20),
              text,
              ...(bone ? { locator: bone } : {}),
              ...(height ? { offset: [0, height, 0] } : {}),
              ...audience(point, at, issues),
            });
          }
          continue;
        }
        if (keyframe.channel !== 'sound' && keyframe.channel !== 'particle') {
          issues.push({
            severity: 'warning',
            message: `Animation \`${animation.name}\`: "${keyframe.channel}" keyframes on the effects track are ignored`,
          });
          continue;
        }
        const at = `Animation \`${animation.name}\` at ${keyframe.time}s`;
        for (const point of keyframe.data_points ?? []) {
          if (keyframe.channel === 'particle' && point.paradisu_preset && String(point.paradisu_preset).trim()) {
            const preset = String(point.paradisu_preset).trim();
            if (!particles[preset]) {
              issues.push({ severity: 'error', message: `${at}: unknown particle preset "${preset}"` });
              continue;
            }
            checkLocator(point.locator, at);
            effects.push({
              tick: Math.round(keyframe.time * 20),
              type: 'particle',
              id: particles[preset].particle,
              preset,
              ...(point.locator ? { locator: point.locator } : {}),
              ...audience(point, at, issues),
            });
            continue;
          }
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
          const soundExtra: Partial<EffectKeyframe> = {};
          if (keyframe.channel === 'sound') {
            if (point.paradisu_volume !== undefined && point.paradisu_volume !== 1) {
              const vol = Number(point.paradisu_volume);
              if (!(vol >= 0 && vol <= 10 && Number.isFinite(vol))) {
                issues.push({ severity: 'error', message: `${at}: sound volume must be 0..10` });
              } else soundExtra.volume = vol;
            }
            if (point.paradisu_pitch !== undefined && point.paradisu_pitch !== 1) {
              const pitch = Number(point.paradisu_pitch);
              if (!(pitch >= 0.5 && pitch <= 2 && Number.isFinite(pitch))) {
                issues.push({ severity: 'error', message: `${at}: sound pitch must be 0.5..2.0` });
              } else soundExtra.pitch = pitch;
            }
            if (point.paradisu_pitch_variance !== undefined && Number(point.paradisu_pitch_variance) > 0) {
              const pv = Number(point.paradisu_pitch_variance);
              if (!(pv >= 0 && pv <= 1 && Number.isFinite(pv))) {
                issues.push({ severity: 'error', message: `${at}: sound pitch variance must be 0..1` });
              } else soundExtra.pitchVariance = pv;
            }
            if (point.paradisu_sound_source && String(point.paradisu_sound_source).trim()) {
              const src = String(point.paradisu_sound_source).trim().toLowerCase();
              if (!SOUND_SOURCES.has(src)) {
                issues.push({ severity: 'error', message: `${at}: unknown sound category "${src}"` });
              } else if (src !== 'block') {
                soundExtra.source = src as SoundSource;
              }
            }
            if (point.paradisu_positional === false) soundExtra.positional = false;
            if (point.paradisu_stop_on_end === true) soundExtra.stopOnEnd = true;
            if (point.paradisu_seed !== undefined && String(point.paradisu_seed).trim() !== '') {
              const seed = Number(point.paradisu_seed);
              if (!Number.isInteger(seed)) {
                issues.push({ severity: 'error', message: `${at}: sound seed must be an integer` });
              } else soundExtra.seed = seed;
            }
          }
          effects.push({
            tick: Math.round(keyframe.time * 20),
            type: keyframe.channel,
            id: full,
            ...(point.locator ? { locator: point.locator } : {}),
            ...audience(point, at, issues),
            ...soundExtra,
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
    texts.sort((a, b) => a.start - b.start || a.text.localeCompare(b.text));
    cameraCuts.sort((a, b) => a.tick - b.tick || a.camera.localeCompare(b.camera));
    data.animations[animation.name] = {
      length: animation.length ?? 0,
      loop: animation.loop ?? 'once',
      effects,
      texts,
      cameraCuts,
    };
    return animation.animators ? { ...animation, animators } : animation;
  });
  const { paradisu: _, ...rest } = model;
  return { model: model.animations ? { ...rest, animations } : rest, data };
}
