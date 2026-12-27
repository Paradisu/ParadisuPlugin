/** Shapes of the parts of a `.bbmodel` file the exporter reads, and of its output. */

export type Vec3 = [number, number, number];

export interface BBFace {
  uv?: [number, number, number, number];
  rotation?: number;
  /** A number indexes `textures`; anything else means the face is not drawn. */
  texture?: number | false | null | string;
}

export interface BBElement {
  uuid: string;
  name?: string;
  type?: string;
  from?: Vec3;
  to?: Vec3;
  origin?: Vec3;
  rotation?: Vec3;
  inflate?: number;
  light_emission?: number;
  faces?: Partial<Record<FaceName, BBFace>>;
}

export interface BBGroup {
  uuid: string;
  name?: string;
  origin?: Vec3;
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
  effect?: string;
  locator?: string;
  script?: string;
  /** The rest is added by the Paradisu Blockbench plugin. */
  paradisu_audience?: string;
  paradisu_text?: string;
  paradisu_seconds?: number;
  paradisu_bone?: string;
  paradisu_height?: number;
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
  paradisu?: { triggers?: unknown[]; textDisplays?: unknown[] };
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

export interface AnimationData {
  formatVersion: number;
  animations: Record<string, { length: number; loop: string; effects: EffectKeyframe[]; texts: TextKeyframe[] }>;
  triggers: unknown[];
  textDisplays: unknown[];
  /** The bones which have an item, and how much each item is scaled up. */
  bones: Record<string, number>;
}
