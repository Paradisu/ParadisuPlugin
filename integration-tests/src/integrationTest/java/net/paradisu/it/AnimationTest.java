package net.paradisu.it;

import net.paradisu.mcdevtools.testkit.bot.Bot;
import net.paradisu.mcdevtools.testkit.bot.BotOptions;
import net.paradisu.mcdevtools.testkit.bot.PacketEntry;
import net.paradisu.mcdevtools.testkit.env.TestEnvironment.Via;
import net.paradisu.mcdevtools.testkit.junit.Bots;
import net.paradisu.mcdevtools.testkit.junit.McAssertions;
import net.paradisu.mcdevtools.testkit.junit.McDevTest;
import net.paradisu.mcdevtools.testkit.junit.Network;
import org.geysermc.mcprotocollib.protocol.data.game.entity.type.EntityType;
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.entity.ClientboundAddEntityPacket;
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.level.ClientboundSoundPacket;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.function.Predicate;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * Animated models: what triggers them, and who is sent the model, its sounds and its text. Bots cannot render, so this
 * checks the packets they receive.
 */
@McDevTest
class AnimationTest {
    private static final String SOUND = "paradisu:it.bell";
    private static final String PERMISSION = "paradisu.it.animation";
    private static final String PLACEMENT = "itProp";
    private static final Path LOBBY_DATA = Path.of("..", ".mcdevtools", "run", "lobby", "plugins", "ParadisuPlugin");

    /** A bundle with one model whose animation "open" rings a bell with a flame, and which carries a line of text. */
    private static void writeBundle(Path file) throws IOException {
        Path fixture = Path.of("..", "tools", "animation-format", "test", "fixtures", "pf_animated.bbmodel");
        String model = Files.readString(fixture)
                .replaceFirst("\"name\"\\s*:\\s*\"idle\"", "\"name\":\"open\"")
                .replaceFirst("\"loop\"\\s*:\\s*\"loop\"", "\"loop\":\"once\"");
        String animation = """
                {"formatVersion":1,
                 "animations":{"open":{"length":1,"loop":"once",
                   "effects":[{"tick":0,"type":"sound","id":"%s"},
                     {"tick":0,"type":"particle","id":"minecraft:flame","locator":"screen"}]}},
                 "triggers":[],
                 "textDisplays":[{"text":"<gold>Test","offset":[0,2,0]}]}
                """.formatted(SOUND);
        try (var zip = new ZipOutputStream(Files.newOutputStream(file))) {
            for (String[] entry : new String[][] {
                {
                    "manifest.json",
                    "{\"formatVersion\":1,\"models\":{\"it_model\":{\"packHash\":\"p\",\"dataHash\":\"d\"}}}"
                },
                {"it_model/model.bbmodel", model},
                {"it_model/animation.json", animation}
            }) {
                zip.putNextEntry(new ZipEntry(entry[0]));
                zip.write(entry[1].getBytes(StandardCharsets.UTF_8));
            }
        }
    }

    private static void setBundle(Network network, String bundle) throws IOException {
        Path config = LOBBY_DATA.resolve("paradisu.yml");
        Files.writeString(config, Files.readString(config).replaceFirst("(?m)^  bundle: .*$", "  bundle: " + bundle));
        network.instance("lobby").console("paradisu reload");
    }

    private static void lobby(Network network, String command, String expected) {
        McAssertions.assertConsole(network.instance("lobby"), command, expected);
    }

    private static void place(Network network) {
        lobby(network, "animation place " + PLACEMENT + " it_model world 200 56 200", "Placed");
    }

    private static void triggers(Network network, String json) {
        lobby(network, "animation triggers " + PLACEMENT + " " + json, "Changed the triggers");
    }

    /** Teleports the bot east of the placement and gives the server time to notice. */
    private static void standAt(Network network, Bot bot, double blocksAway) {
        network.instance("lobby")
                .console("tp " + bot.name() + " " + (200 + blocksAway) + " 56 200", Duration.ofMillis(200));
        pause(800);
    }

    private static void pause(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            throw new AssertionError(e);
        }
    }

    private static long count(Bot bot, long mark, Predicate<Object> packet) {
        List<PacketEntry> entries = bot.packets().since(mark);
        return entries.stream()
                .filter(e -> e.inbound() && e.packet() != null && packet.test(e.packet()))
                .count();
    }

    private static long bells(Bot bot, long mark) {
        return count(
                bot,
                mark,
                p -> p.getClass().getSimpleName().equals("ClientboundSoundPacket")
                        && p.toString().contains("it.bell"));
    }

    private static long flames(Bot bot, long mark) {
        return count(bot, mark, p -> p.getClass().getSimpleName().equals("ClientboundLevelParticlesPacket"));
    }

    private static long spawned(Bot bot, long mark, EntityType type) {
        return count(bot, mark, p -> p instanceof ClientboundAddEntityPacket add && add.getType() == type);
    }

    private static Bot join(Bots bots, Network network, String name) {
        Bot bot = bots.join(BotOptions.named(name).target("lobby").via(Via.DIRECT));
        standAt(network, bot, 15);
        return bot;
    }

    @BeforeEach
    void setUp(Network network) throws IOException {
        writeBundle(LOBBY_DATA.resolve("it-bundle.zip"));
        network.instance("lobby").console("animation remove " + PLACEMENT);
        setBundle(network, "it-bundle.zip");
        McAssertions.assertLog(network.instance("lobby"), "Loaded 1 animation models");
    }

    @AfterEach
    void cleanUp(Network network) throws IOException {
        network.instance("lobby").console("animation remove " + PLACEMENT);
        setBundle(network, "''");
        Files.deleteIfExists(LOBBY_DATA.resolve("it-bundle.zip"));
    }

    @Test
    void proximityFiresOncePerEntryAndHoldsItsCooldown(Network network, Bots bots) {
        place(network);
        triggers(network, "[{\"type\":\"proximity\",\"clip\":\"open\",\"radius\":4,\"cooldown\":8}]");
        Bot bot = join(bots, network, "itAnimNear");

        long mark = bot.packets().mark();
        standAt(network, bot, 2);
        standAt(network, bot, 1);
        assertEquals(1, bells(bot, mark), "once per entry");

        standAt(network, bot, 15);
        standAt(network, bot, 2);
        assertEquals(1, bells(bot, mark), "cooldown");

        standAt(network, bot, 15);
        pause(8000);
        standAt(network, bot, 2);
        assertEquals(2, bells(bot, mark), "after the cooldown");
    }

    @Test
    void clickingAPlacementPlaysItForTheClickerOnly(Network network, Bots bots) {
        place(network);
        triggers(network, "[{\"type\":\"interact\",\"clip\":\"open\",\"audience\":\"trigger\"}]");
        // The box is sent as soon as the bot sees the model, which may be while joining
        Bot bot = join(bots, network, "itAnimClick");
        standAt(network, bot, 2);
        Bot other = join(bots, network, "itAnimOther");
        standAt(network, other, 3);
        ClientboundAddEntityPacket box = bot.packets().since(0).stream()
                .map(PacketEntry::packet)
                .filter(p -> p instanceof ClientboundAddEntityPacket add && add.getType() == EntityType.INTERACTION)
                .map(ClientboundAddEntityPacket.class::cast)
                .reduce((first, second) -> second)
                .orElseThrow(() -> new AssertionError("No clickable box was sent"));
        long mark = bot.packets().mark();
        long otherMark = other.packets().mark();
        assertEquals(0, bells(bot, 0), "nothing before the click");

        bot.interactEntity(box.getEntityId());
        pause(1000);
        assertEquals(1, bells(bot, mark), "sound");
        assertEquals(1, flames(bot, mark), "particle");
        assertEquals(0, bells(other, otherMark), "sound for someone else");
        assertEquals(0, flames(other, otherMark), "particle for someone else");
    }

    @Test
    void aPlayerWithoutThePermissionIsSentNothing(Network network, Bots bots) {
        place(network);
        triggers(network, "[{\"type\":\"loop\",\"clip\":\"open\"}]");
        lobby(network, "animation visible " + PLACEMENT + " permission:" + PERMISSION, "Changed who sees");
        Bot bot = join(bots, network, "itAnimPerm");
        try {
            long mark = bot.packets().mark();
            standAt(network, bot, 2);
            pause(1500);
            assertEquals(0, spawned(bot, mark, EntityType.ITEM_DISPLAY), "model");
            assertEquals(0, spawned(bot, mark, EntityType.TEXT_DISPLAY), "text");
            assertEquals(0, bells(bot, mark), "sound");

            lobby(network, "lp user " + bot.name() + " permission set " + PERMISSION + " true", PERMISSION);
            pause(2500);
            assertEquals(1, spawned(bot, mark, EntityType.ITEM_DISPLAY), "model once allowed");
            assertEquals(1, spawned(bot, mark, EntityType.TEXT_DISPLAY), "text once allowed");
            McAssertions.assertPacket(bot, ClientboundSoundPacket.class, () -> {});
        } finally {
            network.instance("lobby").console("lp user " + bot.name() + " clear");
        }
    }

    @Test
    void placementsReachServersOfTheSameAnimationContext(Network network) {
        place(network);
        McAssertions.assertConsole(network.instance("creative"), "animation list", PLACEMENT + " \\(it_model\\)");
        lobby(network, "animation remove " + PLACEMENT, "Removed");
        pause(1000);
        McAssertions.assertConsole(network.instance("creative"), "animation list", "Nothing is placed");
    }
}
