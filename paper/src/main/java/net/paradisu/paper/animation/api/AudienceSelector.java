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

import org.jetbrains.annotations.Nullable;

import java.util.UUID;

/** Decides whether a player belongs to a named audience. Called from the animation thread. */
@FunctionalInterface
public interface AudienceSelector {
    /**
     * @param player the player to decide about
     * @param triggering who caused the trigger, or null
     */
    boolean includes(PlayerSnapshot player, @Nullable UUID triggering);
}
