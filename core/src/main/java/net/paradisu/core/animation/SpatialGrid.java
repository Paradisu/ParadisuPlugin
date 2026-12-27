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
import java.util.UUID;

/**
 * Finds points near a position without looking at all of them, by grouping them in columns of {@value #CELL_SIZE}
 * blocks. Not thread safe.
 *
 * @param <K> what each point stands for
 */
public final class SpatialGrid<K> {
    private static final int CELL_SIZE = 32;

    private record Cell(UUID world, int x, int z) {}

    private record Point(Cell cell, double x, double y, double z) {}

    private final Map<K, Point> points = new HashMap<>();
    private final Map<Cell, List<K>> cells = new HashMap<>();

    /** Adds a point, or moves it if the key is already known. */
    public void put(K key, UUID world, double x, double y, double z) {
        remove(key);
        Cell cell = new Cell(world, cell(x), cell(z));
        this.points.put(key, new Point(cell, x, y, z));
        this.cells.computeIfAbsent(cell, c -> new ArrayList<>()).add(key);
    }

    /** Removes a point. Unknown keys are ignored. */
    public void remove(K key) {
        Point point = this.points.remove(key);
        if (point == null) {
            return;
        }
        List<K> keys = this.cells.get(point.cell());
        keys.remove(key);
        if (keys.isEmpty()) {
            this.cells.remove(point.cell());
        }
    }

    /** @return the squared distance to the point, or infinity if it is unknown or in another world */
    public double distanceSquared(K key, UUID world, double x, double y, double z) {
        Point point = this.points.get(key);
        if (point == null || !point.cell().world().equals(world)) {
            return Double.POSITIVE_INFINITY;
        }
        double dx = point.x() - x;
        double dy = point.y() - y;
        double dz = point.z() - z;
        return dx * dx + dy * dy + dz * dz;
    }

    /** @return the keys within {@code radius} of the position */
    public List<K> within(UUID world, double x, double y, double z, double radius) {
        List<K> found = new ArrayList<>();
        for (int cx = cell(x - radius); cx <= cell(x + radius); cx++) {
            for (int cz = cell(z - radius); cz <= cell(z + radius); cz++) {
                for (K key : this.cells.getOrDefault(new Cell(world, cx, cz), List.of())) {
                    if (distanceSquared(key, world, x, y, z) <= radius * radius) {
                        found.add(key);
                    }
                }
            }
        }
        return found;
    }

    private static int cell(double coordinate) {
        return Math.floorDiv((int) Math.floor(coordinate), CELL_SIZE);
    }
}
