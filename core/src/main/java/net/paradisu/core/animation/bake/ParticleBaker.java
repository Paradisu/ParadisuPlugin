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

package net.paradisu.core.animation.bake;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import net.paradisu.core.animation.AnimationData;
import net.paradisu.core.animation.EffectSpec;
import net.paradisu.core.animation.pose.BakedParticleTimeline;
import org.jetbrains.annotations.Nullable;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Deterministically pre-bakes Snowstorm-style Java particle effects into tick-indexed spawn lists at model bake time.
 * Uses the exact same Mulberry32 PRNG and emitter math as {@code tools/blockbench-plugin/src/particle-sim.ts}.
 */
public final class ParticleBaker {
    private static final int MAX_SPAWNS_PER_EFFECT = 500;

    private ParticleBaker() {}

    /** Bakes all particle effects for every clip of a model. */
    public static Map<String, BakedParticleTimeline> bakeAll(AnimationData data) {
        if (data == null || data.clips().isEmpty()) {
            return Map.of();
        }
        Map<String, BakedParticleTimeline> result = new HashMap<>();
        data.clips().forEach((clipName, clip) -> {
            BakedParticleTimeline baked = bakeClip(clip, data.particles());
            if (!baked.isEmpty()) {
                result.put(clipName, baked);
            }
        });
        return Map.copyOf(result);
    }

    /** Bakes all particle keyframes of one animation clip. */
    public static BakedParticleTimeline bakeClip(AnimationData.Clip clip, Map<String, JsonObject> presets) {
        List<BakedParticleTimeline.Spawn> spawns = new ArrayList<>();
        for (EffectSpec effect : clip.effects().all()) {
            if (!"particle".equals(effect.type())) {
                continue;
            }
            if (effect.preset() != null && presets.containsKey(effect.preset())) {
                bakePreset(presets.get(effect.preset()), effect.tick(), effect.locator(), effect.audience(), spawns);
            } else {
                spawns.add(new BakedParticleTimeline.Spawn(
                        effect.tick(),
                        effect.id(),
                        0F,
                        0F,
                        0F,
                        0F,
                        0F,
                        0F,
                        0F,
                        1,
                        false,
                        effect.locator(),
                        effect.audience(),
                        null));
            }
        }
        return BakedParticleTimeline.of(spawns, clip.lengthTicks());
    }

    /** Deterministically simulates one particle preset starting at {@code startTick}. */
    public static void bakePreset(
            JsonObject preset,
            int startTick,
            @Nullable String locator,
            @Nullable String audience,
            List<BakedParticleTimeline.Spawn> out) {
        String particleId = str(preset, "particle", "minecraft:flame");
        boolean force = bool(preset, "force", false);
        int seed = intVal(preset, "seed", 1337);
        Mulberry32 rng = new Mulberry32(seed);

        JsonObject emitter = obj(preset, "emitter");
        double duration = dbl(emitter, "duration", 0);
        String rateMode = str(emitter, "rateMode", "instant");
        double count = dbl(emitter, "count", 10);
        int maxParticles = Math.min(MAX_SPAWNS_PER_EFFECT, intVal(emitter, "maxParticles", MAX_SPAWNS_PER_EFFECT));
        JsonObject shape = obj(emitter, "shape");
        String shapeType = str(shape, "type", "point");
        float[] shapeOffset = vec3(shape, "offset", 0F, 0F, 0F);
        float radius = (float) dbl(shape, "radius", 0.5);
        float[] halfExtents = vec3(shape, "halfExtents", 0.5F, 0.5F, 0.5F);
        float[] endOffset = vec3(shape, "endOffset", 0F, 1F, 0F);
        boolean surfaceOnly = bool(shape, "surfaceOnly", false);
        String plane = str(shape, "plane", "xz");

        JsonObject motion = obj(preset, "motion");
        String motionMode = str(motion, "mode", "velocity");
        String direction = str(motion, "direction", "outward");
        float[] customVec = vec3(motion, "vector", 0F, 1F, 0F);
        float speed = (float) dbl(motion, "speed", 0.1);
        float spreadDeg = (float) dbl(motion, "spread", 0);
        float gravity = (float) dbl(motion, "gravity", 0);
        float drag = (float) dbl(motion, "drag", 0);
        float orbitSpeedDeg = (float) dbl(motion, "orbitSpeed", 0);
        double particleLifetime = Math.max(0.05, dbl(motion, "particleLifetime", 1.0));
        int sampleInterval = Math.max(1, intVal(motion, "sampleIntervalTicks", 2));

        JsonObject dataObj = obj(preset, "data");
        List<GradientStop> gradient = parseGradient(dataObj);

        int durationTicks = Math.max(0, (int) Math.round(duration * 20));
        int emitted = 0;
        double accumulator = 0;

        for (int dt = 0; dt <= durationTicks && emitted < maxParticles; dt++) {
            int toEmit;
            if ("instant".equals(rateMode)) {
                toEmit = dt == 0 ? (int) Math.round(count) : 0;
            } else {
                accumulator += count / 20.0;
                toEmit = (int) Math.floor(accumulator);
                accumulator -= toEmit;
            }
            float progress = durationTicks > 0 ? dt / (float) durationTicks : 0F;
            BakedParticleTimeline.ParticleExtra extra = buildExtra(particleId, dataObj, gradient, progress);

            for (int i = 0; i < toEmit && emitted < maxParticles; i++) {
                float[] pos =
                        sampleShape(rng, shapeType, shapeOffset, radius, halfExtents, endOffset, surfaceOnly, plane);
                float[] dir = computeDirection(rng, direction, pos, shapeOffset, customVec, spreadDeg);
                if ("parametric".equals(motionMode)) {
                    int lifeTicks = Math.max(1, (int) Math.round(particleLifetime * 20));
                    float px = pos[0];
                    float py = pos[1];
                    float pz = pos[2];
                    float vx = dir[0] * speed;
                    float vy = dir[1] * speed;
                    float vz = dir[2] * speed;
                    float orbitRadPerTick = (float) Math.toRadians(orbitSpeedDeg / 20.0);
                    float gravPerTick = gravity / 400.0F;
                    for (int age = 0; age <= lifeTicks && emitted < maxParticles; age++) {
                        if (age % sampleInterval == 0) {
                            float lifeProgress = lifeTicks > 0 ? age / (float) lifeTicks : 0F;
                            BakedParticleTimeline.ParticleExtra stepExtra = gradient.isEmpty()
                                    ? extra
                                    : buildExtra(particleId, dataObj, gradient, lifeProgress);
                            out.add(new BakedParticleTimeline.Spawn(
                                    startTick + dt + age,
                                    particleId,
                                    px,
                                    py,
                                    pz,
                                    0F,
                                    0F,
                                    0F,
                                    0F,
                                    1,
                                    force,
                                    locator,
                                    audience,
                                    stepExtra));
                            emitted++;
                        }
                        px += vx;
                        py += vy;
                        pz += vz;
                        vy -= gravPerTick;
                        if (drag > 0F) {
                            float damp = Math.max(0F, 1F - drag * 0.05F);
                            vx *= damp;
                            vy *= damp;
                            vz *= damp;
                        }
                        if (orbitRadPerTick != 0F) {
                            float rx = px - shapeOffset[0];
                            float rz = pz - shapeOffset[2];
                            float cos = (float) Math.cos(orbitRadPerTick);
                            float sin = (float) Math.sin(orbitRadPerTick);
                            px = shapeOffset[0] + rx * cos - rz * sin;
                            pz = shapeOffset[2] + rx * sin + rz * cos;
                        }
                    }
                } else {
                    out.add(new BakedParticleTimeline.Spawn(
                            startTick + dt,
                            particleId,
                            pos[0],
                            pos[1],
                            pos[2],
                            dir[0],
                            dir[1],
                            dir[2],
                            speed,
                            0,
                            force,
                            locator,
                            audience,
                            extra));
                    emitted++;
                }
            }
        }
    }

    private static float[] sampleShape(
            Mulberry32 rng,
            String type,
            float[] offset,
            float radius,
            float[] halfExtents,
            float[] endOffset,
            boolean surfaceOnly,
            String plane) {
        float x = 0F;
        float y = 0F;
        float z = 0F;
        switch (type) {
            case "sphere" -> {
                double u = rng.next() * 2.0 - 1.0;
                double theta = rng.next() * Math.PI * 2.0;
                double r = surfaceOnly ? radius : radius * Math.cbrt(rng.next());
                double s = Math.sqrt(Math.max(0.0, 1.0 - u * u));
                x = (float) (r * s * Math.cos(theta));
                y = (float) (r * u);
                z = (float) (r * s * Math.sin(theta));
            }
            case "box" -> {
                x = (float) ((rng.next() * 2.0 - 1.0) * halfExtents[0]);
                y = (float) ((rng.next() * 2.0 - 1.0) * halfExtents[1]);
                z = (float) ((rng.next() * 2.0 - 1.0) * halfExtents[2]);
                if (surfaceOnly) {
                    int face = (int) Math.floor(rng.next() * 6);
                    switch (face) {
                        case 0 -> x = halfExtents[0];
                        case 1 -> x = -halfExtents[0];
                        case 2 -> y = halfExtents[1];
                        case 3 -> y = -halfExtents[1];
                        case 4 -> z = halfExtents[2];
                        default -> z = -halfExtents[2];
                    }
                }
            }
            case "disc", "ring" -> {
                double theta = rng.next() * Math.PI * 2.0;
                double r = ("ring".equals(type) || surfaceOnly) ? radius : radius * Math.sqrt(rng.next());
                float a = (float) (r * Math.cos(theta));
                float b = (float) (r * Math.sin(theta));
                switch (plane) {
                    case "xy" -> {
                        x = a;
                        y = b;
                    }
                    case "yz" -> {
                        y = a;
                        z = b;
                    }
                    default -> {
                        x = a;
                        z = b;
                    }
                }
            }
            case "line" -> {
                float t = (float) rng.next();
                x = endOffset[0] * t;
                y = endOffset[1] * t;
                z = endOffset[2] * t;
            }
            default -> {}
        }
        return new float[] {offset[0] + x, offset[1] + y, offset[2] + z};
    }

    private static float[] computeDirection(
            Mulberry32 rng, String mode, float[] pos, float[] center, float[] custom, float spreadDeg) {
        float dx;
        float dy;
        float dz;
        if ("outward".equals(mode) || "inward".equals(mode)) {
            dx = pos[0] - center[0];
            dy = pos[1] - center[1];
            dz = pos[2] - center[2];
            if ("inward".equals(mode)) {
                dx = -dx;
                dy = -dy;
                dz = -dz;
            }
            float len = (float) Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (len < 1e-5F) {
                dx = custom[0];
                dy = custom[1];
                dz = custom[2];
            } else {
                dx /= len;
                dy /= len;
                dz /= len;
            }
        } else {
            dx = custom[0];
            dy = custom[1];
            dz = custom[2];
            float len = (float) Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (len > 1e-5F) {
                dx /= len;
                dy /= len;
                dz /= len;
            }
        }
        if (spreadDeg > 0F) {
            double rad = Math.toRadians(spreadDeg);
            dx += (float) ((rng.next() * 2.0 - 1.0) * Math.sin(rad));
            dy += (float) ((rng.next() * 2.0 - 1.0) * Math.sin(rad));
            dz += (float) ((rng.next() * 2.0 - 1.0) * Math.sin(rad));
            float len = (float) Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (len > 1e-5F) {
                dx /= len;
                dy /= len;
                dz /= len;
            }
        }
        return new float[] {dx, dy, dz};
    }

    private record GradientStop(float stop, int rgb) {}

    private static List<GradientStop> parseGradient(JsonObject data) {
        if (!data.has("colorGradient") || !data.get("colorGradient").isJsonArray()) {
            return List.of();
        }
        List<GradientStop> stops = new ArrayList<>();
        for (JsonElement el : data.getAsJsonArray("colorGradient")) {
            if (!el.isJsonObject()) continue;
            JsonObject o = el.getAsJsonObject();
            stops.add(new GradientStop((float) dbl(o, "stop", 0), parseRgb(str(o, "color", "#ffffff"))));
        }
        stops.sort(Comparator.comparingDouble(GradientStop::stop));
        return stops;
    }

    private static int sampleGradient(List<GradientStop> stops, float t) {
        if (stops.size() == 1 || t <= stops.getFirst().stop())
            return stops.getFirst().rgb();
        if (t >= stops.getLast().stop()) return stops.getLast().rgb();
        for (int i = 0; i < stops.size() - 1; i++) {
            GradientStop a = stops.get(i);
            GradientStop b = stops.get(i + 1);
            if (t >= a.stop() && t <= b.stop()) {
                float f = b.stop() == a.stop() ? 0F : (t - a.stop()) / (b.stop() - a.stop());
                int r = (int) (((a.rgb() >> 16) & 0xFF) + (((b.rgb() >> 16) & 0xFF) - ((a.rgb() >> 16) & 0xFF)) * f);
                int g = (int) (((a.rgb() >> 8) & 0xFF) + (((b.rgb() >> 8) & 0xFF) - ((a.rgb() >> 8) & 0xFF)) * f);
                int bl = (int) ((a.rgb() & 0xFF) + ((b.rgb() & 0xFF) - (a.rgb() & 0xFF)) * f);
                return (r << 16) | (g << 8) | bl;
            }
        }
        return stops.getLast().rgb();
    }

    private static @Nullable BakedParticleTimeline.ParticleExtra buildExtra(
            String particleId, JsonObject data, List<GradientStop> gradient, float progress) {
        String id = particleId.startsWith("minecraft:") ? particleId.substring(10) : particleId;
        int rgb = !gradient.isEmpty() ? sampleGradient(gradient, progress) : parseRgb(str(data, "color", "#ffffff"));
        float scale = (float) dbl(data, "scale", 1.0);
        return switch (id) {
            case "dust" -> new BakedParticleTimeline.ParticleExtra.Dust(rgb, scale);
            case "dust_color_transition" ->
                new BakedParticleTimeline.ParticleExtra.DustTransition(
                        rgb, parseRgb(str(data, "toColor", "#ffffff")), scale);
            case "entity_effect", "tinted_leaves", "flash" ->
                new BakedParticleTimeline.ParticleExtra.ColorArgb(parseArgb(str(data, "color", "#ffffffff")));
            case "effect", "instant_effect" ->
                new BakedParticleTimeline.ParticleExtra.Spell(
                        parseArgb(str(data, "color", "#ffffffff")), (float) dbl(data, "power", 1.0));
            case "block", "block_marker", "falling_dust", "dust_pillar", "block_crumble" ->
                new BakedParticleTimeline.ParticleExtra.Block(str(data, "block", "minecraft:stone"));
            case "item" -> new BakedParticleTimeline.ParticleExtra.Item(str(data, "item", "minecraft:stone"));
            case "sculk_charge", "dragon_breath" ->
                new BakedParticleTimeline.ParticleExtra.FloatVal((float) dbl(data, "roll", dbl(data, "power", 0)));
            case "shriek" -> new BakedParticleTimeline.ParticleExtra.IntVal(intVal(data, "delay", 0));
            case "trail" -> {
                float[] target = vec3(data, "target", 0F, 1F, 0F);
                yield new BakedParticleTimeline.ParticleExtra.Trail(
                        target[0], target[1], target[2], rgb, intVal(data, "durationTicks", 20));
            }
            default -> null;
        };
    }

    private static int parseRgb(String hex) {
        String clean = hex.startsWith("#") ? hex.substring(1) : hex;
        if (clean.length() == 8) clean = clean.substring(2);
        try {
            return Integer.parseInt(clean, 16) & 0xFFFFFF;
        } catch (NumberFormatException e) {
            return 0xFFFFFF;
        }
    }

    private static int parseArgb(String hex) {
        String clean = hex.startsWith("#") ? hex.substring(1) : hex;
        try {
            if (clean.length() == 6) return 0xFF000000 | Integer.parseInt(clean, 16);
            return (int) Long.parseLong(clean, 16);
        } catch (NumberFormatException e) {
            return 0xFFFFFFFF;
        }
    }

    private static JsonObject obj(JsonObject parent, String key) {
        return parent.has(key) && parent.get(key).isJsonObject() ? parent.getAsJsonObject(key) : new JsonObject();
    }

    private static String str(JsonObject obj, String key, String def) {
        return obj.has(key) && obj.get(key).isJsonPrimitive() ? obj.get(key).getAsString() : def;
    }

    private static double dbl(JsonObject obj, String key, double def) {
        return obj.has(key) && obj.get(key).isJsonPrimitive() ? obj.get(key).getAsDouble() : def;
    }

    private static int intVal(JsonObject obj, String key, int def) {
        return obj.has(key) && obj.get(key).isJsonPrimitive() ? obj.get(key).getAsInt() : def;
    }

    private static boolean bool(JsonObject obj, String key, boolean def) {
        return obj.has(key) && obj.get(key).isJsonPrimitive() ? obj.get(key).getAsBoolean() : def;
    }

    private static float[] vec3(JsonObject obj, String key, float dx, float dy, float dz) {
        if (!obj.has(key) || !obj.get(key).isJsonArray()) {
            return new float[] {dx, dy, dz};
        }
        JsonArray arr = obj.getAsJsonArray(key);
        return new float[] {
            arr.size() > 0 ? arr.get(0).getAsFloat() : dx,
            arr.size() > 1 ? arr.get(1).getAsFloat() : dy,
            arr.size() > 2 ? arr.get(2).getAsFloat() : dz
        };
    }

    /** Mulberry32 deterministic PRNG matching the TypeScript simulator. */
    private static final class Mulberry32 {
        private int state;

        private Mulberry32(int seed) {
            this.state = seed;
        }

        private double next() {
            int t = (this.state += 0x6D2B79F5);
            t = (t ^ (t >>> 15)) * (t | 1);
            t ^= t + (t ^ (t >>> 7)) * (t | 61);
            long unsigned = Integer.toUnsignedLong(t ^ (t >>> 14));
            return unsigned / 4294967296.0;
        }
    }
}
