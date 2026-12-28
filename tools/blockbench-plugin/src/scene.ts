/**
 * Multi-tab preview coordinator: tracks every open Blockbench project tab as its own preview slot,
 * supports independent offsets and synchronized "Play All / Scrub All" playback via `preview.sync`.
 */
import { LiveFollower, type PreviewState, type TimelineNow } from './live.ts';

export interface TabInfo {
  uuid: string;
  name: string;
  animation?: TimelineNow;
}

export interface SlotState {
  slotId: string;
  uuid: string;
  name: string;
  previewing: boolean;
  live: boolean;
  synced: boolean;
  offset: [number, number, number, number];
  lastPackHash?: string;
}

/** Deterministic 8-char lowercase slot id from a Blockbench project UUID. */
export function slotIdFor(uuid: string): string {
  let h = 2166136261;
  for (let i = 0; i < uuid.length; i++) {
    h ^= uuid.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `s${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export class SceneCoordinator {
  private readonly slots = new Map<string, SlotState>();
  private readonly followers = new Map<string, LiveFollower>();
  private syncSeq = 0;
  private readonly sendState: (state: PreviewState) => void;
  private readonly sendSync: (states: PreviewState[]) => void;
  private readonly now: () => number;

  constructor(
    sendState: (state: PreviewState) => void,
    sendSync: (states: PreviewState[]) => void,
    now: () => number = () => performance.now(),
  ) {
    this.sendState = sendState;
    this.sendSync = sendSync;
    this.now = now;
  }

  /** Ensures a slot exists for a project tab and updates its display name. */
  ensure(uuid: string, name: string): SlotState {
    let slot = this.slots.get(uuid);
    if (!slot) {
      slot = {
        slotId: slotIdFor(uuid),
        uuid,
        name,
        previewing: false,
        live: true,
        synced: false,
        offset: [0, 0, 0, 0],
      };
      this.slots.set(uuid, slot);
    } else {
      slot.name = name;
    }
    return slot;
  }

  get(uuid: string): SlotState | undefined {
    return this.slots.get(uuid);
  }

  all(): SlotState[] {
    return [...this.slots.values()];
  }

  remove(uuid: string): SlotState | undefined {
    const slot = this.slots.get(uuid);
    this.slots.delete(uuid);
    const follower = this.followers.get(uuid);
    follower?.stop();
    this.followers.delete(uuid);
    return slot;
  }

  /** Registers or returns the per-slot LiveFollower. */
  followerFor(uuid: string, read: () => TimelineNow | undefined): LiveFollower {
    let follower = this.followers.get(uuid);
    if (!follower) {
      const slot = this.ensure(uuid, 'model');
      follower = new LiveFollower(read, state => this.sendState({ ...state, slot: slot.slotId }), this.now);
      this.followers.set(uuid, follower);
    }
    return follower;
  }

  /** Resets all followers (e.g. after reconnect or move). */
  resetAll(): void {
    this.followers.forEach(f => f.reset());
  }

  stopAll(): void {
    this.followers.forEach(f => f.stop());
  }

  /**
   * Sends a synchronized `preview.sync` batch for all synced previewing tabs,
   * aligning their playhead time/playing/speed with the active tab's timeline.
   */
  syncFrom(activeUuid: string, activeTimeline: TimelineNow, tabs: TabInfo[]): boolean {
    const activeSlot = this.slots.get(activeUuid);
    if (!activeSlot?.synced) return false;
    const syncedTabs = tabs.filter(t => {
      const s = this.slots.get(t.uuid);
      return s?.previewing && s.synced && t.animation;
    });
    if (syncedTabs.length < 2) return false;
    const seq = ++this.syncSeq;
    const states: PreviewState[] = syncedTabs.map(tab => {
      const slot = this.slots.get(tab.uuid)!;
      const anim = tab.animation!;
      const time =
        tab.uuid === activeUuid
          ? activeTimeline.time
          : anim.length > 0
            ? anim.loop === 'loop'
              ? activeTimeline.time % anim.length
              : Math.min(activeTimeline.time, anim.length)
            : 0;
      return {
        slot: slot.slotId,
        clip: anim.clip,
        time,
        playing: activeTimeline.playing,
        speed: activeTimeline.speed,
        loop: anim.loop,
        seq,
      };
    });
    this.sendSync(states);
    return true;
  }
}
