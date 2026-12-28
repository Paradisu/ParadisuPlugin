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
import org.jetbrains.annotations.Nullable;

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
 * @param texts legacy floating text shown with the model
 * @param textNodes 3D-rigged text display bones
 * @param cameras camera bones
 * @param particles named Snowstorm-style Java particle presets (raw JSON objects for {@code ParticleBaker})
 * @param bones the bones which have an item, by name, and how much each item is scaled up
 */
public record AnimationData(
        Map<String, Clip> clips,
        List<TriggerSpec> triggers,
        List<Text> texts,
        List<TextNode> textNodes,
        List<Camera> cameras,
        Map<String, JsonObject> particles,
        Map<String, Float> bones) {

    /**
     * @param lengthTicks how long one run takes
     * @param looping whether it starts over
     * @param effects sounds and particles
     * @param texts text shown during parts of it
     * @param cameraCuts camera switches during the animation
     */
    public record Clip(
            int lengthTicks,
            boolean looping,
            EffectTimeline effects,
            List<TimedText> texts,
            List<CameraCut> cameraCuts) {}

    /**
     * @param start the tick it appears in
     * @param end the tick it is gone in
     * @param audience who sees it of those watching, or null for all of them
     */
    public record TimedText(
            int start, int end, Text text, @Nullable String audience) {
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
    public record Text(String text, @Nullable String locator, double x, double y, double z) {}

    /** A 3D-rigged Text Display bone. */
    public record TextNode(
            String bone,
            String text,
            int lineWidth,
            String backgroundColor,
            int textOpacity,
            String alignment,
            boolean shadow,
            boolean seeThrough,
            String billboard,
            int brightnessOverride,
            @Nullable String audience) {}

    /** A Camera bone. */
    public record Camera(String bone, float fov, @Nullable String lookAtBone) {}

    /** A camera cut keyframe at a tick. */
    public record CameraCut(
            int tick, String camera, @Nullable String audience) {}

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
                    String type = effect.get("type").getAsString();
                    EffectSpec.SoundParams soundParams = null;
                    if (type.equals("sound")) {
                        soundParams = new EffectSpec.SoundParams(
                                effect.has("volume") ? effect.get("volume").getAsFloat() : 1F,
                                effect.has("pitch") ? effect.get("pitch").getAsFloat() : 1F,
                                effect.has("pitchVariance")
                                        ? effect.get("pitchVariance").getAsFloat()
                                        : 0F,
                                effect.has("source") ? effect.get("source").getAsString() : "block",
                                !effect.has("positional")
                                        || effect.get("positional").getAsBoolean(),
                                effect.has("stopOnEnd")
                                        && effect.get("stopOnEnd").getAsBoolean(),
                                effect.has("seed") ? effect.get("seed").getAsLong() : null);
                    }
                    effects.add(new EffectSpec(
                            effect.get("tick").getAsInt(),
                            type,
                            effect.get("id").getAsString(),
                            optional(effect, "locator"),
                            optional(effect, "audience"),
                            soundParams,
                            optional(effect, "preset")));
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
                List<CameraCut> cameraCuts = new ArrayList<>();
                for (JsonElement element : array(clip, "cameraCuts")) {
                    JsonObject cut = element.getAsJsonObject();
                    cameraCuts.add(new CameraCut(
                            cut.get("tick").getAsInt(), cut.get("camera").getAsString(), optional(cut, "audience")));
                }
                clips.put(
                        entry.getKey(),
                        new Clip(
                                length,
                                looping,
                                EffectTimeline.of(effects, length),
                                List.copyOf(timed),
                                List.copyOf(cameraCuts)));
            }
            List<Text> texts = new ArrayList<>();
            for (JsonElement element : array(root, "textDisplays")) {
                texts.add(text(element.getAsJsonObject()));
            }
            List<TextNode> textNodes = new ArrayList<>();
            for (JsonElement element : array(root, "textNodes")) {
                JsonObject node = element.getAsJsonObject();
                int brightnessOverride = -1;
                if (node.has("brightness") && node.get("brightness").isJsonObject()) {
                    JsonObject br = node.getAsJsonObject("brightness");
                    int block = br.has("block") ? br.get("block").getAsInt() : 15;
                    int sky = br.has("sky") ? br.get("sky").getAsInt() : 15;
                    brightnessOverride = (block << 4) | (sky << 20);
                }
                textNodes.add(new TextNode(
                        node.get("bone").getAsString(),
                        node.has("text") ? node.get("text").getAsString() : "",
                        node.has("lineWidth") ? node.get("lineWidth").getAsInt() : 200,
                        node.has("backgroundColor")
                                ? node.get("backgroundColor").getAsString()
                                : "default",
                        node.has("textOpacity") ? node.get("textOpacity").getAsInt() : 255,
                        node.has("alignment") ? node.get("alignment").getAsString() : "center",
                        node.has("shadow") && node.get("shadow").getAsBoolean(),
                        node.has("seeThrough") && node.get("seeThrough").getAsBoolean(),
                        node.has("billboard") ? node.get("billboard").getAsString() : "fixed",
                        brightnessOverride,
                        optional(node, "audience")));
            }
            List<Camera> cameras = new ArrayList<>();
            for (JsonElement element : array(root, "cameras")) {
                JsonObject cam = element.getAsJsonObject();
                cameras.add(new Camera(
                        cam.get("bone").getAsString(),
                        cam.has("fov") ? cam.get("fov").getAsFloat() : 70F,
                        optional(cam, "lookAtBone")));
            }
            Map<String, JsonObject> particles = new HashMap<>();
            for (var entry : object(root, "particles").entrySet()) {
                if (entry.getValue().isJsonObject()) {
                    particles.put(entry.getKey(), entry.getValue().getAsJsonObject());
                }
            }
            Map<String, Float> bones = new HashMap<>();
            for (var entry : object(root, "bones").entrySet()) {
                bones.put(entry.getKey(), entry.getValue().getAsFloat());
            }
            return new AnimationData(
                    Map.copyOf(clips),
                    TriggerSpec.parseList(array(root, "triggers")),
                    List.copyOf(texts),
                    List.copyOf(textNodes),
                    List.copyOf(cameras),
                    Map.copyOf(particles),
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

    private static @Nullable String optional(JsonObject object, String key) {
        return object.has(key) && !object.get(key).isJsonNull()
                ? object.get(key).getAsString()
                : null;
    }

    private static JsonObject object(JsonObject parent, String key) {
        return parent.has(key) && parent.get(key).isJsonObject() ? parent.getAsJsonObject(key) : new JsonObject();
    }

    private static JsonArray array(JsonObject parent, String key) {
        return parent.has(key) && parent.get(key).isJsonArray() ? parent.getAsJsonArray(key) : new JsonArray();
    }
}
