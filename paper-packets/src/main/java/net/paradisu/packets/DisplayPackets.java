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

package net.paradisu.packets;

import io.netty.buffer.Unpooled;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.protocol.Packet;
import net.minecraft.network.protocol.game.ClientGamePacketListener;
import net.minecraft.network.protocol.game.ClientboundAddEntityPacket;
import net.minecraft.network.protocol.game.ClientboundBundlePacket;
import net.minecraft.network.protocol.game.ClientboundRemoveEntitiesPacket;
import net.minecraft.network.protocol.game.ClientboundSetEntityDataPacket;
import net.minecraft.network.protocol.game.ClientboundSetPassengersPacket;
import net.minecraft.network.protocol.game.ClientboundTeleportEntityPacket;
import net.minecraft.network.syncher.EntityDataAccessor;
import net.minecraft.network.syncher.SynchedEntityData;
import net.minecraft.world.entity.Display;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.PositionMoveRotation;
import net.minecraft.world.item.ItemDisplayContext;
import net.minecraft.world.phys.Vec3;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.craftbukkit.entity.CraftPlayer;
import org.bukkit.craftbukkit.inventory.CraftItemStack;
import org.bukkit.entity.Player;
import org.bukkit.inventory.ItemStack;
import org.joml.Quaternionf;
import org.joml.Vector3f;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

/**
 * Item displays which exist only on clients: they are never entities of a world. Everything here builds packets, so it
 * may be called from any thread.
 */
public final class DisplayPackets {
    /** The most packets the client accepts in one bundle. */
    private static final int BUNDLE_LIMIT = 4096;

    private static final EntityDataAccessor<Integer> INTERPOLATION_START =
            accessor(Display.class, "DATA_TRANSFORMATION_INTERPOLATION_START_DELTA_TICKS_ID");
    private static final EntityDataAccessor<Integer> INTERPOLATION_DURATION =
            accessor(Display.class, "DATA_TRANSFORMATION_INTERPOLATION_DURATION_ID");
    private static final EntityDataAccessor<Integer> POSITION_DURATION =
            accessor(Display.class, "DATA_POS_ROT_INTERPOLATION_DURATION_ID");
    private static final EntityDataAccessor<org.joml.Vector3fc> TRANSLATION =
            accessor(Display.class, "DATA_TRANSLATION_ID");
    private static final EntityDataAccessor<org.joml.Vector3fc> SCALE = accessor(Display.class, "DATA_SCALE_ID");
    private static final EntityDataAccessor<org.joml.Quaternionfc> ROTATION =
            accessor(Display.class, "DATA_LEFT_ROTATION_ID");
    private static final EntityDataAccessor<net.minecraft.world.item.ItemStack> ITEM =
            accessor(Display.ItemDisplay.class, "DATA_ITEM_STACK_ID");

    private static final EntityDataAccessor<Byte> ITEM_CONTEXT =
            accessor(Display.ItemDisplay.class, "DATA_ITEM_DISPLAY_ID");
    private static final EntityDataAccessor<Float> VIEW_RANGE = accessor(Display.class, "DATA_VIEW_RANGE_ID");

    private DisplayPackets() {}

    /** Builds one of every packet, sending none, so that an unsupported version fails here and at once. */
    public static void probe() {
        Location nowhere = new Location(null, 0, 0, 0);
        new Batch()
                .spawn(0, nowhere)
                .item(0, new ItemStack(Material.PAPER))
                .positionDuration(0, 1)
                .viewRange(0, 1)
                .transform(0, 1, new Vector3f(), new Quaternionf(), new Vector3f())
                .teleport(0, nowhere)
                .passengers(0, 1)
                .remove(0);
    }

    /** @return an entity id no real entity of the world will get */
    @SuppressWarnings("deprecation")
    public static int nextEntityId(World world) {
        return Bukkit.getUnsafe().nextEntityId(world);
    }

    /** @return the accessor, which Minecraft keeps private. Fails at once if a version renames it */
    @SuppressWarnings("unchecked")
    private static <T> EntityDataAccessor<T> accessor(Class<?> owner, String name) {
        try {
            Field field = owner.getDeclaredField(name);
            field.setAccessible(true);
            return (EntityDataAccessor<T>) field.get(null);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("This Minecraft version has no " + owner.getSimpleName() + "." + name, e);
        }
    }

    /** Packets which arrive together, in the order they were added. Not thread-safe. */
    public static final class Batch {
        private final List<Packet<? super ClientGamePacketListener>> packets = new ArrayList<>();

        /** Creates an item display, showing nothing yet. */
        public Batch spawn(int id, Location at) {
            this.packets.add(new ClientboundAddEntityPacket(
                    id,
                    UUID.randomUUID(),
                    at.getX(),
                    at.getY(),
                    at.getZ(),
                    at.getPitch(),
                    at.getYaw(),
                    EntityTypes.ITEM_DISPLAY,
                    0,
                    Vec3.ZERO,
                    at.getYaw()));
            return this;
        }

        /** Sets the item shown, drawn as in an item frame, which is what model items are made for. */
        public Batch item(int id, ItemStack item) {
            return data(
                    id,
                    List.of(
                            value(ITEM, CraftItemStack.asNMSCopy(item)),
                            value(ITEM_CONTEXT, ItemDisplayContext.FIXED.getId())));
        }

        /** Sets how far away it is drawn, in multiples of 64 blocks. */
        public Batch viewRange(int id, float range) {
            return data(id, List.of(value(VIEW_RANGE, range)));
        }

        /** Sets over how many ticks the client glides to a new position. */
        public Batch positionDuration(int id, int ticks) {
            return data(id, List.of(value(POSITION_DURATION, ticks)));
        }

        /** Moves the shown item, relative to the entity, gliding there over a number of ticks. */
        public Batch transform(int id, int ticks, Vector3f translation, Quaternionf rotation, Vector3f scale) {
            return data(
                    id,
                    List.of(
                            // Sent every time: it is what makes the client start gliding
                            value(INTERPOLATION_START, 0),
                            value(INTERPOLATION_DURATION, ticks),
                            value(TRANSLATION, new Vector3f(translation)),
                            value(ROTATION, new Quaternionf(rotation)),
                            value(SCALE, new Vector3f(scale))));
        }

        /** Moves and turns the entity itself. */
        public Batch teleport(int id, Location to) {
            var position = new PositionMoveRotation(
                    new Vec3(to.getX(), to.getY(), to.getZ()), Vec3.ZERO, to.getYaw(), to.getPitch());
            this.packets.add(ClientboundTeleportEntityPacket.teleport(id, position, Set.of(), false));
            return this;
        }

        /** Makes entities ride another, which then moves them all. */
        public Batch passengers(int vehicle, int... passengers) {
            FriendlyByteBuf buffer = new FriendlyByteBuf(Unpooled.buffer());
            try {
                buffer.writeVarInt(vehicle);
                buffer.writeVarIntArray(passengers);
                this.packets.add(ClientboundSetPassengersPacket.STREAM_CODEC.decode(buffer));
            } finally {
                buffer.release();
            }
            return this;
        }

        /** Takes entities away. */
        public Batch remove(int... ids) {
            this.packets.add(new ClientboundRemoveEntitiesPacket(ids));
            return this;
        }

        public boolean isEmpty() {
            return this.packets.isEmpty();
        }

        /** Sends everything to a player. The batch can be sent to any number of players. */
        public void send(Player player) {
            var connection = ((CraftPlayer) player).getHandle().connection;
            for (int from = 0; from < this.packets.size(); from += BUNDLE_LIMIT) {
                var part = this.packets.subList(from, Math.min(from + BUNDLE_LIMIT, this.packets.size()));
                connection.send(new ClientboundBundlePacket(List.copyOf(part)));
            }
        }

        private Batch data(int id, List<SynchedEntityData.DataValue<?>> values) {
            this.packets.add(new ClientboundSetEntityDataPacket(id, values));
            return this;
        }

        private static <T> SynchedEntityData.DataValue<T> value(EntityDataAccessor<T> accessor, T value) {
            return SynchedEntityData.DataValue.create(accessor, value);
        }
    }
}
