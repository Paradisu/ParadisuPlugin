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
import com.google.gson.JsonParser;
import net.paradisu.core.animation.AnimationData;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/**
 * A model as Blockbench sends it for a preview, checked against the limits which keep one artist from slowing the
 * server down.
 *
 * @param name the model's name
 * @param bbmodel the model without its effects
 * @param data its effects, triggers and texts
 * @param packHash the SHA-1 of the resource pack Blockbench serves for it
 * @param port where Blockbench serves the pack on the artist's computer
 * @param path the secret part of the pack's address
 */
public record PreviewModel(
        String slot,
        String name,
        byte[] bbmodel,
        AnimationData data,
        String packHash,
        int port,
        String path,
        @org.jetbrains.annotations.Nullable Offset offset) {
    /** Relative offset from the session's scene anchor. */
    public record Offset(double x, double y, double z, float yaw) {}

    static final int MAX_BONES = 256;
    static final int MAX_CUBES = 4096;
    static final int MAX_KEYFRAMES = 20_000;
    static final int MAX_EFFECTS_PER_SECOND = 40;
    static final int MAX_TEXTS = 16;
    static final int MAX_TIMED_TEXTS = 64;
    static final int MAX_TEXT_NODES = 32;
    static final int MAX_CAMERAS = 16;
    static final int MAX_PARTICLE_PRESETS = 32;
    public static final int MAX_PARTICLES_PER_SECOND = 400;

    private static final Pattern SLOT = Pattern.compile("[a-z0-9_-]{1,32}");
    private static final Pattern NAME = Pattern.compile("[a-z0-9_.]{1,64}");
    private static final Pattern SHA1 = Pattern.compile("[0-9a-f]{40}");
    private static final Pattern PATH = Pattern.compile("[A-Za-z0-9]{16,64}");

    /**
     * @param message a {@code model.update} message
     * @throws IllegalArgumentException with a message for the artist, if it is incomplete or over a limit
     */
    public static PreviewModel parse(JsonObject message) {
        String slot = message.has("slot") && message.get("slot").isJsonPrimitive()
                ? message.get("slot").getAsString()
                : "default";
        String name = text(message, "name");
        String model = text(message, "model");
        String animation = text(message, "data");
        String packHash = text(message, "packHash");
        String path = text(message, "path");
        int port = message.has("port") ? message.get("port").getAsInt() : 0;
        require(SLOT.matcher(slot).matches(), "Slot ids may only use a-z, 0-9, _ and -");
        require(NAME.matcher(name).matches(), "Model names may only use a-z, 0-9, _ and .");
        require(SHA1.matcher(packHash).matches(), "The pack hash is not a SHA-1");
        require(PATH.matcher(path).matches(), "The pack path is not valid");
        // Only a port is accepted, never an address, so a preview cannot point clients anywhere else
        require(port >= 1024 && port <= 65535, "The pack port is not valid");
        Offset offset = parseOffset(message);
        AnimationData data;
        try {
            data = AnimationData.parse(animation.getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new IllegalArgumentException(e.getMessage(), e);
        }
        check(model, data);
        return new PreviewModel(slot, name, model.getBytes(StandardCharsets.UTF_8), data, packHash, port, path, offset);
    }

    public static @org.jetbrains.annotations.Nullable Offset parseOffset(JsonObject message) {
        if (!message.has("offset") || !message.get("offset").isJsonArray()) {
            return null;
        }
        JsonArray arr = message.getAsJsonArray("offset");
        if (arr.size() < 3) {
            throw new IllegalArgumentException("Offset needs at least 3 numbers");
        }
        double x = arr.get(0).getAsDouble();
        double y = arr.get(1).getAsDouble();
        double z = arr.get(2).getAsDouble();
        float yaw = arr.size() >= 4 ? arr.get(3).getAsFloat() : 0F;
        require(
                Double.isFinite(x) && Double.isFinite(y) && Double.isFinite(z) && Float.isFinite(yaw),
                "Offset must be finite numbers");
        return new Offset(x, y, z, yaw);
    }

    private static void check(String model, AnimationData data) {
        JsonObject root;
        try {
            root = JsonParser.parseString(model).getAsJsonObject();
        } catch (RuntimeException e) {
            throw new IllegalArgumentException("The model is not valid JSON", e);
        }
        require(bones(array(root, "outliner"), 0) <= MAX_BONES, "Over " + MAX_BONES + " bones");
        require(array(root, "elements").size() <= MAX_CUBES, "Over " + MAX_CUBES + " cubes");
        int keyframes = 0;
        for (JsonElement animation : array(root, "animations")) {
            JsonElement animators = animation.getAsJsonObject().get("animators");
            if (animators == null) {
                continue;
            }
            for (var animator : animators.getAsJsonObject().entrySet()) {
                keyframes += array(animator.getValue().getAsJsonObject(), "keyframes")
                        .size();
            }
        }
        require(keyframes <= MAX_KEYFRAMES, "Over " + MAX_KEYFRAMES + " keyframes");
        require(data.texts().size() <= MAX_TEXTS, "Over " + MAX_TEXTS + " texts");
        require(data.textNodes().size() <= MAX_TEXT_NODES, "Over " + MAX_TEXT_NODES + " text display nodes");
        require(data.cameras().size() <= MAX_CAMERAS, "Over " + MAX_CAMERAS + " cameras");
        require(data.particles().size() <= MAX_PARTICLE_PRESETS, "Over " + MAX_PARTICLE_PRESETS + " particle presets");
        require(
                data.clips().values().stream()
                                .mapToInt(clip -> clip.texts().size())
                                .sum()
                        <= MAX_TIMED_TEXTS,
                "Over " + MAX_TIMED_TEXTS + " text keyframes");
        data.clips().forEach((clipName, clip) -> {
            for (int tick = 0; tick <= clip.lengthTicks(); tick++) {
                int inSecond = 0;
                for (int i = tick; i < tick + 20; i++) {
                    inSecond += clip.effects().at(i, false).size();
                }
                require(
                        inSecond <= MAX_EFFECTS_PER_SECOND,
                        "Animation " + clipName + " has over " + MAX_EFFECTS_PER_SECOND + " effects in a second");
                if (clip.effects().isEmpty()) {
                    break;
                }
            }
        });
    }

    /** Counts the groups of an outliner. */
    private static int bones(JsonArray outliner, int depth) {
        require(depth <= 64, "Bones are nested too deeply");
        int count = 0;
        for (JsonElement node : outliner) {
            if (node.isJsonObject()) {
                count += 1 + bones(array(node.getAsJsonObject(), "children"), depth + 1);
            }
        }
        return count;
    }

    private static JsonArray array(JsonObject parent, String key) {
        return parent.has(key) && parent.get(key).isJsonArray() ? parent.getAsJsonArray(key) : new JsonArray();
    }

    private static String text(JsonObject message, String key) {
        require(message.has(key) && message.get(key).isJsonPrimitive(), "Missing " + key);
        return message.get(key).getAsString();
    }

    private static void require(boolean condition, String message) {
        if (!condition) {
            throw new IllegalArgumentException(message);
        }
    }
}
