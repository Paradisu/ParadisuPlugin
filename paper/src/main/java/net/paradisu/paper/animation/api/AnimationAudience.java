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

import net.kyori.adventure.audience.Audience;
import net.kyori.adventure.audience.ForwardingAudience;
import org.bukkit.Bukkit;
import org.bukkit.entity.Player;

import java.util.Collection;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/** Who sees something. {@link #includes} is called from the animation thread, so it must be thread safe. */
public interface AnimationAudience extends ForwardingAudience {
    boolean includes(UUID player);

    /** The online players of the audience. Main thread only. */
    Collection<? extends Player> players();

    @Override
    default Iterable<? extends Audience> audiences() {
        return players();
    }

    /** Everyone, which lets all viewers share one playback. */
    static AnimationAudience all() {
        return Everyone.INSTANCE;
    }

    /** A fixed set of players. */
    static AnimationAudience of(Collection<? extends Player> players) {
        List<Player> members = List.copyOf(players);
        Set<UUID> ids = members.stream().map(Player::getUniqueId).collect(Collectors.toUnmodifiableSet());
        return new AnimationAudience() {
            @Override
            public boolean includes(UUID player) {
                return ids.contains(player);
            }

            @Override
            public Collection<? extends Player> players() {
                return members.stream().filter(Player::isOnline).toList();
            }
        };
    }

    /** The audience {@link #all()} returns. */
    enum Everyone implements AnimationAudience {
        INSTANCE;

        @Override
        public boolean includes(UUID player) {
            return true;
        }

        @Override
        public Collection<? extends Player> players() {
            return Bukkit.getOnlinePlayers();
        }
    }
}
