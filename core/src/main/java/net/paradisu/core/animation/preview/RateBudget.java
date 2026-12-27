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

package net.paradisu.core.animation.preview;

import java.util.function.LongSupplier;

/** How many messages are still welcome: up to a second's worth at once, refilled evenly. Thread safe. */
public final class RateBudget {
    private static final long SECOND = 1_000_000_000L;

    private final LongSupplier nanos;
    private final int perSecond;
    private double left;
    private long last;

    public RateBudget(int perSecond, LongSupplier nanos) {
        this.perSecond = perSecond;
        this.nanos = nanos;
        this.left = perSecond;
        this.last = nanos.getAsLong();
    }

    /** @return whether one more is allowed, which then counts */
    public synchronized boolean tryTake() {
        long now = this.nanos.getAsLong();
        this.left = Math.min(this.perSecond, this.left + (now - this.last) * (double) this.perSecond / SECOND);
        this.last = now;
        if (this.left < 1) {
            return false;
        }
        this.left--;
        return true;
    }
}
