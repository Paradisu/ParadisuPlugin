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

/** The only door to the library that renders models. */
public interface ModelBackend {
    /**
     * Turns a model into something that can be spawned. Takes long enough that it must not run on the main thread.
     *
     * @param source the model
     * @param itemNamespace the resource pack namespace holding the model's item models
     * @return the compiled model
     * @throws ModelCompileException if the model cannot be read
     */
    CompiledModel compile(ModelSource source, String itemNamespace) throws ModelCompileException;

    /**
     * Creates an instance of a model which nobody sees yet.
     *
     * @param model a model compiled by this backend
     * @param origin where the instance is
     * @return the instance
     */
    ModelHandle create(CompiledModel model, Location origin);
}
