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
import org.bukkit.entity.Player;
import org.jetbrains.annotations.Nullable;
import org.joml.Quaternionf;
import org.joml.Vector3f;

/** One instance of a model in the world. Used from the animation thread only, except {@link #locator}. */
public interface ModelHandle extends AutoCloseable {
    /** Shows the model to a player. Does nothing if they already see it, so it is safe to call repeatedly. */
    void show(Player viewer);

    /** Removes the model from a player's view. */
    void hide(Player viewer);

    /**
     * Moves and turns the model.
     *
     * @param location the new position
     * @param rotation extra rotation of every bone, which unlike a location can roll
     */
    void move(Location location, Quaternionf rotation);

    /**
     * Plays an animation of the model, looping or not as the animation says.
     *
     * @param clip the animation's name
     * @param options how to play it
     * @param onlyFor the only player to see it, or null for everyone watching the model
     * @param frames told of every tick of the playback, until it is stopped
     */
    void play(String clip, PlayOptions options, @Nullable Player onlyFor, FrameListener frames);

    /**
     * @param clip the animation's name
     * @param onlyFor the player it was played for, or null for the shared playback
     */
    void stop(String clip, @Nullable Player onlyFor);

    /** @return where a bone currently is relative to the model's position, or null if there is no such bone */
    @Nullable
    Vector3f locator(String name);

    /** Removes the model for everyone. */
    @Override
    void close();
}
