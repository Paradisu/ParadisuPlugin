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

package net.paradisu.paper.animation;

import net.paradisu.core.animation.TriggerSpec;
import org.bukkit.Location;
import org.jetbrains.annotations.Nullable;

import java.util.List;

/**
 * Where a model is and how it behaves.
 *
 * @param visibleTo an audience selector
 * @param triggers replaces the model's own triggers, or null
 */
public record Placement(
        String name,
        String model,
        Location location,
        String visibleTo,
        @Nullable List<TriggerSpec> triggers) {}
