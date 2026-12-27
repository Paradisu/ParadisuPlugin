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

import java.util.HashMap;
import java.util.Map;
import java.util.OptionalLong;
import java.util.function.Predicate;

/** Applies cooldowns and {@link TriggerSpec.Mode modes} to triggers. Times are in nanoseconds. Not thread safe. */
public final class TriggerGate<K> {
    private record State(long cooldownUntil, long runningUntil) {}

    private final Map<K, State> states = new HashMap<>();

    /**
     * A trigger fired.
     *
     * @param key what tells triggers apart
     * @param now the current time
     * @param spec the trigger
     * @param length how long the animation runs, or {@link Long#MAX_VALUE} if it loops
     * @return how long to wait before playing the animation, or empty to drop the firing
     */
    public OptionalLong fire(K key, long now, TriggerSpec spec, long length) {
        State state = this.states.get(key);
        boolean running = state != null && state.runningUntil() - now > 0;
        if (state != null && state.cooldownUntil() - now > 0) {
            return OptionalLong.empty();
        }
        long delay = 0;
        if (running) {
            switch (spec.mode()) {
                case IGNORE -> {
                    return OptionalLong.empty();
                }
                case QUEUE -> {
                    // Only one run waits at a time, and nothing can follow a loop
                    if (state.runningUntil() - now > length || length == Long.MAX_VALUE) {
                        return OptionalLong.empty();
                    }
                    delay = state.runningUntil() - now;
                }
                case RESTART -> {}
            }
        }
        long until = length == Long.MAX_VALUE ? now + Long.MAX_VALUE / 2 : now + delay + length;
        this.states.put(key, new State(now + spec.cooldown().toNanos(), until));
        return OptionalLong.of(delay);
    }

    /** Forgets the triggers matching a condition. */
    public void forget(Predicate<K> keys) {
        this.states.keySet().removeIf(keys);
    }
}
