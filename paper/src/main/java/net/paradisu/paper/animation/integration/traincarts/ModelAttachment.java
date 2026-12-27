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

package net.paradisu.paper.animation.integration.traincarts;

import com.bergerkiller.bukkit.common.config.ConfigurationNode;
import com.bergerkiller.bukkit.common.math.Matrix4x4;
import com.bergerkiller.bukkit.common.math.Quaternion;
import com.bergerkiller.bukkit.tc.attachments.control.CartAttachment;
import net.paradisu.paper.animation.AnimationService;
import net.paradisu.paper.animation.api.AnimatedInstance;
import net.paradisu.paper.animation.api.AnimationAudience;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.entity.Player;
import org.bukkit.util.Vector;
import org.jetbrains.annotations.Nullable;
import org.joml.Quaternionf;

import java.util.Collection;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * An animated model on a cart. It follows the attachment's place and rotation, roll included, every tick, and is seen
 * by those TrainCarts shows the cart to. The model has its own triggers, as a placed one does.
 */
final class ModelAttachment extends CartAttachment {
    /** Ticks between attempts to spawn a model which is not loaded (yet). */
    private static final int RETRY_TICKS = 20;

    /** TrainCarts' viewers, readable by the animation thread. */
    private static final class Viewers implements AnimationAudience {
        private final Set<UUID> ids = ConcurrentHashMap.newKeySet();

        @Override
        public boolean includes(UUID player) {
            return this.ids.contains(player);
        }

        @Override
        public Collection<? extends Player> players() {
            return this.ids.stream()
                    .map(Bukkit::getPlayer)
                    .filter(Objects::nonNull)
                    .toList();
        }
    }

    private final ModelAttachmentType type;
    private final Viewers viewers = new Viewers();
    private String model = "";
    private @Nullable AnimatedInstance instance;
    private int retryIn;

    ModelAttachment(ModelAttachmentType type) {
        this.type = type;
    }

    @Override
    public void onLoad(ConfigurationNode config) {
        super.onLoad(config);
        String wanted = config.get(ModelAttachmentType.MODEL, "");
        if (!wanted.equals(this.model)) {
            despawn();
            this.model = wanted;
            this.retryIn = 0;
        }
    }

    /** Runs on the main thread, after the cart's attachments have been positioned for this tick. */
    @Override
    public void onTick() {
        AnimationService animations = this.type.animations();
        if (animations == null || this.model.isEmpty() || !hasController()) {
            return;
        }
        Matrix4x4 transform = getTransform();
        Vector position = transform.toVector();
        Location at =
                new Location(getMember().getEntity().getWorld(), position.getX(), position.getY(), position.getZ());
        Quaternion rotation = transform.getRotation();
        if (this.instance == null) {
            if (this.retryIn-- > 0) {
                return;
            }
            this.instance = animations.spawn(this.model, at, this.viewers).orElse(null);
            if (this.instance == null) {
                this.retryIn = RETRY_TICKS;
                return;
            }
        }
        animations.move(
                this.instance,
                at,
                new Quaternionf((float) rotation.getX(), (float) rotation.getY(), (float) rotation.getZ(), (float)
                                rotation.getW())
                        .normalize());
    }

    @Override
    public void onDetached() {
        despawn();
    }

    @Override
    public void onMove(boolean absolute) {
        // Moved in onTick, which runs every tick
    }

    @Override
    public void makeVisible(Player viewer) {
        this.viewers.ids.add(viewer.getUniqueId());
    }

    @Override
    public void makeHidden(Player viewer) {
        this.viewers.ids.remove(viewer.getUniqueId());
    }

    private void despawn() {
        if (this.instance != null) {
            this.instance.remove();
            this.instance = null;
        }
    }
}
