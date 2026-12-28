/** Shapes of the parts of a `.bbmodel` file the exporter reads, and of its output. */

import type { JavaParticleEffect } from './particles.ts';

export type Vec3 = [number, number, number];

export type TextAlignment = 'left' | 'center' | 'right';
export type TextBillboard = 'fixed' | 'vertical' | 'horizontal' | 'center';
export type SoundSource =
  | 'master'
  | 'music'
  | 'record'
  | 'weather'
  | 'block'
  | 'hostile'
  | 'neutral'
  | 'player'
  | 'ambient'
  | 'voice';

export interface TextDisplayConfig {
  text: string;
  lineWidth?: number;
  backgroundColor?: string;
  textOpacity?: number;
  alignment?: TextAlignment;
  shadow?: boolean;
  seeThrough?: boolean;
  billboard?: TextBillboard;
  brightness?: { block: number; sky: number };
  audience?: string;
}

export interface CameraConfig {
  fov?: number;
  lookAtBone?: string;
  showPath?: boolean;
  showFrustum?: boolean;
  pathColor?: string;
}

export interface ParticleEmitterNodeConfig {
  preset: string;
  showShape?: boolean;
  shapeColor?: string;
  previewLoop?: boolean;
  audience?: string;
}

export interface BBFace {
  uv?: [number, number, number, number];
  rotation?: number;
  /** A number indexes `textures`; anything else means the face is not drawn. */
  texture?: number | false | null | string;
}

export const TEXT_DISPLAY_TYPE = 'paradisu_text_display';
export const CAMERA_TYPE = 'paradisu_camera';
export const PARTICLE_EMITTER_TYPE = 'paradisu_particle_emitter';

export interface BBElement {
  uuid: string;
  name?: string;
  type?: string;
  from?: Vec3;
  to?: Vec3;
  origin?: Vec3;
  position?: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  visibility?: boolean;
  inflate?: number;
  light_emission?: number;
  faces?: Partial<Record<FaceName, BBFace>>;
  /** Paradisu Text Display element fields */
  text?: string;
  lineWidth?: number;
  backgroundColor?: string;
  textOpacity?: number;
  alignment?: TextAlignment;
  shadow?: boolean;
  seeThrough?: boolean;
  billboard?: TextBillboard;
  brightness?: { block: number; sky: number };
  /** Paradisu Camera element fields */
  fov?: number;
  lookAtBone?: string;
  showPath?: boolean;
  showFrustum?: boolean;
  pathColor?: string;
  /** Paradisu Particle Emitter element fields */
  preset?: string;
  showShape?: boolean;
  shapeColor?: string;
  previewLoop?: boolean;
  /** Shared audience field on Text Display & Particle Emitter elements */
  audience?: string;
}

export interface BBGroup {
  uuid: string;
  name?: string;
  origin?: Vec3;
  rotation?: Vec3;
  visibility?: boolean;
}

/** An outliner entry is an element uuid, or a bone with children. Blockbench 5 keeps bone data in `groups`. */
export type BBOutliner = string | (BBGroup & { children: BBOutliner[] });

export interface BBTexture {
  name: string;
  source?: string;
  width?: number;
  height?: number;
  uv_width?: number;
  uv_height?: number;
  frame_time?: number;
  frame_interpolate?: boolean;
  render_mode?: string;
}

export interface BBDataPoint {
  x?: number | string;
  y?: number | string;
  z?: number | string;
  effect?: string;
  locator?: string;
  script?: string;
  /** The rest is added by the Paradisu Blockbench plugin. */
  paradisu_audience?: string;
  paradisu_text?: string;
  paradisu_seconds?: number;
  /** Sound parameters */
  paradisu_volume?: number;
  paradisu_pitch?: number;
  paradisu_pitch_variance?: number;
  paradisu_sound_source?: string;
  paradisu_positional?: boolean;
  paradisu_stop_on_end?: boolean;
  paradisu_seed?: string | number;
  /** Particle preset override on ParadisuParticleEmitter `emit` channel */
  paradisu_preset?: string;
  /** Camera action on ParadisuCamera `cut` channel ('attach' | 'release') */
  paradisu_camera_action?: 'attach' | 'release';
}

export interface BBKeyframe {
  channel: string;
  time: number;
  data_points?: BBDataPoint[];
}

export interface BBAnimator {
  name?: string;
  type?: string;
  keyframes?: BBKeyframe[];
}

export interface BBAnimation {
  name: string;
  loop?: string;
  length?: number;
  animators?: Record<string, BBAnimator>;
}

export interface BBModel {
  meta?: { format_version?: string };
  resolution?: { width: number; height: number };
  elements?: BBElement[];
  groups?: BBGroup[];
  outliner?: BBOutliner[];
  textures?: BBTexture[];
  animations?: BBAnimation[];
  /** Data written by the Paradisu Blockbench plugin. */
  paradisu?: {
    triggers?: unknown[];
    textDisplays?: unknown[];
    particles?: Record<string, JavaParticleEffect>;
  };
}

export const FACE_NAMES = ['north', 'south', 'east', 'west', 'up', 'down'] as const;
export type FaceName = (typeof FACE_NAMES)[number];

export interface Issue {
  severity: 'error' | 'warning';
  message: string;
}

export interface EffectKeyframe {
  tick: number;
  type: 'sound' | 'particle';
  id: string;
  locator?: string;
  /** Who hears or sees it, of those watching. Everyone when missing. */
  audience?: string;
  /** Sound parameters (type === 'sound') */
  volume?: number;
  pitch?: number;
  pitchVariance?: number;
  source?: SoundSource;
  positional?: boolean;
  stopOnEnd?: boolean;
  seed?: number;
  /** Particle preset name (type === 'particle', references AnimationData.particles) */
  preset?: string;
}

/** Text shown from tick `start` until tick `end` of an animation. */
export interface TextKeyframe {
  start: number;
  end: number;
  text: string;
  locator?: string;
  offset?: Vec3;
  audience?: string;
}

/** Camera cut keyframe on the `paradisu_camera` channel. */
export interface CameraCutKeyframe {
  tick: number;
  /** Camera bone name, or empty string to detach. */
  camera: string;
  audience?: string;
}

export interface TextNodeSpec {
  bone: string;
  text: string;
  lineWidth: number;
  backgroundColor: string;
  textOpacity: number;
  alignment: TextAlignment;
  shadow: boolean;
  seeThrough: boolean;
  billboard: TextBillboard;
  brightness?: { block: number; sky: number };
  audience?: string;
}

export interface CameraSpec {
  bone: string;
  fov: number;
  lookAtBone?: string;
}

export interface AnimationData {
  formatVersion: number;
  animations: Record<
    string,
    {
      length: number;
      loop: string;
      effects: EffectKeyframe[];
      texts: TextKeyframe[];
      cameraCuts: CameraCutKeyframe[];
    }
  >;
  triggers: unknown[];
  textDisplays: unknown[];
  textNodes: TextNodeSpec[];
  cameras: CameraSpec[];
  particles: Record<string, JavaParticleEffect>;
  /** The bones which have an item, and how much each item is scaled up. */
  bones: Record<string, number>;
}
