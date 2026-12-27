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

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * A model's {@code animation.json}: everything the server plays itself.
 *
 * @param clips the animations by name
 * @param triggers when to play them, unless a placement says otherwise
 * @param texts text shown with the model
 * @param bones the bones which have an item, by name, and how much each item is scaled up
 */
public record AnimationData(
        Map<String, Clip> clips, List<TriggerSpec> triggers, List<Text> texts, Map<String, Float> bones) {
    /**
     * @param lengthTicks how long one run takes
     * @param looping whether it starts over
     * @param effects sounds and particles
     * @param texts text shown during parts of it
     */
    public record Clip(int lengthTicks, boolean looping, EffectTimeline effects, List<TimedText> texts) {}

    /**
     * @param start the tick it appears in
     * @param end the tick it is gone in
     * @param audience who sees it of those watching, or null for all of them
     */
    public record TimedText(int start, int end, Text text, String audience) {
        /** Whether it shows at a position of its animation, in ticks. */
        public boolean shownAt(float position) {
            return position >= this.start && position < this.end;
        }
    }

    /**
     * @param text MiniMessage
     * @param locator the bone it follows, or null to stay at the model's position
     * @param x offset in blocks
     * @param y offset in blocks
     * @param z offset in blocks
     */
    public record Text(String text, String locator, double x, double y, double z) {}

    /**
     * @param json the content of {@code animation.json}
     * @throws IOException if it cannot be read
     */
    public static AnimationData parse(byte[] json) throws IOException {
        try {
            JsonObject root = JsonParser.parseString(new String(json, StandardCharsets.UTF_8))
                    .getAsJsonObject();
            Map<String, Clip> clips = new HashMap<>();
            for (var entry : object(root, "animations").entrySet()) {
                JsonObject clip = entry.getValue().getAsJsonObject();
                int length =
                        (int) Math.round(clip.has("length") ? clip.get("length").getAsDouble() * 20 : 0);
                boolean looping =
                        clip.has("loop") && clip.get("loop").getAsString().equals("loop");
                List<EffectSpec> effects = new ArrayList<>();
                for (JsonElement element : array(clip, "effects")) {
                    JsonObject effect = element.getAsJsonObject();
                    effects.add(new EffectSpec(
                            effect.get("tick").getAsInt(),
                            effect.get("type").getAsString(),
                            effect.get("id").getAsString(),
                            optional(effect, "locator"),
                            optional(effect, "audience")));
                }
                List<TimedText> timed = new ArrayList<>();
                for (JsonElement element : array(clip, "texts")) {
                    JsonObject text = element.getAsJsonObject();
                    timed.add(new TimedText(
                            text.get("start").getAsInt(),
                            text.get("end").getAsInt(),
                            text(text),
                            optional(text, "audience")));
                }
                clips.put(
                        entry.getKey(),
                        new Clip(length, looping, EffectTimeline.of(effects, length), List.copyOf(timed)));
            }
            List<Text> texts = new ArrayList<>();
            for (JsonElement element : array(root, "textDisplays")) {
                texts.add(text(element.getAsJsonObject()));
            }
            Map<String, Float> bones = new HashMap<>();
            for (var entry : object(root, "bones").entrySet()) {
                bones.put(entry.getKey(), entry.getValue().getAsFloat());
            }
            return new AnimationData(
                    Map.copyOf(clips),
                    TriggerSpec.parseList(array(root, "triggers")),
                    List.copyOf(texts),
                    Map.copyOf(bones));
        } catch (RuntimeException e) {
            throw new IOException("Broken animation.json: " + e.getMessage(), e);
        }
    }

    private static Text text(JsonObject text) {
        JsonArray offset = array(text, "offset");
        return new Text(
                text.get("text").getAsString(),
                optional(text, "locator"),
                offset.isEmpty() ? 0 : offset.get(0).getAsDouble(),
                offset.isEmpty() ? 0 : offset.get(1).getAsDouble(),
                offset.isEmpty() ? 0 : offset.get(2).getAsDouble());
    }

    private static String optional(JsonObject object, String key) {
        return object.has(key) ? object.get(key).getAsString() : null;
    }

    private static JsonObject object(JsonObject parent, String key) {
        return parent.has(key) ? parent.getAsJsonObject(key) : new JsonObject();
    }

    private static JsonArray array(JsonObject parent, String key) {
        return parent.has(key) ? parent.getAsJsonArray(key) : new JsonArray();
    }
}
