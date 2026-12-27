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

import net.paradisu.core.animation.pose.Loop;

/**
 * How to play an animation.
 *
 * @param speed 1 is the speed it was made at
 * @param priority a higher priority wins where two animations move the same bone
 * @param loop what happens at the end
 * @param startSeconds where in the animation to start
 * @param paused whether to stay there until resumed
 * @param frames told of the ticks that are played
 */
public record PlayOptions(
        float speed, int priority, Loop loop, float startSeconds, boolean paused, FrameListener frames) {
    public static final PlayOptions DEFAULT = new PlayOptions(1F, 0, Loop.AS_AUTHORED, 0F, false, FrameListener.NONE);

    /** The same options, told to another listener. */
    public PlayOptions withFrames(FrameListener listener) {
        return new PlayOptions(this.speed, this.priority, this.loop, this.startSeconds, this.paused, listener);
    }
}
