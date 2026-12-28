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

package net.paradisu.paper.animation.preview;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;
import net.paradisu.core.animation.preview.PreviewModel;
import net.paradisu.core.animation.preview.PreviewSessions;
import net.paradisu.core.animation.preview.PreviewState;
import net.paradisu.core.animation.preview.RateBudget;
import net.paradisu.core.utils.ExponentialBackoffLimiter;
import net.paradisu.paper.ParadisuPaper;
import net.paradisu.paper.animation.AnimationService;
import net.paradisu.paper.animation.ModelCatalog;
import net.paradisu.paper.animation.api.AnimatedInstance;
import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.HandlerList;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.event.player.PlayerResourcePackStatusEvent;
import org.bukkit.scheduler.BukkitTask;
import org.bukkit.util.Vector;
import org.java_websocket.WebSocket;
import org.java_websocket.drafts.Draft_6455;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.server.WebSocketServer;
import org.jetbrains.annotations.Nullable;

import java.net.InetSocketAddress;
import java.time.Duration;
import java.time.InstantSource;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Lets the Blockbench plugin show models to the artist who paired with it, over a WebSocket. Previews are only ever
 * sent to that player, and never enter the catalog. Everything runs on the main thread, except the socket callbacks and
 * {@code preview.state}, which goes from the socket's thread straight to the animation thread so that scrubbing is
 * immediate.
 */
public class PreviewServer implements Listener, AutoCloseable {
    public static final String PERMISSION = "paradisu.animation.preview";
    public static final String PLACE_PERMISSION = "paradisu.animation.preview.place";
    private static final int PROTOCOL = 3;
    private static final int STATES_PER_SECOND = 40;
    private static final int MAX_MESSAGE_BYTES = 8 * 1024 * 1024;
    private static final int MAX_CONNECTIONS = 32;
    private static final int MAX_SESSIONS = 8;
    private static final int MAX_SLOTS = 8;
    private static final long PERMISSION_CHECK_TICKS = 100;
    private static final long PAIRING_TIMEOUT_TICKS = 30 * 20;

    private record Settings(boolean enabled, String bind, int port) {}

    /** What the socket's thread needs to know about a connection. */
    private static final class Connection {
        /** Null until paired. */
        private volatile @Nullable Preview preview;
        /** The number of the newest state per slot. Socket thread only. */
        private final Map<String, Long> seqBySlot = new HashMap<>();
    }

    /** One previewed model slot inside a session. */
    private static final class PreviewSlot {
        private final String slotId;
        private boolean busy;
        private ModelCatalog.@Nullable Entry entry;
        private @Nullable PreviewModel model;
        private ModelCatalog.@Nullable Entry shown;
        private volatile @Nullable AnimatedInstance instance;
        private @Nullable Location location;
        private PreviewModel.@Nullable Offset offset;
        private @Nullable String loadedPack;
        private @Nullable String sentPack;
        private @Nullable JsonObject waiting;

        private PreviewSlot(String slotId) {
            this.slotId = slotId;
        }

        private UUID packId(String sessionId) {
            return UUID.nameUUIDFromBytes(("paradisu-preview:" + sessionId + ":" + this.slotId).getBytes());
        }
    }

    /** What one session is showing (up to {@link #MAX_SLOTS} concurrent models). */
    private static final class Preview {
        private final PreviewSessions.Session session;
        private WebSocket socket;
        private final RateBudget states = new RateBudget(STATES_PER_SECOND, System::nanoTime);
        private final Map<String, PreviewSlot> slots = new ConcurrentHashMap<>();
        private @Nullable Location sceneOrigin;

        private Preview(PreviewSessions.Session session, WebSocket socket) {
            this.session = session;
            this.socket = socket;
        }
    }

    private final ParadisuPaper paradisu;
    private final AnimationService animations;
    private final PreviewSessions sessions = new PreviewSessions(InstantSource.system(), MAX_SESSIONS);
    private final ExponentialBackoffLimiter<String> pairingLimiter =
            new ExponentialBackoffLimiter<>(new ExponentialBackoffLimiter.Settings(
                    5, Duration.ofSeconds(30), Duration.ofSeconds(30), Duration.ofMinutes(10), Duration.ofMinutes(10)));
    /** By session id. */
    private final Map<String, Preview> previews = new HashMap<>();

    private Settings settings;
    private Server server;
    private BukkitTask permissionTask;

    public PreviewServer(ParadisuPaper paradisu, AnimationService animations) {
        this.paradisu = paradisu;
        this.animations = animations;
    }

    /** Starts listening, if previews are enabled. */
    public void start() {
        this.settings = settings();
        if (!this.settings.enabled()) {
            return;
        }
        this.server = new Server(new InetSocketAddress(this.settings.bind(), this.settings.port()));
        this.server.start();
        Bukkit.getPluginManager().registerEvents(this, this.paradisu);
        this.permissionTask = Bukkit.getScheduler()
                .runTaskTimer(this.paradisu, this::revoke, PERMISSION_CHECK_TICKS, PERMISSION_CHECK_TICKS);
    }

    /** Restarts if the settings changed. */
    public void reload() {
        if (!settings().equals(this.settings)) {
            close();
            start();
        }
    }

    public boolean running() {
        return this.server != null;
    }

    /** A code the player can pair Blockbench with. */
    public String createCode(Player player) {
        return this.sessions.createCode(player.getUniqueId());
    }

    @Override
    public void close() {
        if (this.server == null) {
            return;
        }
        this.permissionTask.cancel();
        HandlerList.unregisterAll(this);
        List.copyOf(this.previews.values()).forEach(this::end);
        this.previews.clear();
        try {
            this.server.stop(1000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        this.server = null;
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent event) {
        this.previews.values().stream()
                .filter(p -> p.session.player().equals(event.getPlayer().getUniqueId()))
                .forEach(this::end);
    }

    @EventHandler
    public void onPackStatus(PlayerResourcePackStatusEvent event) {
        Preview matchedPreview = null;
        PreviewSlot matchedSlot = null;
        for (Preview preview : this.previews.values()) {
            for (PreviewSlot slot : preview.slots.values()) {
                if (slot.packId(preview.session.id()).equals(event.getID())) {
                    matchedPreview = preview;
                    matchedSlot = slot;
                    break;
                }
            }
            if (matchedSlot != null) {
                break;
            }
        }
        if (matchedPreview == null || matchedSlot == null || matchedSlot.waiting == null) {
            return;
        }
        switch (event.getStatus()) {
            case ACCEPTED, DOWNLOADED -> {}
            case SUCCESSFULLY_LOADED -> {
                matchedSlot.loadedPack = matchedSlot.sentPack;
                packStatus(matchedPreview, matchedSlot.slotId, "loaded");
                show(matchedPreview, matchedSlot, event.getPlayer());
            }
            default -> {
                JsonObject request = matchedSlot.waiting;
                matchedSlot.waiting = null;
                matchedSlot.busy = false;
                matchedSlot.sentPack = null;
                error(matchedPreview.socket, request, "The client did not load the pack: " + event.getStatus());
            }
        }
    }

    private Settings settings() {
        var config = this.paradisu.paradisuConfig().animations().preview();
        return new Settings(config.enabled(), config.bind(), config.port());
    }

    private void revoke() {
        this.sessions
                .revoke(id -> {
                    Player player = Bukkit.getPlayer(id);
                    return player != null && !player.hasPermission(PERMISSION);
                })
                .forEach(session -> {
                    Preview preview = this.previews.remove(session.id());
                    if (preview != null) {
                        end(preview);
                        preview.socket.close(1008, "Permission removed");
                    }
                });
    }

    /** Takes all models and packs away from the player. The session stays. */
    private void end(Preview preview) {
        Player player = Bukkit.getPlayer(preview.session.player());
        for (PreviewSlot slot : List.copyOf(preview.slots.values())) {
            endSlot(preview, slot, player);
        }
        preview.slots.clear();
        preview.sceneOrigin = null;
    }

    private void endSlot(Preview preview, PreviewSlot slot, @Nullable Player player) {
        if (slot.instance != null) {
            slot.instance.remove();
            slot.instance = null;
        }
        slot.shown = null;
        if (player != null && slot.sentPack != null) {
            player.removeResourcePack(slot.packId(preview.session.id()));
        }
        slot.sentPack = null;
        slot.loadedPack = null;
        slot.waiting = null;
        slot.busy = false;
    }

    private void handle(WebSocket socket, JsonObject message) {
        String type = message.get("type").getAsString();
        if (message.get("v").getAsInt() != PROTOCOL) {
            error(socket, message, "This server speaks preview protocol " + PROTOCOL + ", update the plugin");
            return;
        }
        switch (type) {
            case "hello" -> {
                JsonObject reply = new JsonObject();
                reply.addProperty("maxSlots", MAX_SLOTS);
                ok(socket, message, reply);
            }
            case "pair" -> pair(socket, message);
            case "resume" ->
                this.sessions
                        .resume(message.get("session").getAsString())
                        .ifPresentOrElse(
                                session -> attach(socket, message, session),
                                () -> error(socket, message, "The session has ended, pair again"));
            default -> command(socket, message, type);
        }
    }

    private void pair(WebSocket socket, JsonObject message) {
        String address = socket.getRemoteSocketAddress().getAddress().getHostAddress();
        ExponentialBackoffLimiter.Result limit = this.pairingLimiter.tryAcquire(address);
        if (!limit.allowed()) {
            error(socket, message, "Too many attempts, wait " + limit.retryAfterSeconds() + " seconds");
            return;
        }
        this.sessions
                .redeem(message.get("code").getAsString())
                .ifPresentOrElse(
                        session -> attach(socket, message, session),
                        () -> error(socket, message, "That code is wrong or has expired"));
    }

    private void attach(WebSocket socket, JsonObject message, PreviewSessions.Session session) {
        Player player = Bukkit.getPlayer(session.player());
        if (player == null || !player.hasPermission(PERMISSION)) {
            error(socket, message, "Join the server, with permission to preview, first");
            return;
        }
        // A new session of a player replaces their old one
        this.previews.values().removeIf(old -> {
            boolean stale = old.session.player().equals(session.player())
                    && !old.session.id().equals(session.id());
            if (stale) {
                end(old);
                old.socket.close(1008, "Paired again");
            }
            return stale;
        });
        Preview preview = this.previews.computeIfAbsent(session.id(), id -> new Preview(session, socket));
        if (preview.socket != socket) {
            end(preview);
            connection(preview.socket).preview = null;
            preview.socket.close(1000, "Connected again");
            preview.socket = socket;
        }
        connection(socket).preview = preview;
        JsonObject reply = new JsonObject();
        reply.addProperty("session", session.token());
        reply.addProperty("sessionId", session.id());
        reply.addProperty("player", player.getName());
        ok(socket, message, reply);
    }

    /** A message which needs a session. */
    private void command(WebSocket socket, JsonObject message, String type) {
        Preview preview = connection(socket).preview;
        if (preview == null
                || this.previews.get(preview.session.id()) != preview
                || preview.socket != socket
                || this.sessions.resume(preview.session.token()).isEmpty()) {
            error(socket, message, "Pair first");
            return;
        }
        Player player = Bukkit.getPlayer(preview.session.player());
        if (player == null || !player.hasPermission(PERMISSION)) {
            error(socket, message, "Join the server, with permission to preview, first");
            return;
        }
        switch (type) {
            case "model.update" -> update(preview, message, player);
            case "preview.move" -> move(preview, message, player);
            case "preview.remove" -> remove(preview, message, player);
            case "preview.camera" -> camera(preview, message, player);
            case "preview.place" -> place(preview, message, player);
            default -> error(socket, message, "Unknown message " + type);
        }
    }

    private void move(Preview preview, JsonObject message, Player player) {
        String slotId = message.has("slot") && message.get("slot").isJsonPrimitive()
                ? message.get("slot").getAsString()
                : null;
        PreviewModel.Offset offset;
        try {
            offset = PreviewModel.parseOffset(message);
        } catch (IllegalArgumentException e) {
            error(preview.socket, message, e.getMessage());
            return;
        }
        if (slotId == null) {
            // Move shared scene origin and reposition all active slots
            preview.sceneOrigin = inFrontOf(player);
            for (PreviewSlot slot : preview.slots.values()) {
                if (slot.instance == null || slot.busy || slot.shown == null) {
                    continue;
                }
                slot.location = applyOffset(preview.sceneOrigin, slot.offset);
                slot.instance.remove();
                slot.instance = this.animations.preview(slot.shown, slot.location, player);
            }
            ok(preview.socket, message, new JsonObject());
            return;
        }
        PreviewSlot slot = preview.slots.get(slotId);
        if (slot == null || slot.instance == null || slot.busy || slot.shown == null) {
            error(preview.socket, message, "There is no preview to move");
            return;
        }
        if (offset != null) {
            slot.offset = offset;
            if (preview.sceneOrigin == null || !preview.sceneOrigin.getWorld().equals(player.getWorld())) {
                preview.sceneOrigin = inFrontOf(player);
            }
            slot.location = applyOffset(preview.sceneOrigin, offset);
        } else {
            slot.offset = null;
            slot.location = inFrontOf(player);
        }
        slot.instance.remove();
        slot.instance = this.animations.preview(slot.shown, slot.location, player);
        ok(preview.socket, message, new JsonObject());
    }

    private void remove(Preview preview, JsonObject message, Player player) {
        boolean all = message.has("all") && message.get("all").getAsBoolean();
        if (all) {
            end(preview);
            ok(preview.socket, message, new JsonObject());
            return;
        }
        String slotId = message.has("slot") && message.get("slot").isJsonPrimitive()
                ? message.get("slot").getAsString()
                : "default";
        PreviewSlot slot = preview.slots.remove(slotId);
        if (slot != null) {
            endSlot(preview, slot, player);
        }
        ok(preview.socket, message, new JsonObject());
    }

    private void camera(Preview preview, JsonObject message, Player player) {
        String camera = message.has("camera") && message.get("camera").isJsonPrimitive()
                ? message.get("camera").getAsString().trim()
                : "";
        if (camera.isEmpty()) {
            this.animations.detachCamera(player);
            ok(preview.socket, message, new JsonObject());
            return;
        }
        String slotId = message.has("slot") && message.get("slot").isJsonPrimitive()
                ? message.get("slot").getAsString()
                : "default";
        PreviewSlot slot = preview.slots.get(slotId);
        if (slot == null || slot.instance == null) {
            error(preview.socket, message, "There is no preview in slot " + slotId);
            return;
        }
        this.animations.attachCamera(slot.instance, camera, player);
        ok(preview.socket, message, new JsonObject());
    }

    private void update(Preview preview, JsonObject message, Player player) {
        PreviewModel model;
        try {
            model = PreviewModel.parse(message);
        } catch (IllegalArgumentException e) {
            error(preview.socket, message, e.getMessage());
            return;
        }
        if (!preview.slots.containsKey(model.slot()) && preview.slots.size() >= MAX_SLOTS) {
            error(preview.socket, message, "At most " + MAX_SLOTS + " models may be previewed at once");
            return;
        }
        PreviewSlot slot = preview.slots.computeIfAbsent(model.slot(), PreviewSlot::new);
        if (slot.busy) {
            error(preview.socket, message, "Still working on the last preview");
            return;
        }
        slot.busy = true;
        slot.offset = model.offset();
        WebSocket socket = preview.socket;
        String namespace = "paradisu_preview_" + preview.session.id() + "_" + slot.slotId;
        this.animations
                .compilePreview(model, namespace, slot.model, slot.entry)
                .whenComplete((entry, failure) -> onMainThread(() -> {
                    if (this.previews.get(preview.session.id()) != preview
                            || preview.socket != socket
                            || preview.slots.get(slot.slotId) != slot) {
                        return;
                    }
                    Player online = Bukkit.getPlayer(preview.session.player());
                    if (failure != null || online == null) {
                        slot.busy = false;
                        Throwable cause = failure == null ? null : failure.getCause();
                        error(socket, message, cause == null ? "You left the server" : cause.getMessage());
                        if (failure != null) {
                            this.paradisu.logger().warn("Could not compile a preview", failure);
                        }
                        return;
                    }
                    slot.entry = entry;
                    slot.model = model;
                    slot.waiting = message;
                    if (model.packHash().equals(slot.loadedPack)) {
                        show(preview, slot, online);
                        return;
                    }
                    slot.sentPack = model.packHash();
                    packStatus(preview, slot.slotId, "loading");
                    online.addResourcePack(
                            slot.packId(preview.session.id()),
                            "http://127.0.0.1:" + model.port() + "/" + model.path() + "/" + model.packHash() + ".zip",
                            HexFormat.of().parseHex(model.packHash()),
                            (String) null,
                            false);
                }));
    }

    private void show(Preview preview, PreviewSlot slot, Player player) {
        if (preview.sceneOrigin == null || !preview.sceneOrigin.getWorld().equals(player.getWorld())) {
            preview.sceneOrigin = inFrontOf(player);
        }
        boolean sameWorld = slot.location != null && slot.location.getWorld().equals(player.getWorld());
        if (slot.instance != null
                && sameWorld
                && slot.shown != null
                && slot.shown.packHash().equals(slot.entry.packHash())
                && slot.shown.name().equals(slot.entry.name())) {
            this.animations.swap(slot.instance, slot.entry);
        } else {
            if (slot.instance != null) {
                slot.instance.remove();
            }
            if (!sameWorld || slot.offset != null) {
                slot.location = slot.offset != null ? applyOffset(preview.sceneOrigin, slot.offset) : inFrontOf(player);
            }
            slot.instance = this.animations.preview(slot.entry, slot.location, player);
        }
        slot.shown = slot.entry;
        JsonObject request = slot.waiting;
        slot.waiting = null;
        slot.busy = false;
        JsonObject reply = new JsonObject();
        reply.addProperty("slot", slot.slotId);
        JsonArray clips = new JsonArray();
        slot.entry.model().clips().keySet().stream().sorted().forEach(clips::add);
        reply.add("clips", clips);
        JsonArray cameras = new JsonArray();
        slot.entry.data().cameras().forEach(c -> cameras.add(c.bone()));
        reply.add("cameras", cameras);
        ok(preview.socket, request, reply);
    }

    private static Location applyOffset(Location origin, PreviewModel.@Nullable Offset offset) {
        Location at = origin.clone();
        if (offset != null) {
            at.add(offset.x(), offset.y(), offset.z());
            at.setYaw(at.getYaw() + offset.yaw());
        }
        return at;
    }

    /** Saves a placement of the live model of the same name where the artist stands. */
    private void place(Preview preview, JsonObject message, Player player) {
        if (!player.hasPermission(PLACE_PERMISSION)) {
            error(preview.socket, message, "You may not place models");
            return;
        }
        String model = message.get("model").getAsString();
        if (!this.animations.modelNames().contains(model)) {
            error(preview.socket, message, "Only released models can be placed: there is no live model " + model);
            return;
        }
        WebSocket socket = preview.socket;
        this.paradisu
                .animationPlacements()
                .create(message.get("name").getAsString(), model, player.getLocation())
                .thenAccept(result -> {
                    if (result == AnimationService.Result.OK) {
                        ok(socket, message, new JsonObject());
                    } else {
                        error(socket, message, "Could not place it: " + result);
                    }
                });
    }

    private static Location inFrontOf(Player player) {
        Location at = player.getLocation();
        Vector ahead = at.getDirection().setY(0);
        if (ahead.lengthSquared() > 0) {
            at.add(ahead.normalize().multiply(3));
        }
        // Facing the artist
        at.setYaw(at.getYaw() + 180);
        at.setPitch(0);
        return at;
    }

    private void packStatus(Preview preview, String slotId, String status) {
        JsonObject message = new JsonObject();
        message.addProperty("v", PROTOCOL);
        message.addProperty("type", "pack.status");
        message.addProperty("slot", slotId);
        message.addProperty("status", status);
        send(preview.socket, message);
    }

    private static void ok(WebSocket socket, JsonObject request, JsonObject reply) {
        answer(socket, request, "ok", reply);
    }

    private static void error(WebSocket socket, @Nullable JsonObject request, String text) {
        JsonObject reply = new JsonObject();
        reply.addProperty("message", text);
        answer(socket, request, "error", reply);
    }

    private static void answer(WebSocket socket, @Nullable JsonObject request, String type, JsonObject reply) {
        reply.addProperty("v", PROTOCOL);
        reply.addProperty("type", type);
        if (request != null && request.has("id")) {
            reply.add("id", request.get("id"));
        }
        send(socket, reply);
    }

    private static void send(WebSocket socket, JsonObject message) {
        if (socket.isOpen()) {
            socket.send(message.toString());
        }
    }

    /** A {@code preview.state} or {@code preview.sync} message, on the socket's thread. */
    private void state(WebSocket socket, JsonObject message, boolean batch) {
        Connection connection = connection(socket);
        Preview preview = connection.preview;
        if (preview == null) {
            error(socket, message, "Pair first");
            return;
        }
        if (!preview.states.tryTake()
                || this.sessions.resume(preview.session.token()).isEmpty()) {
            return;
        }
        List<PreviewState> parsed;
        try {
            parsed = batch ? PreviewState.parseBatch(message) : List.of(PreviewState.parse(message));
        } catch (IllegalArgumentException e) {
            error(socket, message, e.getMessage());
            return;
        }
        for (PreviewState state : parsed) {
            PreviewSlot slot = preview.slots.get(state.slot());
            AnimatedInstance instance = slot == null ? null : slot.instance;
            long prevSeq = connection.seqBySlot.getOrDefault(state.slot(), -1L);
            if (state.seq() > prevSeq && instance != null) {
                connection.seqBySlot.put(state.slot(), state.seq());
                this.animations.control(instance, state);
            }
        }
    }

    private static Connection connection(WebSocket socket) {
        return socket.getAttachment();
    }

    private void onMainThread(Runnable task) {
        if (this.paradisu.isEnabled()) {
            Bukkit.getScheduler().runTask(this.paradisu, task);
        }
    }

    /** The socket's threads parse messages and hand them to the main thread. */
    private final class Server extends WebSocketServer {
        private Server(InetSocketAddress address) {
            super(address, 1, List.of(new Draft_6455(List.of(), MAX_MESSAGE_BYTES)));
            setReuseAddr(true);
            setDaemon(true);
        }

        @Override
        public void onStart() {
            PreviewServer.this.paradisu.logger().info("Animation previews listen on " + getAddress());
        }

        @Override
        public void onOpen(WebSocket socket, ClientHandshake handshake) {
            socket.setAttachment(new Connection());
            if (getConnections().size() > MAX_CONNECTIONS) {
                socket.close(1013, "Too many connections");
                return;
            }
            onMainThread(() -> Bukkit.getScheduler()
                    .runTaskLater(
                            PreviewServer.this.paradisu,
                            () -> {
                                if (socket.isOpen() && connection(socket).preview == null) {
                                    socket.close(1008, "Did not pair in time");
                                }
                            },
                            PAIRING_TIMEOUT_TICKS));
        }

        @Override
        public void onMessage(WebSocket socket, String text) {
            JsonObject message;
            try {
                message = JsonParser.parseString(text).getAsJsonObject();
            } catch (RuntimeException e) {
                error(socket, null, "Not a JSON message");
                return;
            }
            if (isState(message, "preview.state")) {
                state(socket, message, false);
                return;
            }
            if (isState(message, "preview.sync")) {
                state(socket, message, true);
                return;
            }
            onMainThread(() -> {
                try {
                    handle(socket, message);
                } catch (RuntimeException e) {
                    PreviewServer.this.paradisu.logger().warn("Bad preview message", e);
                    error(socket, message, "The server could not understand the message");
                }
            });
        }

        /** States of another protocol version are answered like any other message. */
        private boolean isState(JsonObject message, String expectedType) {
            return message.get("type") instanceof JsonPrimitive type
                    && type.getAsString().equals(expectedType)
                    && message.get("v") instanceof JsonPrimitive version
                    && version.getAsString().equals(Integer.toString(PROTOCOL));
        }

        @Override
        public void onClose(WebSocket socket, int code, String reason, boolean remote) {
            onMainThread(() -> PreviewServer.this.previews.values().stream()
                    .filter(preview -> preview.socket == socket)
                    .forEach(PreviewServer.this::end));
        }

        @Override
        public void onError(@Nullable WebSocket socket, Exception error) {
            PreviewServer.this.paradisu.logger().warn("Animation preview connection failed", error);
        }
    }
}
