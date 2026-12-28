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

import java.util.List;
import java.util.Map;

/**
 * A model ready to be played. Immutable, and shared by every instance of the model.
 *
 * @param bones parents before their children
 * @param parents the index of each bone's parent, or -1
 * @param rest the world bones when nothing plays
 * @param clips the animations by name
 * @param particles pre-baked particle timelines by animation name
 */
public record BakedModel(
        List<Bone> bones,
        int[] parents,
        float[] rest,
        Map<String, BakedClip> clips,
        Map<String, BakedParticleTimeline> particles) {
    /** What kind of display/anchor a bone represents. */
    public enum BoneKind {
        NONE,
        ITEM,
        TEXT,
        CAMERA
    }

    /**
     * @param name in lower case
     * @param shown whether it has a display/anchor of its own
     * @param itemScale how much its item is scaled up (1 for text/camera bones)
     * @param kind what kind of node this bone is
     */
    public record Bone(String name, boolean shown, float itemScale, BoneKind kind) {
        public Bone(String name, boolean shown, float itemScale) {
            this(name, shown, itemScale, shown ? BoneKind.ITEM : BoneKind.NONE);
        }
    }

    public BakedModel(List<Bone> bones, int[] parents, float[] rest, Map<String, BakedClip> clips) {
        this(bones, parents, rest, clips, Map.of());
    }

    /** @return the index of the bone, or -1 */
    public int bone(String name) {
        for (int i = 0; i < this.bones.size(); i++) {
            if (this.bones.get(i).name().equalsIgnoreCase(name)) {
                return i;
            }
        }
        return -1;
    }

    /** @return the baked particle timeline for a clip, or {@link BakedParticleTimeline#EMPTY} */
    public BakedParticleTimeline particles(String clip) {
        return this.particles.getOrDefault(clip, BakedParticleTimeline.EMPTY);
    }
}
