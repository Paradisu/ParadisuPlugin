package net.paradisu.core.animation.bake;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.paradisu.core.animation.pose.BakedModel;
import net.paradisu.core.animation.pose.Loop;
import net.paradisu.core.animation.pose.Pose;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotSame;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

class ModelBakerTest {
    private static final Path FIXTURE =
            Path.of("..", "tools", "animation-format", "test", "fixtures", "pf_nested.bbmodel");
    private static final String BASE = "00000000-0000-4000-8000-000000000001";

    private static JsonObject keyframe(String channel, double time, double x, double y, double z, String kind) {
        var point = new JsonObject();
        point.addProperty("x", x);
        point.addProperty("y", y);
        point.addProperty("z", z);
        var points = new JsonArray();
        points.add(point);
        var keyframe = new JsonObject();
        keyframe.addProperty("channel", channel);
        keyframe.addProperty("time", time);
        keyframe.addProperty("uuid", channel + time);
        keyframe.addProperty("interpolation", kind);
        keyframe.add("data_points", points);
        return keyframe;
    }

    /** The nested fixture, with one animation of its root bone. */
    private static BakedModel bake(String loop, JsonObject... keyframes) throws IOException {
        var model = JsonParser.parseString(Files.readString(FIXTURE)).getAsJsonObject();
        var frames = new JsonArray();
        for (var keyframe : keyframes) {
            frames.add(keyframe);
        }
        var animator = new JsonObject();
        animator.addProperty("name", "base");
        animator.addProperty("type", "bone");
        animator.add("keyframes", frames);
        var animators = new JsonObject();
        animators.add(BASE, animator);
        var animation = new JsonObject();
        animation.addProperty("uuid", "a");
        animation.addProperty("name", "move");
        animation.addProperty("loop", loop);
        animation.addProperty("length", 2);
        animation.add("animators", animators);
        var animations = new JsonArray();
        animations.add(animation);
        model.add("animations", animations);
        return ModelBaker.bake(
                "pf_nested",
                model.toString().getBytes(StandardCharsets.UTF_8),
                Map.of("base", 1F, "arm", 2F, "hand", 1F));
    }

    private static float[] at(BakedModel model, String bone, int tick) {
        float[] world = new float[Pose.WORLD];
        model.clips().get("move").world(model.bone(bone), tick, world, 0);
        return world;
    }

    @Test
    void readsBonesAndTheirItems() throws IOException {
        var model = bake("loop");
        assertEquals(3, model.bones().size());
        assertEquals("hand", model.bones().get(2).name());
        assertEquals(1, model.parents()[2]);
        assertEquals(2F, model.bones().get(1).itemScale());
        // Blockbench's origin of the root, in blocks, with x and z turned around
        assertEquals(-2 / 16F, model.rest()[0], 1e-6F);
        assertEquals(-3 / 16F, model.rest()[2], 1e-6F);
        assertEquals(Loop.LOOP, model.clips().get("move").loop());
        assertEquals(40, model.clips().get("move").lengthTicks());
    }

    @Test
    void childrenFollowTheirParent() throws IOException {
        var model =
                bake("once", keyframe("position", 0, 0, 0, 0, "linear"), keyframe("position", 2, 0, 16, 0, "linear"));
        for (String bone : new String[] {"base", "arm", "hand"}) {
            assertEquals(at(model, bone, 0)[1] + 0.5F, at(model, bone, 20)[1], 1e-4F, bone);
            assertEquals(at(model, bone, 0)[1] + 1, at(model, bone, 40)[1], 1e-4F, bone);
        }
        // Straight motion needs no frames in between
        assertEquals(2, model.clips().get("move").keys(model.bone("hand")).length);
        assertEquals(Loop.ONCE, model.clips().get("move").loop());
    }

    @Test
    void turnsOfMoreThanHalfAreNotShortened() throws IOException {
        var model =
                bake("hold", keyframe("rotation", 0, 0, 0, 0, "linear"), keyframe("rotation", 2, 0, 270, 0, "linear"));
        var quarter = at(model, "base", 10);
        var half = at(model, "base", 20);
        assertEquals(67.5F, Pose.angle(at(model, "base", 0), 0, quarter, 0), 0.5F);
        assertEquals(67.5F, Pose.angle(quarter, 0, half, 0), 0.5F);
        int[] keys = model.clips().get("move").keys(model.bone("base"));
        assertTrue(keys.length >= 4, "a three quarter turn is at least three steps");
    }

    @Test
    void anEditBakesOnlyWhatChanged() throws IOException {
        String before = "{\"animations\":[{\"name\":\"a\",\"length\":1},{\"name\":\"b\",\"length\":1}]}";
        String after = "{\"animations\":[{\"name\":\"a\",\"length\":1},{\"name\":\"b\",\"length\":2}]}";
        assertEquals(
                Set.of("a"),
                ModelBaker.unchangedClips(
                        before.getBytes(StandardCharsets.UTF_8), after.getBytes(StandardCharsets.UTF_8)));

        var model = JsonParser.parseString(Files.readString(FIXTURE)).getAsJsonObject();
        var animation = new JsonObject();
        animation.addProperty("uuid", "a");
        animation.addProperty("name", "move");
        animation.addProperty("length", 2);
        var animations = new JsonArray();
        animations.add(animation);
        model.add("animations", animations);
        byte[] bytes = model.toString().getBytes(StandardCharsets.UTF_8);
        var items = Map.of("base", 1F, "arm", 2F, "hand", 1F);
        var first = ModelBaker.bake("pf_nested", bytes, items);
        var again = ModelBaker.bake("pf_nested", bytes, items, first, Set.of("move"));
        assertSame(first.clips().get("move"), again.clips().get("move"));
        var rescaled = ModelBaker.bake("pf_nested", bytes, Map.of("base", 3F), first, Set.of("move"));
        assertNotSame(first.clips().get("move"), rescaled.clips().get("move"), "other bones");
    }

    @Test
    void steppedKeyframesJump() throws IOException {
        var model = bake("once", keyframe("position", 0, 0, 0, 0, "step"), keyframe("position", 1, 0, 16, 0, "step"));
        var clip = model.clips().get("move");
        float rest = model.rest()[1];
        assertEquals(rest, at(model, "base", 19)[1], 1e-4F);
        assertEquals(rest + 1, at(model, "base", 20)[1], 1e-4F);
        assertTrue(clip.jumps(20, model.bone("base")));
        assertFalse(clip.jumps(10, model.bone("base")));
    }
}
