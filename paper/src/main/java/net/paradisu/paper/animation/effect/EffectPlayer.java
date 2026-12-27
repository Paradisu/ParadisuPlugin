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
import net.paradisu.core.animation.EffectSpec;
import org.bukkit.NamespacedKey;
import org.bukkit.Particle;
import org.bukkit.Registry;
import org.bukkit.entity.Player;
import org.joml.Vector3f;

import java.util.Collection;

/** Sends sounds and particles to chosen players. Safe off the main thread. */
public final class EffectPlayer {
    private EffectPlayer() {}

    /**
     * @param effect what to play
     * @param recipients who gets it
     * @param at the position
     */
    public static void play(EffectSpec effect, Collection<Player> recipients, double x, double y, double z) {
        if (recipients.isEmpty()) {
            return;
        }
        if (effect.type().equals("sound")) {
            Sound sound;
            try {
                sound = Sound.sound(Key.key(effect.id()), Sound.Source.BLOCK, 1F, 1F);
            } catch (InvalidKeyException e) {
                return;
            }
            recipients.forEach(player -> player.playSound(sound, x, y, z));
            return;
        }
        NamespacedKey key = NamespacedKey.fromString(effect.id());
        Particle particle = key == null ? null : Registry.PARTICLE_TYPE.get(key);
        // Particles that need extra data, such as a dust colour, cannot be described by an id alone
        if (particle == null || particle.getDataType() != Void.class) {
            return;
        }
        recipients.forEach(player -> player.spawnParticle(particle, x, y, z, 1, 0, 0, 0, 0));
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
