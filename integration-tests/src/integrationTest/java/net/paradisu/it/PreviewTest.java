package net.paradisu.it;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.paradisu.mcdevtools.testkit.bot.Bot;
import net.paradisu.mcdevtools.testkit.bot.BotOptions;
import net.paradisu.mcdevtools.testkit.env.TestEnvironment.Via;
import net.paradisu.mcdevtools.testkit.junit.AllowLog;
import net.paradisu.mcdevtools.testkit.junit.Bots;
import net.paradisu.mcdevtools.testkit.junit.McAssertions;
import net.paradisu.mcdevtools.testkit.junit.McDevTest;
import net.paradisu.mcdevtools.testkit.junit.Network;
import org.geysermc.mcprotocollib.protocol.data.game.ResourcePackStatus;
import org.geysermc.mcprotocollib.protocol.data.game.entity.type.EntityType;
import org.geysermc.mcprotocollib.protocol.packet.common.clientbound.ClientboundResourcePackPushPacket;
import org.geysermc.mcprotocollib.protocol.packet.common.serverbound.ServerboundResourcePackPacket;
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.entity.ClientboundAddEntityPacket;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Predicate;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * The preview server, spoken to as the Blockbench plugin does: pairing, a preview only its artist receives, and what is
 * refused.
 */
@McDevTest
class PreviewTest {
    private static final Path CONFIG =
            Path.of("..", ".mcdevtools", "run", "lobby", "plugins", "ParadisuPlugin", "paradisu.yml");
    private static final String PERMISSION = "paradisu.animation.preview";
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
            message.addProperty("v", 1);
            message.addProperty("type", type);
            for (int i = 0; i < fields.length; i += 2) {
                message.addProperty(fields[i], fields[i + 1]);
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

    private static void configure(Network network, boolean enabled) throws IOException {
        Files.writeString(
                CONFIG,
                Files.readString(CONFIG).replaceFirst("(?m)^(\\s+preview:\\R\\s+enabled: )\\w+", "$1" + enabled));
        network.instance("lobby").console("paradisu reload");
    }

    private static void pause(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            throw new AssertionError(e);
        }
    }

    private static Bot join(Bots bots, Network network, String name) {
        Bot bot = bots.join(BotOptions.named(name).target("lobby").via(Via.DIRECT));
        network.instance("lobby").console("tp " + name + " 300 56 300", Duration.ofMillis(200));
        pause(500);
        return bot;
    }

    private static String pairingCode(Bot bot) {
        long mark = bot.chat().mark();
        bot.command("animation pair");
        Pattern code = Pattern.compile("Pairing code ([A-Z0-9]{8})");
        var matcher =
                code.matcher(bot.awaitChat(code, Duration.ofSeconds(10), mark).plain());
        assertTrue(matcher.find());
        return matcher.group(1);
    }

    private static String animation() {
        return "{\"bones\":{\"screen\":1},\"animations\":{\"open\":{\"length\":1,\"loop\":\"once\",\"effects\":"
                + "[{\"tick\":0,\"type\":\"sound\",\"id\":\"paradisu:it.preview\"}]}}}";
    }

    private static void update(Blockbench blockbench) throws IOException {
        String model = Files.readString(
                        Path.of("..", "tools", "animation-format", "test", "fixtures", "pf_animated.bbmodel"))
                .replaceFirst("\"name\"\\s*:\\s*\"idle\"", "\"name\":\"open\"")
                .replaceFirst("\"loop\"\\s*:\\s*\"loop\"", "\"loop\":\"once\"");
        JsonObject message = new JsonObject();
        message.addProperty("v", 1);
        message.addProperty("type", "model.update");
        message.addProperty("name", "it_preview");
        message.addProperty("model", model);
        message.addProperty("data", animation());
        message.addProperty("packHash", PACK_HASH);
        message.addProperty("path", "abcdefgh12345678");
        message.addProperty("port", 4321);
        blockbench.socket.sendText(message.toString(), true).join();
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

    /** The lobby's config before the test. */
    private String config;

    @BeforeEach
    void setUp(Network network) throws IOException {
        this.config = Files.readString(CONFIG);
        // The lobby starts with previews on: off and on again, so that the line below is this test's
        configure(network, false);
        configure(network, true);
        McAssertions.assertLog(network.instance("lobby"), "Animation previews listen on");
    }

    @AfterEach
    void cleanUp(Network network) throws IOException {
        Files.writeString(CONFIG, this.config);
        network.instance("lobby").console("paradisu reload");
    }

    @Test
    void aPreviewReachesOnlyItsArtist(Network network, Bots bots) throws IOException {
        Bot artist = join(bots, network, "itArtist");
        Bot bystander = join(bots, network, "itBystander");
        network.instance("lobby").console("lp user itArtist permission set " + PERMISSION + " true");
        pause(500);
        String code = pairingCode(artist);
        try (Blockbench blockbench = new Blockbench()) {
            blockbench.send("preview.play", "clip", "open");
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

            blockbench.send("preview.play", "clip", "open");
            blockbench.next("ok");
            pause(1000);
            assertEquals(1, bells(artist, mark));
            blockbench.send("preview.play", "clip", "shut");
            blockbench.next("error");

            // The same pack is not sent twice, so an edit of only the animation appears at once
            long again = artist.packets().mark();
            update(blockbench);
            blockbench.next("ok");
            pause(1000);
            assertEquals(0, packs(artist, again));
            assertTrue(displays(artist, again) > 0);

            blockbench.send("preview.place", "name", "itPlaced", "model", "it_preview");
            blockbench.next("error");

            assertEquals(0, displays(bystander, other), "model");
            assertEquals(0, bells(bystander, other), "sound");
            assertEquals(0, packs(bystander, other), "pack");

            network.instance("lobby").console("lp user itArtist permission unset " + PERMISSION);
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
