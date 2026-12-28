/**
 * Keeps the game in step with Blockbench's timeline: says where the playhead is when the server cannot work it out by
 * itself, at most 20 times a second, and always where it ended up.
 */
export interface TimelineNow {
  clip: string;
  time: number;
  playing: boolean;
  /** 1 is the speed the animation was made at. */
  speed: number;
  loop: 'once' | 'hold' | 'loop';
  /** Seconds. */
  length: number;
}

/** A `preview.state` message. Without a clip it hands the preview back to its triggers. */
export type PreviewState = Partial<Omit<TimelineNow, 'length'>> & { seq: number; slot?: string };

/** Milliseconds between messages. */
const INTERVAL = 50;
/** How far, in seconds, a playing timeline may be from where the server is by now. */
const DRIFT = 0.1;

export class LiveFollower {
  private readonly read: () => TimelineNow | undefined;
  private readonly send: (state: PreviewState) => void;
  private readonly now: () => number;
  private seq = 0;
  private last: (TimelineNow & { at: number }) | undefined;
  private sentAt = -Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    read: () => TimelineNow | undefined,
    send: (state: PreviewState) => void,
    now: () => number = () => performance.now(),
  ) {
    this.read = read;
    this.send = send;
    this.now = now;
  }

  /** Call whenever the timeline may have changed. */
  update(): void {
    // What is waiting will read the newest timeline
    if (this.timer !== undefined) return;
    const wait = this.sentAt + INTERVAL - this.now();
    if (wait <= 0) return this.flush();
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush();
    }, wait);
  }

  /** Says everything again with the next update, for a model the server has only just been given. */
  reset(): void {
    this.last = undefined;
  }

  /** Stops following and tells the server so. */
  release(): void {
    const following = this.last !== undefined;
    this.stop();
    if (following) this.send({ seq: ++this.seq });
  }

  /** Stops following without a word, as when the connection is gone. */
  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.last = undefined;
  }

  private flush(): void {
    const timeline = this.read();
    if (!timeline || !this.differs(timeline)) return;
    this.sentAt = this.now();
    this.last = { ...timeline, at: this.sentAt };
    const { clip, time, playing, speed, loop } = timeline;
    this.send({ clip, time, playing, speed, loop, seq: ++this.seq });
  }

  private differs(timeline: TimelineNow): boolean {
    const last = this.last;
    if (
      !last ||
      timeline.clip !== last.clip ||
      timeline.playing !== last.playing ||
      timeline.speed !== last.speed ||
      timeline.loop !== last.loop
    ) {
      return true;
    }
    if (!timeline.playing) return timeline.time !== last.time;
    const { length, loop } = timeline;
    let expected = last.time + ((this.now() - last.at) / 1000) * last.speed;
    if (length > 0) expected = loop === 'loop' ? expected % length : Math.min(expected, length);
    let off = Math.abs(timeline.time - expected);
    if (loop === 'loop' && length > 0) off = Math.min(off, Math.abs(length - off));
    return off > DRIFT;
  }
}
