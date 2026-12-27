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

package net.paradisu.core.animation;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * When a placed model plays an animation.
 *
 * @param type {@value #LOOP}, {@value #PROXIMITY}, {@value #INTERACT}, or a type registered through the API
 * @param clip the animation
 * @param audience who sees it: {@code all}, {@code trigger}, {@code permission:<node>} or a registered selector
 * @param cooldown shortest time between two firings
 * @param mode what firing does while the animation still runs
 * @param radius blocks, for proximity
 * @param width width of the clickable box, for interact
 * @param height height of the clickable box, for interact
 */
public record TriggerSpec(
        String type,
        String clip,
        String audience,
        Duration cooldown,
        Mode mode,
        double radius,
        float width,
        float height) {
    public static final String LOOP = "loop";
    public static final String PROXIMITY = "proximity";
    public static final String INTERACT = "interact";

    public enum Mode {
        /** Starts the animation again. */
        RESTART,
        /** Does nothing. */
        IGNORE,
        /** Plays it once more afterwards. */
        QUEUE
    }

    /**
     * @param json a JSON array of triggers, as {@code [{"type": "proximity", "clip": "open", "radius": 6}]}
     * @throws IllegalArgumentException if it is not one
     */
    public static List<TriggerSpec> parseList(String json) {
        try {
            return parseList(JsonParser.parseString(json).getAsJsonArray());
        } catch (IllegalStateException | UnsupportedOperationException | com.google.gson.JsonParseException e) {
            throw new IllegalArgumentException("Triggers must be a JSON array of objects", e);
        }
    }

    static List<TriggerSpec> parseList(JsonArray array) {
        List<TriggerSpec> triggers = new ArrayList<>();
        for (JsonElement element : array) {
            JsonObject object = element.getAsJsonObject();
            String type = text(object, "type", null);
            String clip = text(object, "clip", null);
            double cooldown = number(object, "cooldown", 0);
            double radius = number(object, "radius", 5);
            double width = number(object, "width", 1);
            double height = number(object, "height", 2);
            if (type == null || clip == null) {
                throw new IllegalArgumentException("A trigger needs a type and a clip");
            }
            if (cooldown < 0 || radius <= 0 || radius > 128 || width <= 0 || width > 16 || height <= 0 || height > 16) {
                throw new IllegalArgumentException("Trigger " + type + " has a number out of range");
            }
            triggers.add(new TriggerSpec(
                    type,
                    clip,
                    text(object, "audience", "all"),
                    Duration.ofMillis((long) (cooldown * 1000)),
                    Mode.valueOf(text(object, "mode", "restart").toUpperCase(Locale.ROOT)),
                    radius,
                    (float) width,
                    (float) height));
        }
        return List.copyOf(triggers);
    }

    private static String text(JsonObject object, String key, String fallback) {
        return object.has(key) ? object.get(key).getAsString() : fallback;
    }

    private static double number(JsonObject object, String key, double fallback) {
        return object.has(key) ? object.get(key).getAsDouble() : fallback;
    }
}
