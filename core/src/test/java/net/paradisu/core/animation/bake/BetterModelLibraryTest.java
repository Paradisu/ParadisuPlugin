package net.paradisu.core.animation.bake;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BetterModelLibraryTest {
    private static final Path FIXTURES = Path.of("..", "tools", "animation-format", "test", "fixtures");

    @Test
    void readsEveryFixtureWithoutAPlugin() throws IOException {
        for (String name : new String[] {"pf_animated", "pf_big", "pf_cube", "pf_multi", "pf_nested"}) {
            var model = BetterModelLibrary.load(name, Files.readAllBytes(FIXTURES.resolve(name + ".bbmodel")));
            assertFalse(model.elements().isEmpty(), name);
            model.animations().forEach((clip, animation) -> {
                System.out.println(name + " " + clip + " " + animation.second() + "s "
                        + animation.animator().values().stream()
                                .map(bone -> bone.name().name() + ":"
                                        + bone.keyframe().size())
                                .toList());
                assertTrue(animation.second() > 0, clip);
            });
        }
    }
}
