/** Splits effects out of the model and promotes Paradisu custom elements into virtual bones for the server. */
import { validateParticleEffects } from './particles.ts';
import {
  CAMERA_TYPE,
  PARTICLE_EMITTER_TYPE,
  TEXT_DISPLAY_TYPE,
  type AnimationData,
  type BBAnimator,
  type BBDataPoint,
  type BBElement,
  type BBGroup,
  type BBKeyframe,
  type BBModel,
  type BBOutliner,
  type CameraCutKeyframe,
  type CameraSpec,
  type EffectKeyframe,
  type Issue,
  type SoundSource,
  type TextAlignment,
  type TextBillboard,
  type TextKeyframe,
  type TextNodeSpec,
} from './types.ts';

export const FORMAT_VERSION = 4;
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
const TRANSFORM_CHANNELS = new Set(['position', 'rotation', 'scale']);
const PARADISU_ELEMENT_TYPES = new Set([TEXT_DISPLAY_TYPE, CAMERA_TYPE, PARTICLE_EMITTER_TYPE]);

function cubicBezier(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const inv = 1 - u;
  return inv * inv * inv * p0 + 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u * p3;
}

function evalBezierAxis(
  t0: number,
  v0: number,
  t1: number,
  v1: number,
  rt: number,
  rv: number,
  lt: number,
  lv: number,
  targetTime: number,
): number {
  const dt = t1 - t0;
  if (dt <= 1e-6) return v0;
  const ct0 = t0 + Math.max(0, Math.min(dt, rt));
  const ct1 = t1 + Math.min(0, Math.max(-dt, lt));
  const cv0 = v0 + rv;
  const cv1 = v1 + lv;
  let lo = 0;
  let hi = 1;
  for (let iter = 0; iter < 14; iter++) {
    const mid = (lo + hi) * 0.5;
    if (cubicBezier(t0, ct0, ct1, t1, mid) < targetTime) lo = mid;
    else hi = mid;
  }
  return cubicBezier(v0, cv0, cv1, v1, (lo + hi) * 0.5);
}

/**
 * Resamples `bezier` transform keyframe segments at 20 Hz `linear` keyframes so BetterModel's
 * baker receives the exact Blockbench cubic Bezier curve without asymmetric-handle solver jumps.
 */
function bakeBezierKeyframes(keyframes: BBKeyframe[] | undefined): BBKeyframe[] | undefined {
  if (!keyframes || !keyframes.some(k => (k as { interpolation?: string }).interpolation === 'bezier')) {
    return keyframes;
  }
  const byChannel = new Map<string, BBKeyframe[]>();
  const other: BBKeyframe[] = [];
  for (const kf of keyframes) {
    if (TRANSFORM_CHANNELS.has(kf.channel)) {
      const list = byChannel.get(kf.channel) ?? [];
      list.push(kf);
      byChannel.set(kf.channel, list);
    } else {
      other.push(kf);
    }
  }
  const out: BBKeyframe[] = [...other];
  for (const [channel, list] of byChannel) {
    list.sort((a, b) => a.time - b.time);
    for (let i = 0; i < list.length; i++) {
      const a = list[i] as BBKeyframe & {
        interpolation?: string;
        bezier_right_time?: [number, number, number];
        bezier_right_value?: [number, number, number];
        bezier_left_time?: [number, number, number];
        bezier_left_value?: [number, number, number];
      };
      const b = list[i + 1] as (typeof a) | undefined;
      if (a.interpolation !== 'bezier' || !b) {
        if (a.interpolation === 'bezier') {
          const { bezier_left_time: _1, bezier_left_value: _2, bezier_right_time: _3, bezier_right_value: _4, ...clean } = a;
          out.push({ ...clean, interpolation: 'linear' } as BBKeyframe);
        } else {
          out.push(a);
        }
        continue;
      }
      const dpA = (a.data_points?.[a.data_points.length - 1] ?? {}) as { x?: number | string; y?: number | string; z?: number | string };
      const dpB = (b.data_points?.[0] ?? {}) as { x?: number | string; y?: number | string; z?: number | string };
      const ax = Number(dpA.x ?? 0), ay = Number(dpA.y ?? 0), az = Number(dpA.z ?? 0);
      const bx = Number(dpB.x ?? 0), by = Number(dpB.y ?? 0), bz = Number(dpB.z ?? 0);
      if (![ax, ay, az, bx, by, bz].every(Number.isFinite)) {
        out.push(a);
        continue;
      }
      const dt = b.time - a.time;
      const rt = a.bezier_right_time ?? [dt / 3, dt / 3, dt / 3];
      const rv = a.bezier_right_value ?? [0, 0, 0];
      const lt = b.bezier_left_time ?? [-dt / 3, -dt / 3, -dt / 3];
      const lv = b.bezier_left_value ?? [0, 0, 0];
      const startTick = Math.round(a.time * 20);
      const endTick = Math.round(b.time * 20);
      for (let tick = startTick; tick < endTick; tick++) {
        const t = tick / 20;
        const x = evalBezierAxis(a.time, ax, b.time, bx, rt[0], rv[0], lt[0], lv[0], t);
        const y = evalBezierAxis(a.time, ay, b.time, by, rt[1], rv[1], lt[1], lv[1], t);
        const z = evalBezierAxis(a.time, az, b.time, bz, rt[2], rv[2], lt[2], lv[2], t);
        out.push({
          channel,
          time: t,
          interpolation: 'linear',
          data_points: [{ x, y, z }],
        } as BBKeyframe);
      }
    }
  }
  return out;
}

/** The `audience` entry of an effect, text, or camera cut, left out when everyone is meant. */
function audienceValue(raw: string | undefined, at: string, issues: Issue[]): { audience?: string } {
  const value = String(raw ?? '').trim();
  if (!value || value === 'all') return {};
  if (!AUDIENCE.test(value)) {
    issues.push({ severity: 'error', message: `${at}: "${value}" is not an audience (all, trigger or permission:<node>)` });
  }
  return { audience: value };
}

function audience(point: BBDataPoint, at: string, issues: Issue[]): { audience?: string } {
  return audienceValue(point.paradisu_audience, at, issues);
}

interface PromotedElements {
  textNodes: TextNodeSpec[];
  cameras: CameraSpec[];
  elementsByUuid: Map<string, BBElement>;
  virtualGroups: BBGroup[];
  outliner: BBOutliner[] | undefined;
  remainingElements: BBElement[] | undefined;
}

/**
 * Extracts `paradisu_text_display`, `paradisu_camera`, and `paradisu_particle_emitter` custom elements,
 * validates their properties, and promotes them into virtual `BBGroup` bones in the stripped `model.bbmodel`
 * so BetterModel (`ModelBaker`) bakes their animated world transforms identically to regular bones.
 */
function promoteCustomElements(model: BBModel, issues: Issue[]): PromotedElements {
  const textNodes: TextNodeSpec[] = [];
  const cameras: CameraSpec[] = [];
  const elementsByUuid = new Map<string, BBElement>();
  const virtualGroups: BBGroup[] = [];
  const remainingElements: BBElement[] = [];

  for (const el of model.elements ?? []) {
    if (!el.type || !PARADISU_ELEMENT_TYPES.has(el.type)) {
      remainingElements.push(el);
      continue;
    }
    elementsByUuid.set(el.uuid, el);
    const bone = (el.name ?? '').toLowerCase();

    virtualGroups.push({
      uuid: el.uuid,
      name: el.name ?? bone,
      origin: el.position ?? el.origin ?? [0, 0, 0],
      ...(el.rotation ? { rotation: el.rotation } : {}),
      ...(el.visibility === false ? { visibility: false } : {}),
    });

    if (el.type === TEXT_DISPLAY_TYPE) {
      const at = `Text Display \`${bone}\``;
      const lineWidth = Number(el.lineWidth ?? 200);
      const textOpacity = Number(el.textOpacity ?? 255);
      const alignment = String(el.alignment ?? 'center') as TextAlignment;
      const billboard = String(el.billboard ?? 'fixed') as TextBillboard;
      const bg = String(el.backgroundColor ?? 'default').trim();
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
        issues.push({
          severity: 'error',
          message: `${at}: backgroundColor must be "default", "transparent", or #RRGGBB/#AARRGGBB`,
        });
      }
      const aud = audienceValue(el.audience, at, issues);
      textNodes.push({
        bone,
        text: String(el.text ?? ''),
        lineWidth: Math.round(lineWidth),
        backgroundColor: bg,
        textOpacity: Math.round(textOpacity),
        alignment,
        shadow: Boolean(el.shadow),
        seeThrough: Boolean(el.seeThrough),
        billboard,
        ...(el.brightness ? { brightness: el.brightness } : {}),
        ...aud,
      });
    } else if (el.type === CAMERA_TYPE) {
      const fov = Number(el.fov ?? 70);
      const lookAtBone = String(el.lookAtBone ?? '').trim().toLowerCase() || undefined;
      cameras.push({
        bone,
        fov: Number.isFinite(fov) && fov >= 10 && fov <= 150 ? fov : 70,
        ...(lookAtBone ? { lookAtBone } : {}),
      });
    }
  }

  const groupByUuid = new Map(virtualGroups.map(g => [g.uuid, g]));
  const rewriteOutliner = (nodes: BBOutliner[] | undefined): BBOutliner[] | undefined => {
    if (!nodes) return undefined;
    return nodes.map(node => {
      if (typeof node === 'string') {
        const vg = groupByUuid.get(node);
        return vg ? { ...vg, children: [] } : node;
      }
      return { ...node, children: rewriteOutliner(node.children) ?? [] };
    });
  };

  return {
    textNodes,
    cameras,
    elementsByUuid,
    virtualGroups,
    outliner: rewriteOutliner(model.outliner),
    remainingElements: model.elements ? remainingElements : undefined,
  };
}

export interface EffectOptions {
  /** Custom sound ids from the pack (`namespace:name`). When given, unknown custom sounds are errors. */
  knownSounds?: ReadonlySet<string>;
}

export function extractEffects(model: BBModel, options: EffectOptions, issues: Issue[]) {
  const promoted = promoteCustomElements(model, issues);
  const particles = validateParticleEffects(model.paradisu?.particles, issues);

  const data: AnimationData = {
    formatVersion: FORMAT_VERSION,
    animations: {},
    triggers: model.paradisu?.triggers ?? [],
    textDisplays: model.paradisu?.textDisplays ?? [],
    textNodes: promoted.textNodes,
    cameras: promoted.cameras,
    particles,
    bones: {},
  };

  const animations = (model.animations ?? []).map(animation => {
    const effects: EffectKeyframe[] = [];
    const texts: TextKeyframe[] = [];
    const cameraCuts: CameraCutKeyframe[] = [];
    const animators: Record<string, BBAnimator> = {};
    let offGrid = false;

    for (const [id, animator] of Object.entries(animation.animators ?? {})) {
      for (const keyframe of animator.keyframes ?? []) {
        if (Math.abs(keyframe.time * 20 - Math.round(keyframe.time * 20)) > 1e-3) offGrid = true;
      }

      // Custom Paradisu element animators: split transform keyframes -> bone animator, custom channels -> animation.json
      const customEl = promoted.elementsByUuid.get(id);
      if (customEl) {
        const boneName = (customEl.name ?? '').toLowerCase();
        const transformKfs: BBKeyframe[] = [];
        for (const keyframe of animator.keyframes ?? []) {
          if (TRANSFORM_CHANNELS.has(keyframe.channel)) {
            if (customEl.type === CAMERA_TYPE && keyframe.channel === 'rotation' && keyframe.data_points) {
              transformKfs.push({
                ...keyframe,
                data_points: keyframe.data_points.map(dp => ({ ...dp, z: 0 })),
              });
            } else {
              transformKfs.push(keyframe);
            }
            continue;
          }
          const at = `Animation \`${animation.name}\` (${customEl.name ?? id}) at ${keyframe.time}s`;
          if (customEl.type === PARTICLE_EMITTER_TYPE && keyframe.channel === 'emit') {
            for (const point of keyframe.data_points ?? [{}]) {
              const preset = String(point.paradisu_preset ?? '').trim() || String(customEl.preset ?? '').trim();
              if (!preset) {
                issues.push({ severity: 'error', message: `${at}: particle emitter has no preset selected` });
                continue;
              }
              if (!particles[preset]) {
                issues.push({ severity: 'error', message: `${at}: unknown particle preset "${preset}"` });
                continue;
              }
              const aud = audienceValue(point.paradisu_audience || customEl.audience, at, issues);
              effects.push({
                tick: Math.round(keyframe.time * 20),
                type: 'particle',
                id: particles[preset].particle,
                preset,
                locator: boneName,
                ...aud,
              });
            }
          } else if (customEl.type === CAMERA_TYPE && keyframe.channel === 'cut') {
            const tick = Math.round(keyframe.time * 20);
            for (const point of keyframe.data_points ?? [{}]) {
              const action = String(point.paradisu_camera_action ?? 'attach').trim().toLowerCase();
              cameraCuts.push({
                tick,
                camera: action === 'release' ? '' : boneName,
                ...audience(point, at, issues),
              });
            }
          } else if (customEl.type === TEXT_DISPLAY_TYPE && keyframe.channel === 'text') {
            const start = Math.round(keyframe.time * 20);
            for (const point of keyframe.data_points ?? []) {
              const text = String(point.paradisu_text ?? '').trim();
              if (!text) continue;
              const seconds = Number(point.paradisu_seconds ?? TEXT_SECONDS);
              if (!(Math.round(seconds * 20) > 0)) {
                issues.push({ severity: 'error', message: `${at}: a text keyframe needs a duration above 0` });
                continue;
              }
              const aud = audienceValue(point.paradisu_audience || customEl.audience, at, issues);
              texts.push({
                start,
                end: start + Math.round(seconds * 20),
                text,
                locator: boneName,
                ...aud,
              });
            }
          }
        }
        if (transformKfs.length > 0) {
          animators[id] = {
            name: customEl.name ?? animator.name,
            type: 'bone',
            keyframes: bakeBezierKeyframes(transformKfs),
          };
        }
        continue;
      }

      if (id !== 'effects' && animator.type !== 'effect') {
        animators[id] = {
          ...animator,
          keyframes: bakeBezierKeyframes(animator.keyframes),
        };
        continue;
      }

      // Native Effects track: sound (with Paradisu sound params) and raw vanilla particle keyframes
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
  const groups = promoted.virtualGroups.length > 0
    ? [...(model.groups ?? []), ...promoted.virtualGroups]
    : model.groups;
  const strippedModel: BBModel = {
    ...rest,
    ...(promoted.remainingElements ? { elements: promoted.remainingElements } : {}),
    ...(groups ? { groups } : {}),
    ...(promoted.outliner ? { outliner: promoted.outliner } : {}),
    ...(model.animations ? { animations } : {}),
  };
  return { model: strippedModel, data };
}
