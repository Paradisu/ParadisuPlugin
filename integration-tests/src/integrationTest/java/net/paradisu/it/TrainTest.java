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
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.entity.ClientboundRemoveEntitiesPacket;
import org.geysermc.mcprotocollib.protocol.packet.ingame.clientbound.entity.ClientboundTeleportEntityPacket;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * Animated models with TrainCarts: the {@code panimate} sign and the model a cart carries. The track is built by
 * console commands: a spawn sign at its east end sends the demo train {@code pdTestTrain}
 * (.mcdevtools/templates/plugins/traincarts) westwards.
 */
@McDevTest
class TrainTest {
    private static final String PLACEMENT = "itRide";
    private static final int SPAWN_X = 236;
    private static final int SIGN_X = 228;
    private static final int Z = 220;

    private static void lobby(Network network, String command) {
        network.instance("lobby").console(command, Duration.ofMillis(200));
    }

    private static void pause(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            throw new AssertionError(e);
        }
    }

    private static void sign(Network network, int x, String first, String second, String third, String fourth) {
        lobby(
                network,
                "setblock %d 54 %d oak_sign{front_text:{messages:[\"%s\",\"%s\",\"%s\",\"%s\"]}}"
                        .formatted(x, Z, first, second, third, fourth));
    }

    private static Bot join(Bots bots, Network network, BotOptions options) {
        Bot bot = bots.join(options.target("lobby").via(Via.DIRECT));
        lobby(network, "tp " + bot.name() + " 228 56 214");
        pause(1500);
        return bot;
    }

    /** TrainCarts hears redstone only through redstone events, which wire next to the sign gives. */
    private static void spawnTrain(Network network) {
        lobby(network, "setblock %d 54 %d redstone_block".formatted(SPAWN_X, Z - 2));
    }

    private static List<ClientboundAddEntityPacket> displays(Bot bot, long mark) {
        return bot.packets().since(mark).stream()
                .filter(PacketEntry::inbound)
                .map(PacketEntry::packet)
                .filter(p -> p instanceof ClientboundAddEntityPacket add && add.getType() == EntityType.ITEM_DISPLAY)
                .map(ClientboundAddEntityPacket.class::cast)
                .toList();
    }

    private static long bells(Bot bot, long mark) {
        return bot.packets().since(mark).stream()
                .filter(e -> e.inbound()
                        && e.packet() != null
                        && e.packet().getClass().getSimpleName().equals("ClientboundSoundPacket")
                        && e.packet().toString().contains("it.bell"))
                .count();
    }

    @BeforeEach
    void setUp(Network network) {
        cleanUp(network);
        lobby(network, "forceload add 216 216 248 224");
        lobby(network, "fill 219 55 %d 244 55 %d stone".formatted(Z, Z));
        lobby(network, "fill 220 56 %d 240 56 %d rail[shape=east_west]".formatted(Z, Z));
        // A buffer, so that the train stays where the bot sees it
        lobby(network, "setblock 219 56 %d stone".formatted(Z));
        lobby(network, "fill %d 53 %d %d 53 %d stone".formatted(SPAWN_X, Z - 2, SPAWN_X, Z - 1));
        lobby(network, "setblock %d 54 %d redstone_wire".formatted(SPAWN_X, Z - 1));
        sign(network, SPAWN_X, "[train]", "spawn 0.4", "pdTestTrain", "");
    }

    @AfterEach
    void cleanUp(Network network) {
        lobby(network, "train destroyall");
        lobby(network, "paradisu animation remove " + PLACEMENT);
        lobby(network, "fill %d 54 %d %d 54 %d air".formatted(SPAWN_X, Z - 2, SPAWN_X, Z));
        lobby(network, "setblock %d 54 %d air".formatted(SIGN_X, Z));
        lobby(network, "fill 219 56 %d 240 56 %d air".formatted(Z, Z));
        lobby(network, "forceload remove 216 216 248 224");
    }

    private static void placeProp(Network network) {
        McAssertions.assertConsole(
                network.instance("lobby"),
                "paradisu animation place " + PLACEMENT + " it_model world 228 56 217",
                "Placed");
        // Only the sign plays it
        lobby(network, "paradisu animation triggers " + PLACEMENT + " []");
    }

    @Test
    void aCartCarriesItsModel(Network network, Bots bots) {
        Bot bot =
                join(bots, network, BotOptions.named("itTrainSee").keepPackets(ClientboundTeleportEntityPacket.class));
        long mark = bot.packets().mark();
        spawnTrain(network);
        pause(3000);

        List<ClientboundAddEntityPacket> added = displays(bot, mark);
        assertEquals(2, added.size(), "the model's anchor and its bone");
        int[] ids =
                added.stream().mapToInt(ClientboundAddEntityPacket::getEntityId).toArray();
        List<Double> path = bot.packets().since(mark).stream()
                .map(PacketEntry::packet)
                .filter(p -> p instanceof ClientboundTeleportEntityPacket teleport
                        && IntStream.of(ids).anyMatch(id -> id == teleport.getId()))
                .map(p -> ((ClientboundTeleportEntityPacket) p).getPosition().getX())
                .toList();
        assertTrue(path.size() >= 5, "positions followed the cart: " + path);
        assertTrue(
                added.getFirst().getX()
                                - path.stream().mapToDouble(x -> x).min().orElseThrow()
                        > 5,
                "" + path);

        long gone = bot.packets().mark();
        lobby(network, "train destroyall");
        pause(1000);
        assertTrue(
                bot.packets().since(gone).stream()
                        .map(PacketEntry::packet)
                        .filter(ClientboundRemoveEntitiesPacket.class::isInstance)
                        .flatMapToInt(p -> Arrays.stream(((ClientboundRemoveEntitiesPacket) p).getEntityIds()))
                        .anyMatch(id -> id == ids[0]),
                "the model goes with its cart");
    }

    @Test
    void aTrainPassingASignPlaysTheClip(Network network, Bots bots) {
        placeProp(network);
        sign(network, SIGN_X, "[+train]", "panimate", PLACEMENT, "open");
        Bot bot = join(bots, network, BotOptions.named("itTrainSign"));
        long mark = bot.packets().mark();
        assertEquals(0, bells(bot, mark), "before the train");

        spawnTrain(network);
        pause(3000);
        assertTrue(bells(bot, mark) >= 1, "no bell when the train passed");
    }

    @Test
    void theRidersSignPlaysForPassengersOnly(Network network, Bots bots) {
        placeProp(network);
        Bot rider = join(bots, network, BotOptions.named("itTrainRider"));
        Bot bystander = join(bots, network, BotOptions.named("itTrainBystand"));
        // Slow enough to get on before the sign, fast enough to reach it
        sign(network, SPAWN_X, "[train]", "spawn 0.15", "pdTestTrain", "");
        sign(network, SIGN_X, "[+train]", "panimate riders", PLACEMENT, "open");
        long riderMark = rider.packets().mark();
        long bystanderMark = bystander.packets().mark();

        spawnTrain(network);
        pause(500);
        lobby(network, "ride " + rider.name() + " mount @e[type=minecart,limit=1]");
        pause(9000);

        assertTrue(bells(rider, riderMark) >= 1, "no bell for the rider");
        assertEquals(0, bells(bystander, bystanderMark), "bell for someone not on the train");
    }
}
