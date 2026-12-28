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

package net.paradisu.paper.animation.effect;

import net.kyori.adventure.key.InvalidKeyException;
import net.kyori.adventure.key.Key;
import net.kyori.adventure.sound.Sound;
import net.kyori.adventure.sound.SoundStop;
import net.paradisu.core.animation.EffectSpec;
import net.paradisu.core.animation.pose.BakedParticleTimeline;
import org.bukkit.Bukkit;
import org.bukkit.Color;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.Particle;
import org.bukkit.Registry;
import org.bukkit.block.data.BlockData;
import org.bukkit.entity.Player;
import org.bukkit.inventory.ItemStack;
import org.jetbrains.annotations.Nullable;
import org.joml.Quaternionf;
import org.joml.Vector3f;

import java.util.Collection;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ThreadLocalRandom;

/** Sends sounds and pre-baked particles to chosen players. Safe off the main thread. */
public final class EffectPlayer {
    private static final Map<String, BlockData> BLOCK_CACHE = new ConcurrentHashMap<>();

    private EffectPlayer() {}

    /**
     * Plays a sound effect to recipients.
     *
     * @return a {@link SoundStop} if {@code stopOnEnd} is enabled, otherwise null
     */
    public static @Nullable SoundStop playSound(
            EffectSpec effect, Collection<Player> recipients, double x, double y, double z) {
        if (recipients.isEmpty()) {
            return null;
        }
        EffectSpec.SoundParams params = effect.sound() != null ? effect.sound() : EffectSpec.SoundParams.DEFAULT;
        Key key;
        try {
            key = Key.key(effect.id());
        } catch (InvalidKeyException e) {
            return null;
        }
        Sound.Source source = parseSource(params.source());
        float pitch = params.pitch();
        if (params.pitchVariance() > 0F) {
            float delta = (ThreadLocalRandom.current().nextFloat() * 2F - 1F) * params.pitchVariance();
            pitch = Math.clamp(pitch + delta, 0.5F, 2.0F);
        }
        Sound.Builder builder =
                Sound.sound().type(key).source(source).volume(params.volume()).pitch(pitch);
        if (params.seed() != null) {
            builder.seed(params.seed());
        }
        Sound sound = builder.build();
        if (params.positional()) {
            recipients.forEach(player -> player.playSound(sound, x, y, z));
        } else {
            recipients.forEach(player -> player.playSound(sound, Sound.Emitter.self()));
        }
        return params.stopOnEnd() ? SoundStop.namedOnSource(key, source) : null;
    }

    /** Backwards-compatible entry point for simple sound or particle effects. */
    public static void play(EffectSpec effect, Collection<Player> recipients, double x, double y, double z) {
        if (recipients.isEmpty()) {
            return;
        }
        if (effect.type().equals("sound")) {
            playSound(effect, recipients, x, y, z);
            return;
        }
        NamespacedKey key = NamespacedKey.fromString(effect.id());
        Particle particle = key == null ? null : Registry.PARTICLE_TYPE.get(key);
        if (particle == null || particle.getDataType() != Void.class) {
            return;
        }
        recipients.forEach(player -> player.spawnParticle(particle, x, y, z, 1, 0, 0, 0, 0));
    }

    /** Sends one pre-baked particle spawn, rotating local offset and velocity by the model's orientation. */
    public static void playParticle(
            BakedParticleTimeline.Spawn spawn,
            Collection<Player> recipients,
            double originX,
            double originY,
            double originZ,
            Quaternionf orientation) {
        if (recipients.isEmpty()) {
            return;
        }
        NamespacedKey key = NamespacedKey.fromString(spawn.particleId());
        Particle particle = key == null ? null : Registry.PARTICLE_TYPE.get(key);
        if (particle == null) {
            return;
        }
        Object data = resolveData(particle, spawn.extra());
        if (particle.getDataType() != Void.class && data == null) {
            return;
        }
        Vector3f pos = orientation.transform(new Vector3f(spawn.x(), spawn.y(), spawn.z()));
        Vector3f vel = orientation.transform(new Vector3f(spawn.vx(), spawn.vy(), spawn.vz()));
        double px = originX + pos.x;
        double py = originY + pos.y;
        double pz = originZ + pos.z;
        recipients.forEach(player -> player.spawnParticle(
                particle, px, py, pz, spawn.count(), vel.x, vel.y, vel.z, spawn.speed(), data, spawn.force()));
    }

    private static @Nullable Object resolveData(
            Particle particle, @Nullable BakedParticleTimeline.ParticleExtra extra) {
        Class<?> type = particle.getDataType();
        if (type == Void.class) {
            return null;
        }
        if (extra == null) {
            return null;
        }
        if (type == Particle.DustOptions.class && extra instanceof BakedParticleTimeline.ParticleExtra.Dust d) {
            return new Particle.DustOptions(Color.fromRGB(d.rgb()), d.scale());
        }
        if (type == Particle.DustTransition.class
                && extra instanceof BakedParticleTimeline.ParticleExtra.DustTransition dt) {
            return new Particle.DustTransition(Color.fromRGB(dt.fromRgb()), Color.fromRGB(dt.toRgb()), dt.scale());
        }
        if (type == Color.class && extra instanceof BakedParticleTimeline.ParticleExtra.ColorArgb c) {
            return Color.fromARGB(c.argb());
        }
        if (type == BlockData.class && extra instanceof BakedParticleTimeline.ParticleExtra.Block b) {
            return BLOCK_CACHE.computeIfAbsent(b.blockId(), id -> {
                try {
                    return Bukkit.createBlockData(id);
                } catch (IllegalArgumentException e) {
                    return Material.STONE.createBlockData();
                }
            });
        }
        if (type == ItemStack.class && extra instanceof BakedParticleTimeline.ParticleExtra.Item item) {
            NamespacedKey k = NamespacedKey.fromString(item.itemId());
            Material mat = k == null ? null : Registry.MATERIAL.get(k);
            return new ItemStack(mat != null ? mat : Material.STONE);
        }
        if (type == Float.class && extra instanceof BakedParticleTimeline.ParticleExtra.FloatVal f) {
            return f.value();
        }
        if (type == Integer.class && extra instanceof BakedParticleTimeline.ParticleExtra.IntVal iv) {
            return iv.value();
        }
        if (type == Particle.Spell.class && extra instanceof BakedParticleTimeline.ParticleExtra.Spell sp) {
            return new Particle.Spell(Color.fromARGB(sp.argb()), sp.power());
        }
        return null;
    }

    private static Sound.Source parseSource(String raw) {
        if (raw == null || raw.isBlank()) {
            return Sound.Source.BLOCK;
        }
        return switch (raw.toLowerCase(Locale.ROOT)) {
            case "master" -> Sound.Source.MASTER;
            case "music" -> Sound.Source.MUSIC;
            case "record" -> Sound.Source.RECORD;
            case "weather" -> Sound.Source.WEATHER;
            case "hostile" -> Sound.Source.HOSTILE;
            case "neutral" -> Sound.Source.NEUTRAL;
            case "player" -> Sound.Source.PLAYER;
            case "ambient" -> Sound.Source.AMBIENT;
            case "voice" -> Sound.Source.VOICE;
            default -> Sound.Source.BLOCK;
        };
    }

    /**
     * @param offset a position relative to a model facing south
     * @param yaw the model's direction in degrees
     * @return the offset for a model facing that way
     */
    public static Vector3f rotate(Vector3f offset, float yaw) {
        return new Vector3f(offset).rotateY((float) Math.toRadians(-yaw));
    }
}
