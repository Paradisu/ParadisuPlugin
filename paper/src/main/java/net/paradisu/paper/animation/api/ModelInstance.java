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

import net.paradisu.core.animation.pose.BakedModel;
import org.bukkit.Location;
import org.bukkit.entity.Player;
import org.checkerframework.checker.nullness.qual.Nullable;
import org.joml.Quaternionf;
import org.joml.Vector3f;

/** One model in the world. Used from the animation thread only. */
public interface ModelInstance extends AutoCloseable {
    /** Shows the model to a player. Does nothing if they already see it. */
    void show(Player viewer);

    /** Removes the model from a player's view. */
    void hide(Player viewer);

    /**
     * Moves and turns the model.
     *
     * @param location the new position and direction
     * @param rotation extra rotation on top of the direction, which unlike a location can roll
     */
    void move(Location location, Quaternionf rotation);

    /**
     * Plays an animation of the model, replacing a playback of the same one.
     *
     * @param clip the animation's name
     * @param options how to play it
     * @param onlyFor the only player to see it, who then sees none of the shared animations until it ends, or null for
     *     everyone
     * @return the playback
     * @throws IllegalArgumentException if the model has no such animation
     */
    Playback play(String clip, PlayOptions options, @Nullable Player onlyFor);

    /** Continues with another baking of the model, at the same time in its animations. */
    void swap(BakedModel model);

    /** @return where a bone is now, relative to the model's position, or null if there is no such bone */
    @Nullable
    Vector3f locator(String bone);

    /** Removes the model for everyone. */
    @Override
    void close();
}
