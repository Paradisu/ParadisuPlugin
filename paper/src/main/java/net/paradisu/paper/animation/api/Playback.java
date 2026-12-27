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

/** One playing animation. Used from the animation thread only. */
public interface Playback {
    /** Seconds into the current run. */
    float time();

    /** Jumps to a time of the current run. Nothing that happens in between is heard. */
    void seek(float seconds);

    void pause();

    void resume();

    void speed(float speed);

    void stop();

    /** Whether it no longer poses the model. */
    boolean finished();
}
