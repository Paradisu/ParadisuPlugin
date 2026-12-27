package net.paradisu.core.animation;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.OptionalLong;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TriggerTest {
    private static TriggerSpec spec(String extra) {
        return TriggerSpec.parseList("[{\"type\":\"proximity\",\"clip\":\"open\"" + extra + "}]")
                .getFirst();
    }

    @Test
    void fillsInDefaults() {
        var spec = spec("");
        assertEquals("all", spec.audience());
        assertEquals(TriggerSpec.Mode.RESTART, spec.mode());
        assertEquals(Duration.ZERO, spec.cooldown());
        assertEquals(5, spec.radius());
    }

    @Test
    void refusesBrokenTriggers() {
        for (String json : List.of(
                "{}",
                "nonsense",
                "[1]",
                "[{\"clip\":\"a\"}]",
                "[{\"type\":\"loop\",\"clip\":\"a\",\"mode\":\"no\"}]")) {
            assertThrows(IllegalArgumentException.class, () -> TriggerSpec.parseList(json), json);
        }
        assertThrows(IllegalArgumentException.class, () -> spec(",\"radius\":-1"));
    }

    @Test
    void holdsTheCooldown() {
        var gate = new TriggerGate<String>();
        var spec = spec(",\"cooldown\":1");
        long second = 1_000_000_000L;
        assertEquals(OptionalLong.of(0), gate.fire("a", 0, spec, 10));
        assertEquals(OptionalLong.empty(), gate.fire("a", second - 1, spec, 10));
        assertEquals(OptionalLong.of(0), gate.fire("a", second, spec, 10));
        assertEquals(OptionalLong.of(0), gate.fire("b", 1, spec, 10));
    }

    @Test
    void appliesModesWhileRunning() {
        var gate = new TriggerGate<String>();
        gate.fire("i", 0, spec(",\"mode\":\"ignore\""), 100);
        assertTrue(gate.fire("i", 99, spec(",\"mode\":\"ignore\""), 100).isEmpty());
        assertTrue(gate.fire("i", 100, spec(",\"mode\":\"ignore\""), 100).isPresent());

        var queue = spec(",\"mode\":\"queue\"");
        gate.fire("q", 0, queue, 100);
        assertEquals(OptionalLong.of(70), gate.fire("q", 30, queue, 100));
        assertEquals(OptionalLong.empty(), gate.fire("q", 40, queue, 100));
        assertEquals(OptionalLong.of(50), gate.fire("q", 150, queue, 100));

        gate.fire("r", 0, spec(""), 100);
        assertEquals(OptionalLong.of(0), gate.fire("r", 1, spec(""), 100));
    }

    @Test
    void readsAnimationData() throws Exception {
        var data = AnimationData.parse("""
                {"formatVersion":1,
                 "animations":{"a":{"length":0.5,"loop":"loop","effects":[
                     {"tick":0,"type":"sound","id":"minecraft:block.note_block.bell"},
                     {"tick":10,"type":"particle","id":"minecraft:flame","locator":"tip"}]}},
                 "triggers":[{"type":"loop","clip":"a"}],
                 "textDisplays":[{"text":"<gold>Hi","offset":[0,2,0]}]}
                """.getBytes(StandardCharsets.UTF_8));
        var clip = data.clips().get("a");
        assertEquals(10, clip.lengthTicks());
        assertEquals(1, clip.effects().at(0, true).size());
        assertEquals(2, clip.effects().at(10, true).size());
        assertEquals(1, clip.effects().at(10, false).size());
        assertTrue(clip.effects().at(11, false).isEmpty());
        assertEquals(2, data.texts().getFirst().y());
        assertEquals("a", data.triggers().getFirst().clip());
    }

    @Test
    void reportsEachEntryOnce() {
        var world = UUID.randomUUID();
        var player = UUID.randomUUID();
        var tracker = new EntryTracker<String>();
        tracker.put("door", world, 0, 0, 0, 4);
        var near = List.of(new ViewTracker.Viewer(player, world, 4, 0, 0));
        var edge = List.of(new ViewTracker.Viewer(player, world, 4.9, 0, 0));
        var gone = List.of(new ViewTracker.Viewer(player, world, 5.1, 0, 0));
        assertTrue(tracker.update(edge).isEmpty());
        assertEquals(1, tracker.update(near).size());
        assertTrue(tracker.update(edge).isEmpty());
        assertTrue(tracker.update(near).isEmpty());
        assertTrue(tracker.update(gone).isEmpty());
        assertEquals(1, tracker.update(near).size());
    }
}
