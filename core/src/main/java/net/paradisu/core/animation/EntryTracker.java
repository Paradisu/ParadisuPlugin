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
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Reports players coming into the radius of points. A player has to get {@value #LEAVE_MARGIN} block further away than
 * the radius to count as gone, so standing on the edge does not fire again and again. Not thread safe.
 */
public final class EntryTracker<K> {
    private static final double LEAVE_MARGIN = 1;

    private final SpatialGrid<K> grid = new SpatialGrid<>();
    private final Map<K, Double> radii = new HashMap<>();
    private final Map<UUID, Set<K>> inside = new HashMap<>();
    private double largestRadius;

    public void put(K key, UUID world, double x, double y, double z, double radius) {
        this.grid.put(key, world, x, y, z);
        this.radii.put(key, radius);
        this.largestRadius = Math.max(this.largestRadius, radius);
    }

    public void remove(K key) {
        this.grid.remove(key);
        this.radii.remove(key);
        this.inside.values().forEach(keys -> keys.remove(key));
        this.largestRadius =
                this.radii.values().stream().mapToDouble(r -> r).max().orElse(0);
    }

    /**
     * @param viewers all players; anyone missing counts as having left
     * @return who came into which radius since the last update
     */
    public List<ViewTracker.Sight<K>> update(Collection<ViewTracker.Viewer> viewers) {
        List<ViewTracker.Sight<K>> entered = new ArrayList<>();
        Map<UUID, Set<K>> next = new HashMap<>();
        for (ViewTracker.Viewer v : viewers) {
            Set<K> before = this.inside.getOrDefault(v.id(), Set.of());
            Set<K> now = new HashSet<>();
            for (K key : this.grid.within(v.world(), v.x(), v.y(), v.z(), this.largestRadius + LEAVE_MARGIN)) {
                double radius = this.radii.get(key) + (before.contains(key) ? LEAVE_MARGIN : 0);
                if (this.grid.distanceSquared(key, v.world(), v.x(), v.y(), v.z()) <= radius * radius) {
                    now.add(key);
                    if (!before.contains(key)) {
                        entered.add(new ViewTracker.Sight<>(v.id(), key));
                    }
                }
            }
            if (!now.isEmpty()) {
                next.put(v.id(), now);
            }
        }
        this.inside.clear();
        this.inside.putAll(next);
        return entered;
    }
}
