package net.paradisu.it;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.paradisu.mcdevtools.testkit.bot.Bot;
import net.paradisu.mcdevtools.testkit.bot.BotOptions;
import net.paradisu.mcdevtools.testkit.env.TestEnvironment.Via;
import net.paradisu.mcdevtools.testkit.junit.AllowLog;
import net.paradisu.mcdevtools.testkit.junit.Bots;
import net.paradisu.mcdevtools.testkit.junit.McDevTest;
import net.paradisu.mcdevtools.testkit.junit.Network;
import org.cloudburstmc.math.imaginary.Quaternionf;
import org.geysermc.mcprotocollib.protocol.data.game.ResourcePackStatus;
import org.geysermc.mcprotocollib.protocol.data.game.entity.type.EntityType;
import org.geysermc.mcprotocollib.protocol.packet.common.clientbound.ClientboundResourcePackPushPacket;
import org.geysermc.mcprotocollib.protocol.packet.common.serverbound.ServerboundResourcePackPacket;
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.entity.ClientboundAddEntityPacket;
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.entity.ClientboundRemoveEntitiesPacket;
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.entity.ClientboundSetEntityDataPacket;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The preview server, spoken to as the Blockbench plugin does: pairing, a preview only its artist receives, and what is
 * refused.
 */
@McDevTest
class PreviewTest {
    private static final String PERMISSION = "paradisu.animation.preview";
    /** The entity metadata index of a display's left rotation. */
    private static final int LEFT_ROTATION = 13;

    private static final String PACK_HASH = "0123456789012345678901234567890123456789";

    /** Stands in for the plugin in Blockbench. */
    private static final class Blockbench implements WebSocket.Listener, AutoCloseable {
        private final BlockingQueue<JsonObject> messages = new LinkedBlockingQueue<>();
        private final StringBuilder partial = new StringBuilder();
        private final HttpClient client = HttpClient.newHttpClient();
        private final WebSocket socket;
        private volatile boolean closed;

        private Blockbench() {
            this.socket = this.client
                    .newWebSocketBuilder()
                    .buildAsync(URI.create("ws://127.0.0.1:8765"), this)
                    .join();
        }

        @Override
        public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
            this.partial.append(data);
            if (last) {
                this.messages.add(
                        JsonParser.parseString(this.partial.toString()).getAsJsonObject());
                this.partial.setLength(0);
            }
            webSocket.request(1);
            return null;
        }

        @Override
        public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
            this.closed = true;
            return null;
        }

        @Override
        public void onError(WebSocket webSocket, Throwable error) {
            this.closed = true;
        }

        private void send(String type, String... fields) {
            JsonObject message = new JsonObject();
            message.addProperty("v", 2);
            message.addProperty("type", type);
            for (int i = 0; i < fields.length; i += 2) {
                message.addProperty(fields[i], fields[i + 1]);
            }
            this.socket.sendText(message.toString(), true).join();
        }

        /** Where the timeline is. There is no reply. */
        private void state(long seq, String clip, double time, boolean playing) {
            JsonObject message = new JsonObject();
            message.addProperty("v", 2);
            message.addProperty("type", "preview.state");
            message.addProperty("seq", seq);
            if (clip != null) {
                message.addProperty("clip", clip);
                message.addProperty("time", time);
                message.addProperty("playing", playing);
                message.addProperty("loop", "once");
            }
            this.socket.sendText(message.toString(), true).join();
        }

        private JsonObject next(String type) {
            try {
                JsonObject message = this.messages.poll(10, TimeUnit.SECONDS);
                assertTrue(message != null, "no " + type + " reply");
                assertEquals(type, message.get("type").getAsString(), message.toString());
                return message;
            } catch (InterruptedException e) {
                throw new AssertionError(e);
            }
        }

        @Override
        public void close() {
            this.socket.abort();
            this.client.close();
        }
    }

    private static void pause(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            throw new AssertionError(e);
        }
    }

    private static Bot join(Bots bots, Network network, String name) {
        Bot bot = bots.join(BotOptions.named(name)
                .target("lobby")
                .via(Via.DIRECT)
                .keepPackets(ClientboundSetEntityDataPacket.class));
        network.instance("lobby").console("tp " + name + " 300 56 300", Duration.ofMillis(200));
        pause(500);
        return bot;
    }

    private static String pairingCode(Bot bot) {
        long mark = bot.chat().mark();
        bot.command("paradisu animation pair");
        Pattern code = Pattern.compile("Pairing code ([A-Z0-9]{8})");
        var matcher =
                code.matcher(bot.awaitChat(code, Duration.ofSeconds(10), mark).plain());
        assertTrue(matcher.find());
        return matcher.group(1);
    }

    private static String animation(String sound) {
        return "{\"bones\":{\"screen\":1},\"animations\":{\"open\":{\"length\":2,\"loop\":\"once\",\"effects\":"
                + "[{\"tick\":0,\"type\":\"sound\",\"id\":\"" + sound + "\"}]}}}";
    }

    private static JsonObject numbers(double... values) {
        JsonObject point = new JsonObject();
        point.addProperty("x", values[0]);
        point.addProperty("y", values[1]);
        point.addProperty("z", values[2]);
        return point;
    }

    /** A turn of the screen around the vertical, from none at the start to {@code degrees} two seconds in. */
    private static JsonObject turn(double degrees) {
        JsonArray keyframes = new JsonArray();
        for (int i = 0; i < 2; i++) {
            JsonArray points = new JsonArray();
            points.add(numbers(0, i * degrees, 0));
            JsonObject keyframe = new JsonObject();
            keyframe.addProperty("channel", "rotation");
            keyframe.addProperty("time", i * 2);
            keyframe.addProperty("uuid", "turn" + i);
            keyframe.addProperty("interpolation", "linear");
            keyframe.add("data_points", points);
            keyframes.add(keyframe);
        }
        JsonObject animator = new JsonObject();
        animator.addProperty("name", "screen");
        animator.addProperty("type", "bone");
        animator.add("keyframes", keyframes);
        return animator;
    }

    private static void update(Blockbench blockbench) throws IOException {
        update(blockbench, 80, "paradisu:it.preview");
    }

    private static void update(Blockbench blockbench, double degrees, String sound) throws IOException {
        update(blockbench, degrees, animation(sound), PACK_HASH);
    }

    private static void update(Blockbench blockbench, double degrees, String data, String packHash) throws IOException {
        JsonObject root = JsonParser.parseString(Files.readString(
                        Path.of("..", "tools", "animation-format", "test", "fixtures", "pf_animated.bbmodel")))
                .getAsJsonObject();
        String screen = find(root, "groups", "screen");
        JsonObject animators = new JsonObject();
        animators.add(screen, turn(degrees));
        JsonObject clip = new JsonObject();
        clip.addProperty("uuid", "open");
        clip.addProperty("name", "open");
        clip.addProperty("loop", "once");
        clip.addProperty("length", 2);
        clip.add("animators", animators);
        JsonArray clips = new JsonArray();
        clips.add(clip);
        root.add("animations", clips);
        String model = root.toString();
        JsonObject message = new JsonObject();
        message.addProperty("v", 2);
        message.addProperty("type", "model.update");
        message.addProperty("name", "it_preview");
        message.addProperty("model", model);
        message.addProperty("data", data);
        message.addProperty("packHash", packHash);
        message.addProperty("path", "abcdefgh12345678");
        message.addProperty("port", 4321);
        blockbench.socket.sendText(message.toString(), true).join();
    }

    /** The id of the named group, wherever the model file keeps the names. */
    private static String find(JsonObject root, String list, String name) {
        for (var element : root.getAsJsonArray(list)) {
            if (element.getAsJsonObject().get("name").getAsString().equalsIgnoreCase(name)) {
                return element.getAsJsonObject().get("uuid").getAsString();
            }
        }
        throw new AssertionError("No group " + name);
    }

    /** The rotation of the last bone posed since the mark. */
    private static Quaternionf rotation(Bot bot, long mark) {
        var rotations = bot.packets().since(mark).stream()
                .filter(e -> e.inbound() && e.packet() instanceof ClientboundSetEntityDataPacket)
                .flatMap(e -> Arrays.stream(((ClientboundSetEntityDataPacket) e.packet()).getMetadata()))
                .filter(value -> value.getId() == LEFT_ROTATION && value.getValue() instanceof Quaternionf)
                .map(value -> (Quaternionf) value.getValue())
                .toList();
        assertFalse(rotations.isEmpty(), "No bone was posed");
        return rotations.getLast();
    }

    /** How far the last bone posed since the mark is turned from {@code rest}, in degrees. */
    private static double turned(Quaternionf rest, Bot bot, long mark) {
        Quaternionf now = rotation(bot, mark);
        double dot = rest.getX() * now.getX()
                + rest.getY() * now.getY()
                + rest.getZ() * now.getZ()
                + rest.getW() * now.getW();
        return Math.toDegrees(2 * Math.acos(Math.min(1, Math.abs(dot))));
    }

    /** Sends a state and waits for the pose it asks for. @return the milliseconds until the pose arrived */
    private static double seek(Bot bot, Blockbench blockbench, long seq, double time) {
        long mark = bot.packets().mark();
        long sent = System.nanoTime();
        blockbench.state(seq, "open", time, false);
        bot.awaitPacket(ClientboundSetEntityDataPacket.class, p -> true, Duration.ofSeconds(5), mark);
        return (System.nanoTime() - sent) / 1e6;
    }

    private static long poses(Bot bot, long mark) {
        return count(bot, mark, p -> p instanceof ClientboundSetEntityDataPacket);
    }

    private static long count(Bot bot, long mark, Predicate<Object> packet) {
        return bot.packets().since(mark).stream()
                .filter(e -> e.inbound() && e.packet() != null && packet.test(e.packet()))
                .count();
    }

    private static long displays(Bot bot, long mark) {
        return count(
                bot,
                mark,
                p -> p instanceof ClientboundAddEntityPacket add && add.getType() == EntityType.ITEM_DISPLAY);
    }

    private static long bells(Bot bot, long mark) {
        return count(
                bot,
                mark,
                p -> p.getClass().getSimpleName().equals("ClientboundSoundPacket")
                        && p.toString().contains("it.preview"));
    }

    private static long packs(Bot bot, long mark) {
        return count(bot, mark, p -> p instanceof ClientboundResourcePackPushPacket);
    }

    private static long heard(Bot bot, long mark, String sound) {
        return count(
                bot,
                mark,
                p -> p.getClass().getSimpleName().equals("ClientboundSoundPacket")
                        && p.toString().contains(sound));
    }

    /** The text displays shown to a bot since the mark and not taken away again. */
    private static Set<Integer> texts(Bot bot, long mark) {
        Set<Integer> shown = new HashSet<>();
        for (var entry : bot.packets().since(mark)) {
            if (!entry.inbound()) {
                continue;
            }
            if (entry.packet() instanceof ClientboundAddEntityPacket add && add.getType() == EntityType.TEXT_DISPLAY) {
                shown.add(add.getEntityId());
            } else if (entry.packet() instanceof ClientboundRemoveEntitiesPacket remove) {
                for (int id : remove.getEntityIds()) {
                    shown.remove(id);
                }
            }
        }
        return shown;
    }

    /** Pairs and previews a model with the given effects and texts, its pack loaded. */
    private static void show(Bot artist, Blockbench blockbench, String data) throws IOException {
        blockbench.send("pair", "code", pairingCode(artist));
        blockbench.next("ok");
        long mark = artist.packets().mark();
        update(blockbench, 80, data, PACK_HASH);
        blockbench.next("pack.status");
        var push = artist.awaitPacket(ClientboundResourcePackPushPacket.class, p -> true, Duration.ofSeconds(10), mark);
        artist.send(new ServerboundResourcePackPacket(push.getId(), ResourcePackStatus.SUCCESSFULLY_LOADED));
        blockbench.next("pack.status");
        blockbench.next("ok");
    }

    @Test
    void textsFollowTheTimelineAndAudiencesAreKept(Network network, Bots bots) throws IOException {
        Bot artist = join(bots, network, "itArtist");
        String vip = "permission:paradisu.it.vip";
        String data = """
                {"bones": {"screen": 1}, "animations": {"open": {"length": 2, "loop": "once",
                  "effects": [
                    {"tick": 0, "type": "sound", "id": "paradisu:it.everyone"},
                    {"tick": 0, "type": "sound", "id": "paradisu:it.vip", "audience": "%1$s"}],
                  "texts": [
                    {"start": 20, "end": 30, "text": "middle"},
                    {"start": 0, "end": 40, "text": "vip", "audience": "%1$s"}]}}}
                """.formatted(vip);
        try (Blockbench blockbench = new Blockbench()) {
            long mark = artist.packets().mark();
            show(artist, blockbench, data);
            blockbench.state(1, "open", 0, false);
            pause(1000);
            assertEquals(0, texts(artist, mark).size(), "before its time, and not for this player");

            blockbench.state(2, "open", 1.25, false);
            pause(700);
            assertEquals(1, texts(artist, mark).size(), "seeked into the middle");
            blockbench.state(3, "open", 1.75, false);
            pause(700);
            assertEquals(0, texts(artist, mark).size(), "seeked past it");
            assertEquals(0, heard(artist, mark, "paradisu:it."), "seeking is silent");

            blockbench.state(4, "open", 0, false);
            pause(300);
            blockbench.state(5, "open", 0, true);
            pause(1200);
            assertEquals(1, texts(artist, mark).size(), "played into its time");
            pause(1500);
            assertEquals(0, texts(artist, mark).size(), "and out of it");
            assertEquals(1, heard(artist, mark, "paradisu:it.everyone"));
            assertEquals(0, heard(artist, mark, "paradisu:it.vip"), "not for this player");

            network.instance("lobby").console("lp user itArtist permission set paradisu.it.vip true");
            pause(1000);
            long allowed = artist.packets().mark();
            blockbench.state(6, "open", 0, true);
            pause(700);
            assertEquals(1, heard(artist, allowed, "paradisu:it.vip"), "sound once allowed");
            assertEquals(1, texts(artist, allowed).size(), "text once allowed");
        }
    }

    /** The lobby has previews on, and gives everyone the permission unless it is set to false. */
    @AfterEach
    void cleanUp(Network network) {
        network.instance("lobby").console("lp user itArtist clear");
    }

    @Test
    void aPreviewReachesOnlyItsArtist(Network network, Bots bots) throws IOException {
        Bot artist = join(bots, network, "itArtist");
        Bot bystander = join(bots, network, "itBystander");
        network.instance("lobby").console("lp user itArtist permission set " + PERMISSION + " true");
        pause(500);
        String code = pairingCode(artist);
        try (Blockbench blockbench = new Blockbench()) {
            blockbench.state(1, "open", 0, true);
            assertEquals("Pair first", blockbench.next("error").get("message").getAsString());

            blockbench.send("pair", "code", code);
            assertEquals("itArtist", blockbench.next("ok").get("player").getAsString());
            blockbench.send("pair", "code", code);
            blockbench.next("error");

            long mark = artist.packets().mark();
            long other = bystander.packets().mark();
            update(blockbench);
            assertEquals("loading", blockbench.next("pack.status").get("status").getAsString());
            var push = artist.awaitPacket(
                    ClientboundResourcePackPushPacket.class, p -> true, Duration.ofSeconds(10), mark);
            assertEquals("http://127.0.0.1:4321/abcdefgh12345678/" + PACK_HASH + ".zip", push.getUrl());
            assertEquals(0, displays(artist, mark), "nothing before the pack is loaded");
            artist.send(new ServerboundResourcePackPacket(push.getId(), ResourcePackStatus.SUCCESSFULLY_LOADED));
            assertEquals("loaded", blockbench.next("pack.status").get("status").getAsString());
            assertEquals("[\"open\"]", blockbench.next("ok").get("clips").toString());
            pause(1000);
            assertTrue(displays(artist, mark) > 0, "the artist sees the model");

            blockbench.state(1, "open", 0, true);
            pause(1000);
            assertEquals(1, bells(artist, mark), "played");
            blockbench.state(2, "shut", 0, true);
            blockbench.state(3, "open", 0.5, false);
            pause(500);

            // Scrubbing shows the pose of that moment, soon, and in silence
            long scrub = artist.packets().mark();
            double slowest = seek(artist, blockbench, 4, 0);
            Quaternionf rest = rotation(artist, scrub);
            scrub = artist.packets().mark();
            slowest = Math.max(slowest, seek(artist, blockbench, 5, 1.5));
            assertEquals(60, turned(rest, artist, scrub), 1, "three quarters of the way");
            scrub = artist.packets().mark();
            slowest = Math.max(slowest, seek(artist, blockbench, 6, 0.25));
            assertEquals(10, turned(rest, artist, scrub), 1, "an eighth of the way");
            assertTrue(slowest < 60, "took " + slowest + " ms");
            assertEquals(1, bells(artist, mark), "seeking is silent");

            // A state which arrives late is dropped
            long late = artist.packets().mark();
            blockbench.state(5, "open", 1.5, false);
            pause(500);
            assertEquals(0, poses(artist, late), "out of order");

            // More than 40 a second are dropped
            long flood = artist.packets().mark();
            for (int i = 0; i < 200; i++) {
                blockbench.state(100 + i, "open", i % 2 == 0 ? 0.5 : 1.5, false);
            }
            pause(1500);
            long answered = poses(artist, flood);
            assertTrue(answered >= 30 && answered <= 60, answered + " poses for 200 states");

            // An edit of only the animation: same pack, same model, same moment, new pose and sound
            pause(1000);
            blockbench.state(1000, "open", 1, false);
            pause(500);
            long again = artist.packets().mark();
            update(blockbench, 120, "paradisu:it.edited");
            blockbench.next("ok");
            pause(1000);
            assertEquals(0, packs(artist, again), "no pack");
            assertEquals(0, displays(artist, again), "no respawn");
            assertEquals(60, turned(rest, artist, again), 1, "the edited pose at the same time");

            // Without a clip the preview goes back to rest, and its triggers take over
            blockbench.state(1001, null, 0, false);
            pause(500);

            blockbench.send("preview.place", "name", "itPlaced", "model", "it_preview");
            blockbench.next("error");

            assertEquals(0, displays(bystander, other), "model");
            assertEquals(0, bells(bystander, other), "sound");
            assertEquals(0, poses(bystander, other), "poses");
            assertEquals(0, packs(bystander, other), "pack");

            network.instance("lobby").console("lp user itArtist permission set " + PERMISSION + " false");
            pause(7000);
            assertTrue(blockbench.closed, "the session ends with the permission");
        } finally {
            network.instance("lobby").console("lp user itArtist clear");
        }
    }

    @Test
    @AllowLog("Animation preview connection failed")
    void refusesMessagesOverTheSizeLimit(Network network) {
        try (Blockbench blockbench = new Blockbench()) {
            blockbench.send("hello");
            blockbench.next("ok");
            try {
                blockbench.send("hello", "padding", "x".repeat(9 * 1024 * 1024));
            } catch (CompletionException e) {
                // The server may hang up while the message is still being written
            }
            pause(1000);
            assertTrue(blockbench.closed, "the server hangs up");
        }
    }
}
