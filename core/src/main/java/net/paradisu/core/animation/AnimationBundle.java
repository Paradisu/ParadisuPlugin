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

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * The model bundle written by the exporter in {@code tools/animation-format}: a zip with a {@code manifest.json} and,
 * per model, {@code <name>/model.bbmodel} and {@code <name>/animation.json}.
 *
 * @param models the models by name
 */
public record AnimationBundle(Map<String, Model> models) {
    /** The only bundle format this version reads. */
    public static final int FORMAT_VERSION = 2;

    private static final Pattern NAME = Pattern.compile("[a-z0-9_.]+");
    /** Most bytes read from a bundle once unpacked. */
    private static final int MAX_UNPACKED_BYTES = 256 * 1024 * 1024;

    /**
     * One model of the bundle.
     *
     * @param name the model's name
     * @param bbmodel the Blockbench model, without effects
     * @param animationJson effects, default triggers and text displays
     * @param packHash changes when the resource pack files of the model change
     * @param dataHash changes when the files in the bundle change
     */
    public record Model(String name, byte[] bbmodel, byte[] animationJson, String packHash, String dataHash) {}

    /** A bundle without models. */
    public static AnimationBundle empty() {
        return new AnimationBundle(Map.of());
    }

    /**
     * Reads a bundle.
     *
     * @param zip the bytes of the bundle
     * @return the bundle
     * @throws IOException if it is not a bundle, has an unknown format version, or is incomplete
     */
    public static AnimationBundle read(byte[] zip) throws IOException {
        Map<String, byte[]> files = unzip(new ByteArrayInputStream(zip));
        byte[] manifestBytes = files.get("manifest.json");
        if (manifestBytes == null) {
            throw new IOException("Not a model bundle: manifest.json is missing");
        }
        try {
            JsonObject manifest = JsonParser.parseString(new String(manifestBytes, StandardCharsets.UTF_8))
                    .getAsJsonObject();
            JsonElement version = manifest.get("formatVersion");
            if (version == null || version.getAsInt() != FORMAT_VERSION) {
                throw new IOException("Unknown model bundle format " + version + ", expected " + FORMAT_VERSION);
            }
            Map<String, Model> models = new TreeMap<>();
            for (var entry : manifest.getAsJsonObject("models").entrySet()) {
                String name = entry.getKey();
                if (!NAME.matcher(name).matches()) {
                    throw new IOException("Invalid model name in bundle: " + name);
                }
                JsonObject hashes = entry.getValue().getAsJsonObject();
                models.put(
                        name,
                        new Model(
                                name,
                                require(files, name + "/model.bbmodel"),
                                require(files, name + "/animation.json"),
                                hashes.get("packHash").getAsString(),
                                hashes.get("dataHash").getAsString()));
            }
            return new AnimationBundle(Collections.unmodifiableMap(models));
        } catch (JsonParseException | IllegalStateException | NullPointerException | ClassCastException e) {
            throw new IOException("Broken model bundle manifest", e);
        }
    }

    private static byte[] require(Map<String, byte[]> files, String path) throws IOException {
        byte[] bytes = files.get(path);
        if (bytes == null) {
            throw new IOException("Broken model bundle: " + path + " is missing");
        }
        return bytes;
    }

    private static Map<String, byte[]> unzip(InputStream in) throws IOException {
        Map<String, byte[]> files = new HashMap<>();
        int remaining = MAX_UNPACKED_BYTES;
        try (ZipInputStream zip = new ZipInputStream(in)) {
            for (ZipEntry entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                byte[] bytes = zip.readNBytes(remaining + 1);
                if (bytes.length > remaining) {
                    throw new IOException("Model bundle is too large");
                }
                remaining -= bytes.length;
                files.put(entry.getName(), bytes);
            }
        }
        return files;
    }
}
