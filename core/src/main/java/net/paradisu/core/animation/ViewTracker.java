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
import java.util.function.BiPredicate;

/**
 * Decides who sees what. Something becomes visible within the view distance, and stays visible until the viewer is
 * {@value #HIDE_MARGIN} blocks further away, so that standing on the edge does not make it flicker. Not thread safe.
 *
 * @param <K> what can be seen
 */
public final class ViewTracker<K> {
    private static final double HIDE_MARGIN = 8;

    /** A player at the time of a snapshot. */
    public record Viewer(UUID id, UUID world, double x, double y, double z) {}

    /** One viewer and one thing they see or stop seeing. */
    public record Sight<K>(UUID viewer, K key) {}

    /**
     * The result of an update.
     *
     * @param visible everything visible now, including what already was
     * @param hidden what was visible before this update and no longer is
     */
    public record Update<K>(List<Sight<K>> visible, List<Sight<K>> hidden) {}

    private final SpatialGrid<K> grid = new SpatialGrid<>();
    private final Map<UUID, Set<K>> seen = new HashMap<>();
    private double viewDistance;

    public ViewTracker(double viewDistance) {
        this.viewDistance = viewDistance;
    }

    public void viewDistance(double viewDistance) {
        this.viewDistance = viewDistance;
    }

    public void put(K key, UUID world, double x, double y, double z) {
        this.grid.put(key, world, x, y, z);
    }

    /** Forgets a key without reporting it as hidden: whoever removes it also removes it from its viewers. */
    public void remove(K key) {
        this.grid.remove(key);
        this.seen.values().forEach(keys -> keys.remove(key));
    }

    /**
     * Forgets a viewer, so that the next update reports everything near them as newly visible.
     *
     * @return what they were seeing
     */
    public Set<K> forget(UUID viewer) {
        Set<K> keys = this.seen.remove(viewer);
        return keys == null ? Set.of() : keys;
    }

    /** @param viewers all players; anyone missing stops seeing everything */
    public Update<K> update(Collection<Viewer> viewers) {
        return update(viewers, (viewer, key) -> true);
    }

    /**
     * @param viewers all players; anyone missing stops seeing everything
     * @param allowed whether a player may see something at all
     */
    public Update<K> update(Collection<Viewer> viewers, BiPredicate<UUID, K> allowed) {
        List<Sight<K>> visible = new ArrayList<>();
        List<Sight<K>> hidden = new ArrayList<>();
        Map<UUID, Set<K>> next = new HashMap<>();
        for (Viewer v : viewers) {
            Set<K> before = this.seen.getOrDefault(v.id(), Set.of());
            Set<K> now = new HashSet<>(this.grid.within(v.world(), v.x(), v.y(), v.z(), this.viewDistance));
            double hideDistance = this.viewDistance + HIDE_MARGIN;
            for (K key : before) {
                if (this.grid.distanceSquared(key, v.world(), v.x(), v.y(), v.z()) <= hideDistance * hideDistance) {
                    now.add(key);
                }
            }
            now.removeIf(key -> !allowed.test(v.id(), key));
            now.forEach(key -> visible.add(new Sight<>(v.id(), key)));
            if (!now.isEmpty()) {
                next.put(v.id(), now);
            }
        }
        this.seen.forEach((viewer, keys) -> keys.stream()
                .filter(key -> !next.getOrDefault(viewer, Set.of()).contains(key))
                .forEach(key -> hidden.add(new Sight<>(viewer, key))));
        this.seen.clear();
        this.seen.putAll(next);
        return new Update<>(visible, hidden);
    }
}
