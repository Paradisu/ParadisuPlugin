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

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;

/**
 * Turns what is playing into what has to be sent: for each bone, a pose and how long the client should take to glide to
 * it. One stream serves everyone who sees the same animations. Not thread-safe.
 */
public final class PoseStream {
    /**
     * @param bone index in the model
     * @param ticks how long the glide takes
     * @param pose a world bone, its scale including the item's
     */
    public record Update(int bone, int ticks, float[] pose) {}

    private BakedModel model;
    private final List<Playhead> playheads = new ArrayList<>();
    /** What was last sent for each bone, and how long until the client gets there. */
    private float[][] sent;

    private int[] remaining;
    /** Bones which snapped last tick, and so are a tick behind. */
    private boolean[] behind;
    /** The glide to the current pose still owed, or -1. */
    private int resync = 0;

    private float lastPosition;
    private Playhead lastLeader;

    public PoseStream(BakedModel model) {
        this.model = model;
        reset();
    }

    private void reset() {
        this.sent = new float[this.model.bones().size()][];
        this.remaining = new int[this.model.bones().size()];
        this.behind = new boolean[this.model.bones().size()];
    }

    public BakedModel model() {
        return this.model;
    }

    /**
     * Starts an animation, replacing a playback of the same one.
     *
     * @return the playback, or null if the model has no such animation
     */
    public Playhead play(
            String clip,
            float startSeconds,
            float speed,
            int priority,
            Loop loop,
            boolean paused,
            Playhead.Listener listener) {
        BakedClip baked = this.model.clips().get(clip);
        if (baked == null) {
            return null;
        }
        stop(clip);
        Playhead playhead = new Playhead(baked, startSeconds, speed, priority, loop, paused, listener);
        this.playheads.add(playhead);
        // Stable: of equal priority, the one started last leads
        this.playheads.sort(Comparator.comparingInt(Playhead::priority));
        this.resync = 1;
        return playhead;
    }

    public void stop(String clip) {
        if (this.playheads.removeIf(p -> p.clip().name().equals(clip))) {
            this.resync = 1;
        }
    }

    /** @return where an animation is, in ticks, or -1 if it is not playing */
    public float position(String clip) {
        for (Playhead playhead : this.playheads) {
            if (playhead.clip().name().equals(clip) && !playhead.finished()) {
                return playhead.position();
            }
        }
        return -1;
    }

    /** Whether nothing is playing. */
    public boolean idle() {
        return this.playheads.isEmpty();
    }

    /** Continues with another baking of the model, keeping the times of the animations it still has. */
    public void swap(BakedModel model) {
        this.model = model;
        this.playheads.stream()
                .filter(p -> !model.clips().containsKey(p.clip().name()))
                .forEach(Playhead::stop);
        this.playheads.removeIf(Playhead::stopped);
        this.playheads.forEach(p -> p.clip(model.clips().get(p.clip().name())));
        reset();
        this.resync = 0;
    }

    /** Sends every bone again, for instance after the model turned. */
    public void invalidate(int ticks) {
        Arrays.fill(this.sent, null);
        this.resync = ticks;
    }

    /** Moves every animation forward by one tick. */
    public void advance() {
        if (this.playheads.removeIf(p -> p.finished())) {
            this.resync = 1;
        }
        this.playheads.forEach(Playhead::advance);
        for (int i = 0; i < this.remaining.length; i++) {
            if (this.remaining[i] > 0) {
                this.remaining[i]--;
            }
        }
    }

    /** The leading animation, unless others show through. */
    private Playhead only() {
        Playhead leader = this.playheads.getLast();
        return this.playheads.size() == 1 || !leader.clip().override() ? leader : null;
    }

    /** What changed. Call once after {@link #advance}, or after a jump for it to be seen without waiting. */
    public List<Update> updates() {
        List<Update> updates = new ArrayList<>();
        int bones = this.model.bones().size();
        Playhead leader = this.playheads.isEmpty() ? null : only();
        for (Playhead playhead : this.playheads) {
            int glide = playhead.takeJump();
            if (glide >= 0) {
                this.resync = glide;
            }
        }
        if (leader != this.lastLeader && this.resync < 0) {
            this.resync = 1;
        }
        // A loop whose end does not meet its start snaps back rather than gliding there
        boolean wrapped = leader != null && leader == this.lastLeader && leader.position() < this.lastPosition;
        this.lastLeader = leader;
        this.lastPosition = leader == null ? 0 : leader.position();

        if (this.resync >= 0) {
            // Aim where the model will be when the glide ends, so that nothing lags behind
            float[] then = current(this.resync);
            for (int bone = 0; bone < bones; bone++) {
                send(updates, bone, this.resync, then);
            }
            this.resync = -1;
            Arrays.fill(this.behind, false);
            return updates;
        }
        if (this.playheads.isEmpty()) {
            return updates;
        }
        if (leader == null) {
            float[] next = current(1);
            for (int bone = 0; bone < bones; bone++) {
                send(updates, bone, 1, next);
            }
            return updates;
        }
        if (leader.paused() || leader.speed() == 0) {
            return updates;
        }
        BakedClip clip = leader.clip();
        float position = leader.position();
        float[] target = new float[bones * Pose.WORLD];
        for (int bone = 0; bone < bones; bone++) {
            int tick = (int) position;
            if (clip.jumps(tick, bone) && position - tick < leader.speed()) {
                clip.world(bone, tick, target, bone * Pose.WORLD);
                send(updates, bone, 0, target);
                this.behind[bone] = true;
                continue;
            }
            int key = nextKey(clip.keys(bone), position);
            if (wrapped && !meets(clip, bone)) {
                clip.world(bone, position, target, bone * Pose.WORLD);
                send(updates, bone, 0, target);
                this.behind[bone] = true;
            } else if (this.behind[bone]) {
                clip.world(bone, position(leader, 1), target, bone * Pose.WORLD);
                send(updates, bone, 1, target);
                this.behind[bone] = false;
            } else if (key >= 0 && !clip.jumps(key, bone)) {
                clip.world(bone, key, target, bone * Pose.WORLD);
                send(updates, bone, Math.max(1, (int) Math.ceil((key - position) / leader.speed())), target);
            }
        }
        return updates;
    }

    /** Whether a bone is where it started when the animation ends. */
    private static boolean meets(BakedClip clip, int bone) {
        float[] ends = new float[2 * Pose.WORLD];
        clip.world(bone, 0, ends, 0);
        clip.world(bone, clip.lengthTicks(), ends, Pose.WORLD);
        for (int i = 0; i < 3; i++) {
            if (Math.abs(ends[i] - ends[Pose.WORLD + i]) > 0.001F
                    || Math.abs(ends[7 + i] - ends[Pose.WORLD + 7 + i]) > 0.01F) {
                return false;
            }
        }
        return Pose.angle(ends, 0, ends, Pose.WORLD) < 0.5F;
    }

    private static int nextKey(int[] keys, float position) {
        for (int key : keys) {
            if (key > position) {
                return key;
            }
        }
        return -1;
    }

    private void send(List<Update> updates, int bone, int ticks, float[] pose) {
        int at = bone * Pose.WORLD;
        float[] own = Arrays.copyOfRange(pose, at, at + Pose.WORLD);
        float scale = this.model.bones().get(bone).itemScale();
        for (int i = 7; i < Pose.WORLD; i++) {
            own[i] = Math.max(0, own[i] * scale);
        }
        if (Arrays.equals(own, this.sent[bone])) {
            return;
        }
        this.sent[bone] = own;
        this.remaining[bone] = ticks;
        if (this.model.bones().get(bone).shown()) {
            updates.add(new Update(bone, ticks, own));
        }
    }

    /**
     * Where every bone is, or will be after some ticks. Bones without an item are included, their scale not including
     * an item's.
     */
    public float[] current(int ahead) {
        int bones = this.model.bones().size();
        if (this.playheads.isEmpty()) {
            return this.model.rest().clone();
        }
        float[] world = new float[bones * Pose.WORLD];
        Playhead leader = only();
        if (leader != null) {
            float position = position(leader, ahead);
            for (int bone = 0; bone < bones; bone++) {
                leader.clip().world(bone, position, world, bone * Pose.WORLD);
            }
            return world;
        }
        // Several show at once: each bone from the leading animation which has a say, then composed together
        float[] local = new float[bones * Pose.LOCAL];
        boolean[] global = new boolean[bones];
        for (int bone = 0; bone < bones; bone++) {
            for (int i = this.playheads.size() - 1; i >= 0; i--) {
                Playhead playhead = this.playheads.get(i);
                if (i == 0 || !playhead.clip().override() || playhead.clip().covers(bone)) {
                    playhead.clip().local(bone, position(playhead, ahead), local, bone * Pose.LOCAL, global);
                    break;
                }
            }
        }
        Pose.compose(this.model.parents(), local, 0, global, 0, world, 0);
        return world;
    }

    private static float position(Playhead playhead, int ahead) {
        return playhead.paused() ? playhead.position() : playhead.at(playhead.elapsed() + ahead * playhead.speed());
    }

    /** For someone who starts watching: every shown bone where it is now. */
    public List<Update> snapshot() {
        float[] now = current(0);
        List<Update> updates = new ArrayList<>();
        for (int bone = 0; bone < this.model.bones().size(); bone++) {
            if (!this.model.bones().get(bone).shown()) {
                continue;
            }
            float[] own = Arrays.copyOfRange(now, bone * Pose.WORLD, (bone + 1) * Pose.WORLD);
            for (int i = 7; i < Pose.WORLD; i++) {
                own[i] = Math.max(0, own[i] * this.model.bones().get(bone).itemScale());
            }
            updates.add(new Update(bone, 0, own));
        }
        return updates;
    }

    /** For someone who received a snapshot: the glides the others are in the middle of. */
    public List<Update> gliding() {
        List<Update> updates = new ArrayList<>();
        for (int bone = 0; bone < this.sent.length; bone++) {
            if (this.sent[bone] != null
                    && this.remaining[bone] > 0
                    && this.model.bones().get(bone).shown()) {
                updates.add(new Update(bone, this.remaining[bone], this.sent[bone]));
            }
        }
        return updates;
    }
}
