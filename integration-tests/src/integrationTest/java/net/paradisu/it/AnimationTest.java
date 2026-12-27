package net.paradisu.it;

import net.paradisu.mcdevtools.testkit.bot.Bot;
import net.paradisu.mcdevtools.testkit.bot.BotOptions;
import net.paradisu.mcdevtools.testkit.bot.PacketEntry;
import net.paradisu.mcdevtools.testkit.env.TestEnvironment.Via;
import net.paradisu.mcdevtools.testkit.junit.Bots;
import net.paradisu.mcdevtools.testkit.junit.McAssertions;
import net.paradisu.mcdevtools.testkit.junit.McDevTest;
import net.paradisu.mcdevtools.testkit.junit.Network;
import org.cloudburstmc.math.imaginary.Quaternionf;
import org.geysermc.mcprotocollib.protocol.data.game.entity.type.EntityType;
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.entity.ClientboundAddEntityPacket;
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.entity.ClientboundSetEntityDataPacket;
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.level.ClientboundSoundPacket;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.function.Predicate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

/**
 * Animated models: what triggers them, and who is sent the model, its sounds and its text. Bots cannot render, so this
 * checks the packets they receive.
 */
@McDevTest
class AnimationTest {
    /** The metadata index of a display's rotation. */
    private static final int LEFT_ROTATION = 13;

    private static final String SOUND = "paradisu:it.bell";
    private static final String PERMISSION = "paradisu.it.animation";
    private static final String PLACEMENT = "itProp";

    private static void lobby(Network network, String command, String expected) {
        McAssertions.assertConsole(network.instance("lobby"), command, expected);
    }

    private static void place(Network network) {
        lobby(network, "paradisu animation place " + PLACEMENT + " it_model world 200 56 200", "Placed");
    }

    private static void triggers(Network network, String json) {
        lobby(network, "paradisu animation triggers " + PLACEMENT + " " + json, "Changed the triggers");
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

    /** The bone rotations a bot was sent since the mark. Needs a bot which keeps entity data packets. */
    private static List<Quaternionf> boneRotations(Bot bot, long mark) {
        return bot.packets().since(mark).stream()
                .filter(PacketEntry::inbound)
                .map(PacketEntry::packet)
                .filter(ClientboundSetEntityDataPacket.class::isInstance)
                .flatMap(p -> Arrays.stream(((ClientboundSetEntityDataPacket) p).getMetadata()))
                .filter(value -> value.getId() == LEFT_ROTATION && value.getValue() instanceof Quaternionf)
                .map(value -> (Quaternionf) value.getValue())
                .toList();
    }

    private static Quaternionf first(List<Quaternionf> rotations) {
        assertFalse(rotations.isEmpty(), "No bone was posed");
        return rotations.getFirst();
    }

    /** The angle between two rotations, in degrees. */
    private static double degrees(Quaternionf a, Quaternionf b) {
        double dot = a.getX() * b.getX() + a.getY() * b.getY() + a.getZ() * b.getZ() + a.getW() * b.getW();
        return Math.toDegrees(2 * Math.acos(Math.min(1, Math.abs(dot))));
    }

    private static Bot join(Bots bots, Network network, String name) {
        return join(bots, network, BotOptions.named(name));
    }

    private static Bot join(Bots bots, Network network, BotOptions options) {
        Bot bot = bots.join(options.target("lobby").via(Via.DIRECT));
        standAt(network, bot, 15);
        return bot;
    }

    /**
     * The tests use the model {@code it_model} (integration-tests/models, built by {@code dev start}): its animation
     * "open" rings a bell with a flame, "turn" turns it 17 degrees a second, and it carries a line of text.
     */
    @BeforeEach
    void setUp(Network network) {
        network.instance("lobby").console("paradisu animation remove " + PLACEMENT);
    }

    @AfterEach
    void cleanUp(Network network) {
        network.instance("lobby").console("paradisu animation remove " + PLACEMENT);
    }

    @Test
    void proximityFiresOncePerEntryAndHoldsItsCooldown(Network network, Bots bots) {
        place(network);
        // The bot may rejoin where it last stood, next to the model: move it away before there is a trigger to fire
        Bot bot = join(bots, network, "itAnimNear");
        triggers(network, "[{\"type\":\"proximity\",\"clip\":\"open\",\"radius\":4,\"cooldown\":8}]");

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
        lobby(network, "paradisu animation visible " + PLACEMENT + " permission:" + PERMISSION, "Changed who sees");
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
            assertEquals(2, spawned(bot, mark, EntityType.ITEM_DISPLAY), "the model's anchor and its bone");
            assertEquals(1, spawned(bot, mark, EntityType.TEXT_DISPLAY), "text once allowed");
            McAssertions.assertPacket(bot, ClientboundSoundPacket.class, () -> {});
        } finally {
            network.instance("lobby").console("lp user " + bot.name() + " clear");
        }
    }

    @Test
    void someoneWhoArrivesDuringAnAnimationSeesThatMoment(Network network, Bots bots) {
        place(network);
        triggers(network, "[]");
        Bot bot = join(bots, network, BotOptions.named("itAnimLate").keepPackets(ClientboundSetEntityDataPacket.class));
        standAt(network, bot, 500);
        long mark = bot.packets().mark();
        standAt(network, bot, 2);
        Quaternionf rest = first(boneRotations(bot, mark));
        standAt(network, bot, 500);

        long started = System.nanoTime();
        lobby(network, "paradisu animation play " + PLACEMENT + " turn", "Playing");
        pause(3000);
        mark = bot.packets().mark();
        long arrived = System.nanoTime();
        standAt(network, bot, 2);

        double expected = 17 * (arrived - started) / 1e9;
        assertEquals(expected, degrees(rest, first(boneRotations(bot, mark))), 25, "degrees turned when first seen");
    }

    @Test
    void placementsReachServersOfTheSameAnimationContext(Network network) {
        place(network);
        McAssertions.assertConsole(
                network.instance("creative"), "paradisu animation list", PLACEMENT + " \\(it_model\\)");
        lobby(network, "paradisu animation remove " + PLACEMENT, "Removed");
        pause(1000);
        String left = network.instance("creative").console("paradisu animation list");
        assertFalse(left.contains(PLACEMENT), left);
    }
}
