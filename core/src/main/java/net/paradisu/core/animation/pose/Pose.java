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

import org.joml.Quaternionf;

/**
 * Where bones are, as numbers in flat arrays.
 *
 * <p>A <em>local</em> bone is relative to its parent: position, scale, then rotation in degrees. A <em>world</em> bone
 * is relative to the model: position, rotation as a quaternion, then scale. Positions are in blocks.
 */
public final class Pose {
    public static final int LOCAL = 9;
    public static final int WORLD = 10;
    private static final float DEGREES = (float) (Math.PI / 180);

    private Pose() {}

    /** The rotation of Blockbench's degrees. */
    public static Quaternionf rotation(float x, float y, float z, Quaternionf dest) {
        return dest.identity().rotateZYX(z * DEGREES, y * DEGREES, x * DEGREES);
    }

    /**
     * Turns one frame of local bones into world bones. Parents must come before their children.
     *
     * @param parents the index of each bone's parent, or -1
     * @param local the local bones, starting at {@code localAt}
     * @param global whether a bone's rotation ignores its parent's, starting at {@code globalAt}
     * @param world receives the world bones, starting at {@code worldAt}
     */
    public static void compose(
            int[] parents, float[] local, int localAt, boolean[] global, int globalAt, float[] world, int worldAt) {
        Quaternionf own = new Quaternionf();
        Quaternionf above = new Quaternionf();
        for (int bone = 0; bone < parents.length; bone++) {
            int l = localAt + bone * LOCAL;
            int w = worldAt + bone * WORLD;
            float x = local[l];
            float y = local[l + 1];
            float z = local[l + 2];
            float sx = local[l + 3];
            float sy = local[l + 4];
            float sz = local[l + 5];
            rotation(local[l + 6], local[l + 7], local[l + 8], own);
            if (parents[bone] >= 0) {
                int p = worldAt + parents[bone] * WORLD;
                above.set(world[p + 3], world[p + 4], world[p + 5], world[p + 6]);
                float qx = above.x;
                float qy = above.y;
                float qz = above.z;
                float qw = above.w;
                // position rotated by the parent, then scaled by it, then moved to it
                float tx = 2 * (qy * z - qz * y);
                float ty = 2 * (qz * x - qx * z);
                float tz = 2 * (qx * y - qy * x);
                float rx = x + qw * tx + (qy * tz - qz * ty);
                float ry = y + qw * ty + (qz * tx - qx * tz);
                float rz = z + qw * tz + (qx * ty - qy * tx);
                x = rx * world[p + 7] + world[p];
                y = ry * world[p + 8] + world[p + 1];
                z = rz * world[p + 9] + world[p + 2];
                sx *= world[p + 7];
                sy *= world[p + 8];
                sz *= world[p + 9];
                if (!global[globalAt + bone]) {
                    above.mul(own, own);
                }
            }
            world[w] = x;
            world[w + 1] = y;
            world[w + 2] = z;
            world[w + 3] = own.x;
            world[w + 4] = own.y;
            world[w + 5] = own.z;
            world[w + 6] = own.w;
            world[w + 7] = sx;
            world[w + 8] = sy;
            world[w + 9] = sz;
        }
    }

    /** Blends two world bones into a third, as the client does between two packets. */
    public static void blend(float[] from, int fromAt, float[] to, int toAt, float alpha, float[] dest, int destAt) {
        Quaternionf rotation = new Quaternionf(from[fromAt + 3], from[fromAt + 4], from[fromAt + 5], from[fromAt + 6])
                .slerp(new Quaternionf(to[toAt + 3], to[toAt + 4], to[toAt + 5], to[toAt + 6]), alpha);
        for (int i = 0; i < 3; i++) {
            dest[destAt + i] = from[fromAt + i] + (to[toAt + i] - from[fromAt + i]) * alpha;
            dest[destAt + 7 + i] = from[fromAt + 7 + i] + (to[toAt + 7 + i] - from[fromAt + 7 + i]) * alpha;
        }
        dest[destAt + 3] = rotation.x;
        dest[destAt + 4] = rotation.y;
        dest[destAt + 5] = rotation.z;
        dest[destAt + 6] = rotation.w;
    }

    /** The angle in degrees between the rotations of two world bones. */
    public static float angle(float[] a, int aAt, float[] b, int bAt) {
        float dot = Math.abs(
                a[aAt + 3] * b[bAt + 3] + a[aAt + 4] * b[bAt + 4] + a[aAt + 5] * b[bAt + 5] + a[aAt + 6] * b[bAt + 6]);
        return (float) (2 * Math.acos(Math.min(1, dot)) / DEGREES);
    }
}
