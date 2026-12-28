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

package net.paradisu.paper.animation.render;

import net.kyori.adventure.key.Key;
import net.kyori.adventure.text.minimessage.MiniMessage;
import net.paradisu.core.animation.AnimationData;
import net.paradisu.core.animation.pose.BakedModel;
import net.paradisu.core.animation.pose.Playhead;
import net.paradisu.core.animation.pose.Pose;
import net.paradisu.core.animation.pose.PoseStream;
import net.paradisu.packets.DisplayPackets;
import net.paradisu.paper.animation.api.ModelInstance;
import net.paradisu.paper.animation.api.PlayOptions;
import net.paradisu.paper.animation.api.Playback;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.entity.Player;
import org.bukkit.inventory.ItemStack;
import org.checkerframework.checker.nullness.qual.Nullable;
import org.joml.Quaternionf;
import org.joml.Vector3f;

import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * A model drawn with item displays which exist only on the viewers' clients. Each bone is one display, riding an
 * invisible one, so that moving the model is moving that one.
 */
public final class DisplayInstance implements ModelInstance {
    /** Ticks over which the client glides when the model moves or turns. */
    private static final int MOVE_TICKS = 2;

    private final String name;
    private final String namespace;
    private final float viewRange;

    private final Map<UUID, Player> viewers = new LinkedHashMap<>();
    /** Viewers who joined since the last tick, and have not been told of the glides in progress. */
    private final Map<UUID, Player> joined = new HashMap<>();
    /** The playbacks of players who see their own instead of the shared one. */
    private final Map<UUID, PoseStream> own = new HashMap<>();

    private final PoseStream shared;
    private final Quaternionf orientation = new Quaternionf();
    private Location location;
    private boolean moved;

    private final int anchor;
    /** The display/camera entity of each bone, or 0 for bones without one. */
    private int[] ids;
    /** Continuous unwrapped yaw per camera bone to prevent ±180° branch-cut jumps. */
    private float[] cameraYaw;

    private boolean[] hasCameraYaw;

    private ItemStack[] items;
    private Map<String, AnimationData.TextNode> textNodes = Map.of();
    private Map<String, AnimationData.Camera> cameras = Map.of();
    private final Map<UUID, String> attachedCameras = new HashMap<>();

    public DisplayInstance(String name, String namespace, BakedModel model, Location origin, double viewDistance) {
        this(name, namespace, model, null, origin, viewDistance);
    }

    /**
     * @param name the model's name
     * @param namespace the resource pack namespace holding its item models
     * @param model the baked model
     * @param data optional animation data (for text display node styling)
     * @param origin where it is
     * @param viewDistance how far away it is drawn, in blocks
     */
    public DisplayInstance(
            String name,
            String namespace,
            BakedModel model,
            @Nullable AnimationData data,
            Location origin,
            double viewDistance) {
        this.name = name;
        this.namespace = namespace;
        this.viewRange = (float) Math.max(1, viewDistance / 64);
        this.shared = new PoseStream(model);
        this.location = origin.clone();
        orient(this.location, new Quaternionf(), this.orientation);
        this.anchor = DisplayPackets.nextEntityId(origin.getWorld());
        indexTextNodes(data);
        indexCameras(data);
        createBones(model);
    }

    private void indexCameras(@Nullable AnimationData data) {
        if (data == null || data.cameras().isEmpty()) {
            this.cameras = Map.of();
            return;
        }
        Map<String, AnimationData.Camera> map = new HashMap<>();
        for (AnimationData.Camera cam : data.cameras()) {
            map.put(cam.bone().toLowerCase(Locale.ROOT), cam);
        }
        this.cameras = Map.copyOf(map);
    }

    private void indexTextNodes(@Nullable AnimationData data) {
        if (data == null || data.textNodes().isEmpty()) {
            this.textNodes = Map.of();
            return;
        }
        Map<String, AnimationData.TextNode> map = new HashMap<>();
        for (AnimationData.TextNode node : data.textNodes()) {
            map.put(node.bone().toLowerCase(Locale.ROOT), node);
        }
        this.textNodes = Map.copyOf(map);
    }

    private void createBones(BakedModel model) {
        List<BakedModel.Bone> bones = model.bones();
        this.ids = new int[bones.size()];
        this.cameraYaw = new float[bones.size()];
        this.hasCameraYaw = new boolean[bones.size()];
        this.items = new ItemStack[bones.size()];
        for (int i = 0; i < bones.size(); i++) {
            BakedModel.Bone bone = bones.get(i);
            if (!bone.shown()) {
                continue;
            }
            this.ids[i] = DisplayPackets.nextEntityId(this.location.getWorld());
            if (bone.kind() == BakedModel.BoneKind.ITEM) {
                ItemStack item = new ItemStack(Material.PAPER);
                Key key = Key.key(this.namespace, this.name + "/" + bone.name());
                item.editMeta(meta -> meta.setItemModel(new NamespacedKey(key.namespace(), key.value())));
                this.items[i] = item;
            }
        }
    }

    /** @return the model's current world orientation quaternion */
    public Quaternionf orientation() {
        return new Quaternionf(this.orientation);
    }

    /** Attaches a viewer's camera to the named camera bone, if present. */
    public boolean attachCamera(String cameraName, Player viewer) {
        int index = this.shared.model().bone(cameraName);
        if (index < 0
                || this.shared.model().bones().get(index).kind() != BakedModel.BoneKind.CAMERA
                || this.ids[index] == 0) {
            return false;
        }
        this.attachedCameras.put(viewer.getUniqueId(), cameraName.toLowerCase(Locale.ROOT));
        new DisplayPackets.Batch().setCamera(this.ids[index]).send(viewer);
        return true;
    }

    /** Resets a viewer's camera back to their own entity. */
    public void detachCamera(Player viewer) {
        this.attachedCameras.remove(viewer.getUniqueId());
        new DisplayPackets.Batch().resetCamera(viewer).send(viewer);
    }

    @Override
    public void show(Player viewer) {
        UUID id = viewer.getUniqueId();
        if (this.viewers.get(id) == viewer) {
            return;
        }
        this.viewers.put(id, viewer);
        this.joined.put(id, viewer);
        spawnFor(viewer);
    }

    private void spawnFor(Player viewer) {
        Location at = level(this.location);
        var batch = new DisplayPackets.Batch().spawn(this.anchor, at).positionDuration(this.anchor, MOVE_TICKS);
        List<BakedModel.Bone> bones = this.shared.model().bones();
        for (int bone = 0; bone < this.ids.length; bone++) {
            if (this.ids[bone] == 0) {
                continue;
            }
            BakedModel.Bone b = bones.get(bone);
            switch (b.kind()) {
                case ITEM ->
                    batch.spawn(this.ids[bone], at)
                            .positionDuration(this.ids[bone], MOVE_TICKS)
                            .viewRange(this.ids[bone], this.viewRange)
                            .item(this.ids[bone], this.items[bone]);
                case TEXT -> {
                    AnimationData.TextNode node = this.textNodes.get(b.name());
                    batch.spawnText(this.ids[bone], at)
                            .positionDuration(this.ids[bone], MOVE_TICKS)
                            .viewRange(this.ids[bone], this.viewRange);
                    if (node != null) {
                        batch.textStyle(
                                        this.ids[bone],
                                        node.lineWidth(),
                                        parseBackground(node.backgroundColor()),
                                        (byte) Math.clamp(node.textOpacity(), 0, 255),
                                        styleFlags(node),
                                        billboardId(node.billboard()),
                                        node.brightnessOverride())
                                .textContent(
                                        this.ids[bone],
                                        MiniMessage.miniMessage().deserialize(node.text()));
                    }
                }
                case CAMERA -> batch.spawn(this.ids[bone], at).positionDuration(this.ids[bone], MOVE_TICKS);
                case NONE -> {}
            }
        }
        add(batch, stream(viewer).snapshot());
        batch.passengers(this.anchor, passengerIds());
        batch.send(viewer);
    }

    private static int parseBackground(String bg) {
        if (bg == null || bg.equals("default")) {
            return 0x40000000;
        }
        if (bg.equals("transparent")) {
            return 0x00000000;
        }
        String clean = bg.startsWith("#") ? bg.substring(1) : bg;
        try {
            if (clean.length() == 6) {
                return 0xFF000000 | Integer.parseInt(clean, 16);
            }
            return (int) Long.parseLong(clean, 16);
        } catch (NumberFormatException e) {
            return 0x40000000;
        }
    }

    private static byte styleFlags(AnimationData.TextNode node) {
        int flags = 0;
        if (node.shadow()) flags |= 0x01;
        if (node.seeThrough()) flags |= 0x02;
        if ("default".equals(node.backgroundColor())) flags |= 0x04;
        if ("left".equalsIgnoreCase(node.alignment())) flags |= 0x08;
        else if ("right".equalsIgnoreCase(node.alignment())) flags |= 0x10;
        return (byte) flags;
    }

    private static byte billboardId(String billboard) {
        if (billboard == null) return 0;
        return switch (billboard.toLowerCase(Locale.ROOT)) {
            case "vertical" -> 1;
            case "horizontal" -> 2;
            case "center" -> 3;
            default -> 0; // fixed
        };
    }

    @Override
    public void hide(Player viewer) {
        UUID id = viewer.getUniqueId();
        this.own.remove(id);
        this.joined.remove(id);
        if (this.viewers.remove(id) != null) {
            removeFrom(viewer);
        }
    }

    @Override
    public void move(Location location, Quaternionf rotation) {
        Quaternionf turned = orient(location, rotation, new Quaternionf());
        if (!turned.equals(this.orientation, 1e-5F)) {
            this.orientation.set(turned);
            this.shared.invalidate(MOVE_TICKS);
            this.own.values().forEach(stream -> stream.invalidate(MOVE_TICKS));
        }
        this.moved |= location.getX() != this.location.getX()
                || location.getY() != this.location.getY()
                || location.getZ() != this.location.getZ();
        this.location = location.clone();
    }

    @Override
    public Playback play(String clip, PlayOptions options, @Nullable Player onlyFor) {
        if (!this.shared.model().clips().containsKey(clip)) {
            throw new IllegalArgumentException("Model " + this.name + " has no animation " + clip);
        }
        PoseStream stream = onlyFor == null
                ? this.shared
                : this.own.computeIfAbsent(onlyFor.getUniqueId(), id -> new PoseStream(this.shared.model()));
        Playhead playhead = stream.play(
                clip,
                options.startSeconds(),
                options.speed(),
                options.priority(),
                options.loop(),
                options.paused(),
                options.frames()::advanced);
        return new Playing(playhead);
    }

    /** Stops an animation, of the shared playback or of one player's own. */
    public void stop(String clip, @Nullable Player onlyFor) {
        PoseStream stream = onlyFor == null ? this.shared : this.own.get(onlyFor.getUniqueId());
        if (stream != null) {
            stream.stop(clip);
        }
    }

    /** Whether a player currently sees their own playback instead of the shared one. */
    public boolean hasOwn(Player player) {
        return this.own.containsKey(player.getUniqueId());
    }

    /** @return where an animation is for a viewer, in ticks, or -1 if they do not see it playing */
    public float position(String clip, Player viewer) {
        return stream(viewer).position(clip);
    }

    @Override
    public void swap(BakedModel model) {
        swap(model, null);
    }

    /** Continues with another baking of the model and updated text node styling. */
    public void swap(BakedModel model, @Nullable AnimationData data) {
        boolean sameBones = sameBones(this.shared.model(), model);
        indexTextNodes(data);
        indexCameras(data);
        this.shared.swap(model);
        this.own.values().forEach(stream -> stream.swap(model));
        if (!sameBones || !this.textNodes.isEmpty()) {
            this.viewers.values().forEach(this::removeFrom);
            createBones(model);
            this.viewers.values().forEach(this::spawnFor);
            this.joined.clear();
            this.attachedCameras.forEach((id, camName) -> {
                Player viewer = this.viewers.get(id);
                if (viewer != null) {
                    attachCamera(camName, viewer);
                }
            });
        } else {
            for (var entry : this.viewers.entrySet()) {
                var batch = new DisplayPackets.Batch();
                add(batch, stream(entry.getValue()).snapshot());
                if (!batch.isEmpty()) {
                    batch.send(entry.getValue());
                }
            }
        }
    }

    private static boolean sameBones(BakedModel a, BakedModel b) {
        if (a.bones().size() != b.bones().size()) {
            return false;
        }
        for (int i = 0; i < a.bones().size(); i++) {
            if (!a.bones().get(i).name().equals(b.bones().get(i).name())
                    || a.bones().get(i).shown() != b.bones().get(i).shown()
                    || a.bones().get(i).kind() != b.bones().get(i).kind()) {
                return false;
            }
        }
        return true;
    }

    @Override
    public @Nullable Vector3f locator(String bone) {
        int index = this.shared.model().bone(bone);
        if (index < 0) {
            return null;
        }
        float[] now = this.shared.current(0);
        int at = index * Pose.WORLD;
        return this.orientation.transform(new Vector3f(now[at], now[at + 1], now[at + 2]));
    }

    /**
     * @param bone bone name, or null for the model's root orientation
     * @return the world orientation of the bone (model orientation composed with the bone's animated rotation)
     */
    public Quaternionf locatorOrientation(@Nullable String bone) {
        if (bone == null) {
            return new Quaternionf(this.orientation);
        }
        int index = this.shared.model().bone(bone);
        if (index < 0) {
            return new Quaternionf(this.orientation);
        }
        float[] now = this.shared.current(0);
        int at = index * Pose.WORLD;
        return new Quaternionf(this.orientation)
                .mul(new Quaternionf(now[at + 3], now[at + 4], now[at + 5], now[at + 6]));
    }

    /** One tick of the animations: moves them on, and sends the viewers what changed. */
    public void tick() {
        // What was already gliding before this tick, for those who just started watching
        Map<UUID, List<PoseStream.Update>> missed = new HashMap<>();
        this.shared.advance();
        this.own.values().forEach(PoseStream::advance);
        this.joined.forEach((id, player) -> missed.put(id, stream(player).gliding()));
        this.joined.clear();

        var everyone = this.shared.updates();
        var common = movement();
        add(common, everyone);

        for (var entry : this.viewers.entrySet()) {
            PoseStream stream = this.own.get(entry.getKey());
            var late = missed.get(entry.getKey());
            var batch = common;
            if (stream != null || late != null) {
                batch = movement();
                if (late != null) {
                    add(batch, late);
                }
                add(batch, stream == null ? everyone : stream.updates());
            }
            if (!batch.isEmpty()) {
                batch.send(entry.getValue());
            }
        }
        this.own.entrySet().removeIf(entry -> {
            if (!entry.getValue().idle()) {
                return false;
            }
            // Back to what everyone else sees, including its glides with the next tick
            Player player = this.viewers.get(entry.getKey());
            if (player != null) {
                var batch = new DisplayPackets.Batch();
                add(batch, this.shared.snapshot());
                batch.send(player);
                this.joined.put(entry.getKey(), player);
            }
            return true;
        });
        this.moved = false;
    }

    /**
     * Sends what a jump or a new playback changed at once, instead of with the next tick. Does not move the animations
     * on.
     */
    public void flush() {
        var everyone = this.shared.updates();
        var common = movement();
        add(common, everyone);
        for (var entry : this.viewers.entrySet()) {
            PoseStream stream = this.own.get(entry.getKey());
            var batch = common;
            if (stream != null) {
                batch = movement();
                add(batch, stream.updates());
            }
            if (!batch.isEmpty()) {
                batch.send(entry.getValue());
            }
        }
        this.moved = false;
    }

    @Override
    public void close() {
        this.viewers.values().forEach(this::removeFrom);
        this.viewers.clear();
        this.joined.clear();
        this.own.clear();
    }

    private PoseStream stream(Player player) {
        return this.own.getOrDefault(player.getUniqueId(), this.shared);
    }

    private DisplayPackets.Batch movement() {
        var batch = new DisplayPackets.Batch();
        if (this.moved) {
            batch.teleport(this.anchor, level(this.location));
        }
        return batch;
    }

    private void add(DisplayPackets.Batch batch, List<PoseStream.Update> updates) {
        List<BakedModel.Bone> bones = this.shared.model().bones();
        for (var update : updates) {
            float[] pose = update.pose();
            BakedModel.Bone bone = bones.get(update.bone());
            Vector3f translation = this.orientation.transform(new Vector3f(pose[0], pose[1], pose[2]));
            Quaternionf rotation =
                    new Quaternionf(this.orientation).mul(new Quaternionf(pose[3], pose[4], pose[5], pose[6]));
            if (bone.kind() == BakedModel.BoneKind.CAMERA) {
                // Camera entities are free-floating and teleported so ClientboundSetCameraPacket interpolates eye
                // pos/rot
                Location camLoc = this.location.clone().add(translation.x, translation.y, translation.z);
                AnimationData.Camera camSpec = this.cameras.get(bone.name());
                Vector3f targetOffset =
                        camSpec != null && camSpec.lookAtBone() != null ? locator(camSpec.lookAtBone()) : null;
                Vector3f forward = targetOffset != null
                        ? new Vector3f(targetOffset).sub(translation)
                        : rotation.transform(new Vector3f(0F, 0F, -1F));
                float yaw = (float) Math.toDegrees(Math.atan2(-forward.x, forward.z));
                int bIdx = update.bone();
                if (this.hasCameraYaw[bIdx]) {
                    float prev = this.cameraYaw[bIdx];
                    float delta = ((yaw - prev + 540F) % 360F + 360F) % 360F - 180F;
                    yaw = prev + delta;
                } else {
                    this.hasCameraYaw[bIdx] = true;
                }
                this.cameraYaw[bIdx] = yaw;
                float pitch = (float) Math.toDegrees(Math.atan2(-forward.y, Math.hypot(forward.x, forward.z)));
                camLoc.setYaw(yaw);
                camLoc.setPitch(pitch);
                batch.positionDuration(this.ids[update.bone()], Math.max(0, update.ticks()));
                batch.teleport(this.ids[update.bone()], camLoc);
                continue;
            }
            batch.transform(
                    this.ids[update.bone()],
                    update.ticks(),
                    translation,
                    rotation,
                    new Vector3f(pose[7], pose[8], pose[9]));
        }
    }

    /** Passenger entity IDs (item + text displays; cameras are free-floating). */
    private int[] passengerIds() {
        List<BakedModel.Bone> bones = this.shared.model().bones();
        int[] out = new int[this.ids.length];
        int n = 0;
        for (int i = 0; i < this.ids.length; i++) {
            if (this.ids[i] != 0 && bones.get(i).kind() != BakedModel.BoneKind.CAMERA) {
                out[n++] = this.ids[i];
            }
        }
        return Arrays.copyOf(out, n);
    }

    private int[] shownIds() {
        return Arrays.stream(this.ids).filter(id -> id != 0).toArray();
    }

    private void removeFrom(Player viewer) {
        new DisplayPackets.Batch().remove(this.anchor).remove(shownIds()).send(viewer);
    }

    /** The position without a direction: the direction is part of every bone's transformation, so it can roll. */
    private static Location level(Location location) {
        Location at = location.clone();
        at.setYaw(0);
        at.setPitch(0);
        return at;
    }

    private static Quaternionf orient(Location location, Quaternionf rotation, Quaternionf dest) {
        return dest.identity()
                .rotateY((float) Math.toRadians(-location.getYaw()))
                .rotateX((float) Math.toRadians(location.getPitch()))
                .mul(rotation);
    }

    private static final class Playing implements Playback {
        private final Playhead playhead;

        private Playing(Playhead playhead) {
            this.playhead = playhead;
        }

        @Override
        public float time() {
            return this.playhead.time();
        }

        @Override
        public void seek(float seconds) {
            this.playhead.seek(seconds);
        }

        @Override
        public void pause() {
            this.playhead.pause();
        }

        @Override
        public void resume() {
            this.playhead.resume();
        }

        @Override
        public void speed(float speed) {
            this.playhead.speed(speed);
        }

        @Override
        public void stop() {
            this.playhead.stop();
        }

        @Override
        public boolean finished() {
            return this.playhead.finished();
        }
    }
}
