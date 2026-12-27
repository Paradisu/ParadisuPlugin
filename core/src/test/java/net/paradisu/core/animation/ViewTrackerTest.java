package net.paradisu.core.animation;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ViewTrackerTest {
    private final UUID world = UUID.randomUUID();
    private final UUID player = UUID.randomUUID();

    private ViewTracker.Viewer at(double x) {
        return new ViewTracker.Viewer(player, world, x, 64, 0);
    }

    private ViewTracker<String> tracker() {
        var tracker = new ViewTracker<String>(48);
        tracker.put("prop", world, 0, 64, 0);
        return tracker;
    }

    private List<ViewTracker.Sight<String>> prop() {
        return List.of(new ViewTracker.Sight<>(player, "prop"));
    }

    @Test
    void showsWithinTheViewDistanceAndHidesBeyondTheMargin() {
        var tracker = tracker();
        assertTrue(tracker.update(List.of(at(50))).visible().isEmpty());
        assertEquals(prop(), tracker.update(List.of(at(48))).visible());
        assertEquals(prop(), tracker.update(List.of(at(56))).visible());
        var gone = tracker.update(List.of(at(57)));
        assertTrue(gone.visible().isEmpty());
        assertEquals(prop(), gone.hidden());
        assertTrue(tracker.update(List.of(at(50))).visible().isEmpty());
    }

    @Test
    void hidesFromViewersWhoLeftOrChangedWorld() {
        var tracker = tracker();
        tracker.update(List.of(at(0)));
        assertEquals(prop(), tracker.update(List.of()).hidden());

        tracker.update(List.of(at(0)));
        var elsewhere = new ViewTracker.Viewer(player, UUID.randomUUID(), 0, 64, 0);
        assertEquals(prop(), tracker.update(List.of(elsewhere)).hidden());
    }

    @Test
    void forgetsViewersAndKeys() {
        var tracker = tracker();
        tracker.update(List.of(at(0)));
        assertEquals(Set.of("prop"), tracker.forget(player));
        assertTrue(tracker.update(List.of(at(52))).visible().isEmpty());

        tracker.update(List.of(at(0)));
        tracker.remove("prop");
        var update = tracker.update(List.of(at(0)));
        assertTrue(update.visible().isEmpty());
        assertTrue(update.hidden().isEmpty());
    }

    @Test
    void findsPointsAcrossCellBorders() {
        var grid = new SpatialGrid<String>();
        grid.put("west", world, -1, 0, -1);
        grid.put("east", world, 33, 0, 33);
        grid.put("far", world, 200, 0, 0);
        assertEquals(Set.of("west", "east"), Set.copyOf(grid.within(world, 16, 0, 16, 30)));
        grid.put("east", world, 300, 0, 0);
        assertEquals(List.of("west"), grid.within(world, 16, 0, 16, 30));
    }
}
