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

package net.paradisu.core.animation;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/** The effects of an animation, looked up by tick. */
public final class EffectTimeline {
    private final Map<Integer, List<EffectSpec>> byTick;
    private final int lengthTicks;

    private EffectTimeline(Map<Integer, List<EffectSpec>> byTick, int lengthTicks) {
        this.byTick = byTick;
        this.lengthTicks = lengthTicks;
    }

    /**
     * @param effects the effects
     * @param lengthTicks how long the animation takes
     */
    public static EffectTimeline of(List<EffectSpec> effects, int lengthTicks) {
        Map<Integer, List<EffectSpec>> byTick =
                new HashMap<>(effects.stream().collect(Collectors.groupingBy(EffectSpec::tick)));
        return new EffectTimeline(byTick, lengthTicks);
    }

    public boolean isEmpty() {
        return this.byTick.isEmpty();
    }

    /** Every effect, in no particular order. */
    public List<EffectSpec> all() {
        return this.byTick.values().stream().flatMap(List::stream).toList();
    }

    /**
     * @param tick ticks since the animation started
     * @param looping whether the animation starts over when it ends
     * @return what happens in that tick
     */
    public List<EffectSpec> at(int tick, boolean looping) {
        if (!looping || this.lengthTicks <= 0) {
            return this.byTick.getOrDefault(tick, List.of());
        }
        int inRun = tick % this.lengthTicks;
        List<EffectSpec> effects = this.byTick.getOrDefault(inRun, List.of());
        // An effect on the very last tick coincides with the start of the next run
        if (inRun == 0 && tick > 0 && this.byTick.containsKey(this.lengthTicks)) {
            effects = new ArrayList<>(effects);
            effects.addAll(this.byTick.get(this.lengthTicks));
        }
        return effects;
    }
}
