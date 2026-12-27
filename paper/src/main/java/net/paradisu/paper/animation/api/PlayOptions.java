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

/**
 * How to play an animation.
 *
 * @param speed 1 is the speed it was made at
 * @param priority a higher priority wins where two animations move the same bone
 * @param loop starts over until stopped, even if the animation does not say so
 */
public record PlayOptions(float speed, int priority, boolean loop) {
    public static final PlayOptions DEFAULT = new PlayOptions(1F, 0, false);
}
