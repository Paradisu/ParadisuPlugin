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

package net.paradisu.core.animation.preview;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import net.paradisu.core.animation.pose.Loop;
import org.jetbrains.annotations.Nullable;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Where Blockbench's timeline is: a {@code preview.state} message.
 *
 * @param slot the preview slot id, defaulting to {@code default}
 * @param clip the selected animation, or null to hand the preview back to its triggers
 * @param seconds the playhead
 * @param playing whether it is moving
 * @param speed 1 is the speed the animation was made at
 * @param loop what happens at the end
 * @param seq counts up with every message, so that one which arrives late can be told apart
 */
public record PreviewState(
        String slot, @Nullable String clip, float seconds, boolean playing, float speed, Loop loop, long seq) {
    private static final float MAX_SPEED = 10;

    /**
     * @param message a {@code preview.state} message
     * @throws IllegalArgumentException with a message for the artist, if it is incomplete or out of range
     */
    public static PreviewState parse(JsonObject message) {
        try {
            String slot = message.has("slot") && message.get("slot").isJsonPrimitive()
                    ? message.get("slot").getAsString()
                    : "default";
            long seq = message.get("seq").getAsLong();
            if (!message.has("clip") || message.get("clip").isJsonNull()) {
                return new PreviewState(slot, null, 0, false, 1, Loop.AS_AUTHORED, seq);
            }
            float seconds = message.get("time").getAsFloat();
            float speed = message.has("speed") ? message.get("speed").getAsFloat() : 1;
            if (!(seconds >= 0 && Float.isFinite(seconds) && speed >= 0 && speed <= MAX_SPEED)) {
                throw new IllegalArgumentException("The time or speed of the preview is out of range");
            }
            Loop loop = message.has("loop")
                    ? Loop.valueOf(message.get("loop").getAsString().toUpperCase(Locale.ROOT))
                    : Loop.AS_AUTHORED;
            return new PreviewState(
                    slot,
                    message.get("clip").getAsString(),
                    seconds,
                    message.get("playing").getAsBoolean(),
                    speed,
                    loop,
                    seq);
        } catch (NullPointerException
                | UnsupportedOperationException
                | IllegalStateException
                | NumberFormatException e) {
            throw new IllegalArgumentException("The preview state is incomplete", e);
        }
    }

    /** Parses a {@code preview.sync} message containing a {@code states} array. */
    public static List<PreviewState> parseBatch(JsonObject message) {
        if (!message.has("states") || !message.get("states").isJsonArray()) {
            throw new IllegalArgumentException("Missing states array");
        }
        JsonArray array = message.getAsJsonArray("states");
        List<PreviewState> states = new ArrayList<>(array.size());
        for (JsonElement element : array) {
            if (!element.isJsonObject()) {
                throw new IllegalArgumentException("Each state must be an object");
            }
            states.add(parse(element.getAsJsonObject()));
        }
        return List.copyOf(states);
    }
}
