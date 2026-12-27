/*
 * The official plugin for the Paradisu server. Copyright (C) 2026 Paradisu. https://paradisu.net
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

package net.paradisu.core.animation.pose;

/** Where one playing animation is. Not thread-safe. */
public final class Playhead {
    /** Told of the ticks that were played, never of ticks that were jumped over. */
    @FunctionalInterface
    public interface Listener {
        /** Ticks since the start, counting on through loops. */
        void advanced(int fromExclusive, int toInclusive);
    }

    private static final float TICKS_PER_SECOND = 20;
    /** A jump shorter than this glides, in ticks. */
    private static final float GLIDE_LIMIT = 5;

    private final Listener listener;
    private final int priority;
    private final Loop requestedLoop;
    private BakedClip clip;
    /** Ticks since the start, not wrapped. */
    private float elapsed;

    private float speed;
    private boolean paused;
    private boolean stopped;
    /** The last tick the listener was told of. */
    private int reported;

    private boolean fresh = true;
    /** How the stream should get to the new pose after a jump, or -1. */
    private int jump = -1;

    Playhead(
            BakedClip clip,
            float startSeconds,
            float speed,
            int priority,
            Loop loop,
            boolean paused,
            Listener listener) {
        this.clip = clip;
        this.speed = Math.max(0, speed);
        this.priority = priority;
        this.requestedLoop = loop;
        this.paused = paused;
        this.listener = listener;
        this.elapsed = Math.max(0, startSeconds * TICKS_PER_SECOND);
        this.reported = (int) Math.ceil(this.elapsed) - 1;
    }

    public BakedClip clip() {
        return this.clip;
    }

    /** Continues at the same time with another baking of the animation. */
    void clip(BakedClip clip) {
        this.clip = clip;
        this.jump = 0;
    }

    public int priority() {
        return this.priority;
    }

    public Loop loop() {
        return this.requestedLoop == Loop.AS_AUTHORED ? this.clip.loop() : this.requestedLoop;
    }

    public float speed() {
        return this.speed;
    }

    public void speed(float speed) {
        float next = Math.max(0, speed);
        // Glides under way were timed for the old speed
        if (next != this.speed && !this.paused && !this.fresh) {
            this.jump = 1;
        }
        this.speed = next;
    }

    public boolean paused() {
        return this.paused;
    }

    public void pause() {
        this.paused = true;
        this.jump = 1;
    }

    public void resume() {
        this.paused = false;
    }

    public void stop() {
        this.stopped = true;
    }

    boolean stopped() {
        return this.stopped;
    }

    /** Whether it no longer poses the model. */
    public boolean finished() {
        return this.stopped
                || (!this.paused && !this.fresh && loop() == Loop.ONCE && this.elapsed >= this.clip.lengthTicks());
    }

    /** Seconds into the current run. */
    public float time() {
        return position() / TICKS_PER_SECOND;
    }

    /** Ticks into the current run. */
    public float position() {
        return at(this.elapsed);
    }

    /** The position after this many ticks since the start. */
    float at(float ticks) {
        int length = this.clip.lengthTicks();
        if (length <= 0) {
            return 0;
        }
        return loop() == Loop.LOOP ? ticks % length : Math.min(ticks, length);
    }

    float elapsed() {
        return this.elapsed;
    }

    /** Jumps to a time of the current run. */
    public void seek(float seconds) {
        float target = Math.max(0, Math.min(seconds * TICKS_PER_SECOND, this.clip.lengthTicks()));
        this.jump = Math.abs(target - position()) < GLIDE_LIMIT ? 2 : 0;
        this.elapsed = target;
        this.reported = (int) Math.ceil(target) - 1;
    }

    /** @return the glide of a jump since the last call, or -1 */
    int takeJump() {
        int taken = this.jump;
        this.jump = -1;
        return taken;
    }

    /** One tick of the server. The first one plays the starting point without moving. */
    void advance() {
        if (this.paused) {
            return;
        }
        if (!this.fresh) {
            this.elapsed += this.speed;
        }
        this.fresh = false;
        float reached = loop() == Loop.LOOP ? this.elapsed : Math.min(this.elapsed, this.clip.lengthTicks());
        int tick = (int) reached;
        if (tick > this.reported) {
            this.listener.advanced(this.reported, tick);
            this.reported = tick;
        }
    }
}
