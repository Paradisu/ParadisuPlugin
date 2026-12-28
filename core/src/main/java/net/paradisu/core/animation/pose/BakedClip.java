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
import java.util.List;

/**
 * One animation, sampled at every tick from 0 to {@link #lengthTicks()}.
 *
 * <p>World bones are kept composed, for the usual case of one animation playing; local bones are kept for composing
 * several. Of the world bones only the {@link #keys()} need sending, as the client draws the frames between them.
 */
public final class BakedClip {
    /** How far a skipped frame may be from where the client draws it. */
    private static final float POSITION_TOLERANCE = 0.0005F;

    private static final float ROTATION_TOLERANCE = 0.2F;
    private static final float SCALE_TOLERANCE = 0.002F;
    /** Further apart than this and the client might turn the other way around. */
    private static final float MAX_TURN = 90;

    private final String name;
    private final int lengthTicks;
    private final Loop loop;
    private final boolean override;
    private final boolean[] covers;
    private final float[] local;
    private final boolean[] global;
    private final float[] world;
    private final boolean[] jumps;
    private final int[][] keys;

    private BakedClip(
            String name,
            int lengthTicks,
            Loop loop,
            boolean override,
            boolean[] covers,
            float[] local,
            boolean[] global,
            float[] world,
            boolean[] jumps,
            int[][] keys) {
        this.name = name;
        this.lengthTicks = lengthTicks;
        this.loop = loop;
        this.override = override;
        this.covers = covers;
        this.local = local;
        this.global = global;
        this.world = world;
        this.jumps = jumps;
        this.keys = keys;
    }

    /**
     * Composes and thins out sampled local bones.
     *
     * @param covers per bone, whether the animation moves it or one of its parents
     * @param local {@code (lengthTicks + 1) * bones} local bones
     * @param global per frame and bone, whether the rotation ignores the parent's
     * @param jumps per frame and bone, whether the bone gets there at once instead of gliding
     */
    public static BakedClip of(
            String name,
            int lengthTicks,
            Loop loop,
            boolean override,
            int[] parents,
            boolean[] covers,
            float[] local,
            boolean[] global,
            boolean[] jumps) {
        return of(name, lengthTicks, loop, override, parents, covers, local, global, jumps, java.util.Map.of());
    }

    public static BakedClip of(
            String name,
            int lengthTicks,
            Loop loop,
            boolean override,
            int[] parents,
            boolean[] covers,
            float[] local,
            boolean[] global,
            boolean[] jumps,
            java.util.Map<Integer, Integer> lookAtIndices) {
        int bones = parents.length;
        int frames = lengthTicks + 1;
        float[] world = new float[frames * bones * Pose.WORLD];
        org.joml.Quaternionf q = new org.joml.Quaternionf();
        for (int frame = 0; frame < frames; frame++) {
            int frameWorld = frame * bones * Pose.WORLD;
            Pose.compose(parents, local, frame * bones * Pose.LOCAL, global, frame * bones, world, frameWorld);
            if (!lookAtIndices.isEmpty()) {
                for (var entry : lookAtIndices.entrySet()) {
                    int cam = frameWorld + entry.getKey() * Pose.WORLD;
                    int tgt = frameWorld + entry.getValue() * Pose.WORLD;
                    float dx = world[tgt] - world[cam];
                    float dy = world[tgt + 1] - world[cam + 1];
                    float dz = world[tgt + 2] - world[cam + 2];
                    float horiz = (float) Math.hypot(dx, dz);
                    if (horiz < 1e-5F && Math.abs(dy) < 1e-5F) {
                        continue;
                    }
                    float yawRad = (float) Math.atan2(-dx, dz);
                    float pitchRad = (float) Math.atan2(-dy, horiz);
                    q.identity().rotateY(-yawRad).rotateX(pitchRad);
                    world[cam + 3] = q.x;
                    world[cam + 4] = q.y;
                    world[cam + 5] = q.z;
                    world[cam + 6] = q.w;
                }
            }
        }
        int[][] keys = new int[bones][];
        for (int bone = 0; bone < bones; bone++) {
            keys[bone] = keys(world, jumps, bones, bone, frames);
        }
        return new BakedClip(name, lengthTicks, loop, override, covers, local, global, world, jumps, keys);
    }

    private static int[] keys(float[] world, boolean[] jumps, int bones, int bone, int frames) {
        List<Integer> keys = new ArrayList<>();
        keys.add(0);
        int from = 0;
        for (int to = 2; to < frames; to++) {
            if (!reproduces(world, jumps, bones, bone, from, to)) {
                from = to - 1;
                keys.add(from);
            }
        }
        if (frames > 1) {
            keys.add(frames - 1);
        }
        return keys.stream().mapToInt(Integer::intValue).toArray();
    }

    /** Whether gliding straight from one frame to another passes through all frames between them. */
    private static boolean reproduces(float[] world, boolean[] jumps, int bones, int bone, int from, int to) {
        int a = (from * bones + bone) * Pose.WORLD;
        int b = (to * bones + bone) * Pose.WORLD;
        if (Pose.angle(world, a, world, b) > MAX_TURN) {
            return false;
        }
        float[] drawn = new float[Pose.WORLD];
        for (int frame = from + 1; frame <= to; frame++) {
            if (jumps[frame * bones + bone]) {
                return false;
            }
            if (frame == to) {
                break;
            }
            int real = (frame * bones + bone) * Pose.WORLD;
            Pose.blend(world, a, world, b, (frame - from) / (float) (to - from), drawn, 0);
            if (Pose.angle(drawn, 0, world, real) > ROTATION_TOLERANCE) {
                return false;
            }
            for (int i = 0; i < 3; i++) {
                if (Math.abs(drawn[i] - world[real + i]) > POSITION_TOLERANCE
                        || Math.abs(drawn[7 + i] - world[real + 7 + i]) > SCALE_TOLERANCE) {
                    return false;
                }
            }
        }
        return true;
    }

    public String name() {
        return this.name;
    }

    public int lengthTicks() {
        return this.lengthTicks;
    }

    public Loop loop() {
        return this.loop;
    }

    /** Whether bones it does not move are left to animations of lower priority. */
    public boolean override() {
        return this.override;
    }

    public boolean covers(int bone) {
        return this.covers[bone];
    }

    /** The ticks of a bone which have to be sent, from 0 to the length. */
    public int[] keys(int bone) {
        return this.keys[bone];
    }

    public boolean jumps(int frame, int bone) {
        return this.jumps[frame * this.keys.length + bone];
    }

    /** Writes the world bone at a time between 0 and the length, in ticks. */
    public void world(int bone, float ticks, float[] dest, int destAt) {
        int bones = this.keys.length;
        int frame = Math.min((int) ticks, this.lengthTicks);
        int next = Math.min(frame + 1, this.lengthTicks);
        float alpha = ticks - frame;
        int a = (frame * bones + bone) * Pose.WORLD;
        if (alpha <= 0 || next == frame || jumps(next, bone)) {
            System.arraycopy(this.world, a, dest, destAt, Pose.WORLD);
            return;
        }
        Pose.blend(this.world, a, this.world, (next * bones + bone) * Pose.WORLD, alpha, dest, destAt);
    }

    /** Writes the local bone at a time between 0 and the length, in ticks. */
    public void local(int bone, float ticks, float[] dest, int destAt, boolean[] destGlobal) {
        int bones = this.keys.length;
        int frame = Math.min((int) ticks, this.lengthTicks);
        int next = Math.min(frame + 1, this.lengthTicks);
        float alpha = jumps(next, bone) ? 0 : ticks - frame;
        int a = (frame * bones + bone) * Pose.LOCAL;
        int b = (next * bones + bone) * Pose.LOCAL;
        for (int i = 0; i < Pose.LOCAL; i++) {
            dest[destAt + i] = this.local[a + i] + (this.local[b + i] - this.local[a + i]) * alpha;
        }
        destGlobal[bone] = this.global[frame * bones + bone];
    }
}
