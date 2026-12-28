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

import org.jetbrains.annotations.Nullable;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/** Deterministically pre-baked particle spawns for one animation clip, indexed by tick for O(1) runtime playback. */
public final class BakedParticleTimeline {
    public static final BakedParticleTimeline EMPTY = new BakedParticleTimeline(Map.of(), 0);

    /** Extra Java particle payload data. */
    public sealed interface ParticleExtra {
        record Dust(int rgb, float scale) implements ParticleExtra {}

        record DustTransition(int fromRgb, int toRgb, float scale) implements ParticleExtra {}

        record ColorArgb(int argb) implements ParticleExtra {}

        record Block(String blockId) implements ParticleExtra {}

        record Item(String itemId) implements ParticleExtra {}

        record FloatVal(float value) implements ParticleExtra {}

        record IntVal(int value) implements ParticleExtra {}

        record Spell(int argb, float power) implements ParticleExtra {}

        record Trail(float tx, float ty, float tz, int rgb, int durationTicks) implements ParticleExtra {}
    }

    /** One pre-baked particle spawn at a specific tick. */
    public record Spawn(
            int tick,
            String particleId,
            float x,
            float y,
            float z,
            float vx,
            float vy,
            float vz,
            float speed,
            int count,
            boolean force,
            @Nullable String locator,
            @Nullable String audience,
            @Nullable ParticleExtra extra) {}

    private final Map<Integer, List<Spawn>> byTick;
    private final int lengthTicks;

    private BakedParticleTimeline(Map<Integer, List<Spawn>> byTick, int lengthTicks) {
        this.byTick = byTick;
        this.lengthTicks = lengthTicks;
    }

    public static BakedParticleTimeline of(List<Spawn> spawns, int lengthTicks) {
        if (spawns.isEmpty()) {
            return EMPTY;
        }
        Map<Integer, List<Spawn>> byTick = new HashMap<>(spawns.stream().collect(Collectors.groupingBy(Spawn::tick)));
        return new BakedParticleTimeline(byTick, lengthTicks);
    }

    public boolean isEmpty() {
        return this.byTick.isEmpty();
    }

    /** @return the baked particle spawns firing on the given tick */
    public List<Spawn> at(int tick, boolean looping) {
        if (!looping || this.lengthTicks <= 0) {
            return this.byTick.getOrDefault(tick, List.of());
        }
        int inRun = tick % this.lengthTicks;
        List<Spawn> list = this.byTick.getOrDefault(inRun, List.of());
        if (inRun == 0 && tick > 0 && this.byTick.containsKey(this.lengthTicks)) {
            list = new ArrayList<>(list);
            list.addAll(this.byTick.get(this.lengthTicks));
        }
        return list;
    }
}
