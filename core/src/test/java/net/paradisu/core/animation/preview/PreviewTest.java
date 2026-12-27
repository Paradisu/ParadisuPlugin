package net.paradisu.core.animation.preview;

import com.google.gson.JsonObject;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PreviewTest {
    private final AtomicReference<Instant> now = new AtomicReference<>(Instant.EPOCH);
    private final PreviewSessions sessions = new PreviewSessions(now::get, 2);
    private final UUID artist = UUID.randomUUID();

    private void wait(Duration time) {
        now.set(now.get().plus(time));
    }

    @Test
    void codesWorkOnceAndOnlyForAMinute() {
        String code = sessions.createCode(artist);
        assertEquals(artist, sessions.redeem(code.toLowerCase()).orElseThrow().player());
        assertTrue(sessions.redeem(code).isEmpty());

        String late = sessions.createCode(artist);
        wait(Duration.ofSeconds(60));
        assertTrue(sessions.redeem(late).isEmpty());

        String replaced = sessions.createCode(artist);
        sessions.createCode(artist);
        assertTrue(sessions.redeem(replaced).isEmpty());
    }

    @Test
    void sessionsExpireAndCanBeRevoked() {
        var session = sessions.redeem(sessions.createCode(artist)).orElseThrow();
        assertTrue(sessions.resume(session.token()).isPresent());
        wait(Duration.ofHours(12));
        assertTrue(sessions.resume(session.token()).isEmpty());

        var next = sessions.redeem(sessions.createCode(artist)).orElseThrow();
        assertEquals(1, sessions.revoke(artist::equals).size());
        assertTrue(sessions.resume(next.token()).isEmpty());
    }

    @Test
    void limitsSessionsWithOnePerPlayer() {
        var first = sessions.redeem(sessions.createCode(artist)).orElseThrow();
        var again = sessions.redeem(sessions.createCode(artist)).orElseThrow();
        assertTrue(sessions.resume(first.token()).isEmpty());
        assertTrue(sessions.resume(again.token()).isPresent());
        assertTrue(sessions.redeem(sessions.createCode(UUID.randomUUID())).isPresent());
        assertTrue(sessions.redeem(sessions.createCode(UUID.randomUUID())).isEmpty());
    }

    private static JsonObject update() {
        var message = new JsonObject();
        message.addProperty("name", "lamp");
        message.addProperty("model", "{}");
        message.addProperty("data", "{}");
        message.addProperty("packHash", "0".repeat(40));
        message.addProperty("path", "a".repeat(32));
        message.addProperty("port", 4000);
        return message;
    }

    @Test
    void acceptsAModelWithinTheLimits() {
        assertEquals("lamp", PreviewModel.parse(update()).name());
    }

    @Test
    void refusesAddressesAndBadValues() {
        for (String[] bad : new String[][] {
            {"name", "../x"},
            {"packHash", "abc"},
            {"path", "evil.example/x"},
            {"port", "80"},
            {"port", "70000"},
            {"model", "nonsense"},
            {"data", "[]"}
        }) {
            var message = update();
            message.addProperty(bad[0], bad[1]);
            assertThrows(IllegalArgumentException.class, () -> PreviewModel.parse(message), bad[0] + " " + bad[1]);
        }
    }

    @Test
    void refusesModelsOverTheLimits() {
        var bones = update();
        bones.addProperty("model", "{\"outliner\":[" + "{},".repeat(PreviewModel.MAX_BONES) + "{}]}");
        assertThrows(IllegalArgumentException.class, () -> PreviewModel.parse(bones));

        var effects = update();
        String effect = "{\"tick\":0,\"type\":\"sound\",\"id\":\"a:b\"}";
        effects.addProperty(
                "data",
                "{\"animations\":{\"a\":{\"length\":1,\"effects\":["
                        + (effect + ",").repeat(PreviewModel.MAX_EFFECTS_PER_SECOND)
                        + effect + "]}}}");
        assertThrows(IllegalArgumentException.class, () -> PreviewModel.parse(effects));
    }
}
