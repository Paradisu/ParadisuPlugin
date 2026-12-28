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

import org.bukkit.Location;

import java.util.Optional;

/** Animated models for other features, such as pets, emotes, shows and NPCs. */
public interface AnimationApi {
    /**
     * Spawns a model which is not saved.
     *
     * @param model the model's name
     * @param at where
     * @param visibleTo who may see it
     * @return the instance, or empty if there is no such model
     */
    Optional<AnimatedInstance> spawn(String model, Location at, AnimationAudience visibleTo);

    /**
     * Plays an animation.
     *
     * @param audience who sees it, among those who see the model
     */
    void play(AnimatedInstance instance, String clip, PlayOptions options, AnimationAudience audience);

    /** Adds an audience which placements and triggers can name. */
    void registerSelector(String name, AudienceSelector selector);

    /** Adds a trigger type. */
    void registerTrigger(String type, TriggerSourceFactory factory);

    /** Attaches a player's camera to a named camera bone of an instance. */
    void attachCamera(AnimatedInstance instance, String camera, org.bukkit.entity.Player viewer);

    /** Detaches a player's camera, returning their view to their own entity. */
    void detachCamera(org.bukkit.entity.Player viewer);
}
