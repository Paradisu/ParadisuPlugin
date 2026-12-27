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

package net.paradisu.paper.animation.api;

import org.bukkit.entity.Player;

import java.util.Set;
import java.util.UUID;

/**
 * A player as the main thread last saw them, safe to read from any thread.
 *
 * @param permissions which of the permissions used by placements and triggers they have
 */
public record PlayerSnapshot(
        UUID id, Player player, UUID world, double x, double y, double z, Set<String> permissions) {}
