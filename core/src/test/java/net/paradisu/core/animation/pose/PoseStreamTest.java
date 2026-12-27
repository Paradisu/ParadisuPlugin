package net.paradisu.core.animation.pose;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PoseStreamTest {
    private static final int LENGTH = 40;
    /** An arm turning one and a half times around, with a hand on it. */
    private static final int[] PARENTS = {-1, 0};

    /** Does what a client does with updates: glides from what it shows to what it was told. */
    private static final class Client {
        private final float[][] from = new float[2][];
        private final float[][] to = new float[2][];
        private final int[] duration = new int[2];
        private final int[] age = new int[2];

        private void receive(List<PoseStream.Update> updates) {
            for (var update : updates) {
                int bone = update.bone();
                this.from[bone] = this.to[bone] == null ? update.pose() : shown(bone);
                this.to[bone] = update.pose();
                this.duration[bone] = update.ticks();
                this.age[bone] = 0;
            }
        }

        private float[] shown(int bone) {
            if (this.age[bone] >= this.duration[bone]) {
                return this.to[bone];
            }
            float[] blended = new float[Pose.WORLD];
            Pose.blend(this.from[bone], 0, this.to[bone], 0, this.age[bone] / (float) this.duration[bone], blended, 0);
            return blended;
        }

        private void tick() {
            this.age[0]++;
            this.age[1]++;
        }
    }

    /** The arm spins around y, the hand moves along x, and at tick 30 the hand jumps. */
    private static BakedClip clip(String name, Loop loop, float turns) {
        float[] local = new float[(LENGTH + 1) * 2 * Pose.LOCAL];
        boolean[] jumps = new boolean[(LENGTH + 1) * 2];
        for (int tick = 0; tick <= LENGTH; tick++) {
            int arm = tick * 2 * Pose.LOCAL;
            int hand = arm + Pose.LOCAL;
            for (int i = 3; i < 6; i++) {
                local[arm + i] = 1;
                local[hand + i] = 1;
            }
            local[arm + 7] = turns * 360F * tick / LENGTH;
            local[hand] = 1 + (tick >= 30 ? 2 : 0) + Math.min(tick, 20) * 0.05F;
        }
        jumps[30 * 2 + 1] = true;
        return BakedClip.of(
                name,
                LENGTH,
                loop,
                false,
                PARENTS,
                new boolean[] {true, true},
                local,
                new boolean[(LENGTH + 1) * 2],
                jumps);
    }

    private static BakedModel model() {
        float[] rest = new float[2 * Pose.WORLD];
        for (int bone = 0; bone < 2; bone++) {
            rest[bone * Pose.WORLD + 6] = 1;
            for (int i = 7; i < Pose.WORLD; i++) {
                rest[bone * Pose.WORLD + i] = 1;
            }
        }
        return new BakedModel(
                List.of(new BakedModel.Bone("arm", true, 1), new BakedModel.Bone("hand", true, 1)),
                PARENTS,
                rest,
                Map.of(
                        "spin", clip("spin", Loop.LOOP, 1.5F),
                        "once", clip("once", Loop.ONCE, 0.25F)));
    }

    private static void assertShows(Client client, float[] expected, String when) {
        for (int bone = 0; bone < 2; bone++) {
            float[] shown = client.shown(bone);
            assertTrue(Pose.angle(shown, 0, expected, bone * Pose.WORLD) < 0.5F, when + " angle of bone " + bone);
            for (int i = 0; i < 3; i++) {
                assertEquals(expected[bone * Pose.WORLD + i], shown[i], 0.02F, when + " position of bone " + bone);
            }
        }
    }

    private static List<int[]> heard = new ArrayList<>();

    private static Playhead play(PoseStream stream, String clip, float start, float speed, boolean paused) {
        heard = new ArrayList<>();
        return stream.play(
                clip, start, speed, 0, Loop.AS_AUTHORED, paused, (from, to) -> heard.add(new int[] {from, to}));
    }

    private static void run(PoseStream stream, Client client, int ticks) {
        for (int i = 0; i < ticks; i++) {
            stream.advance();
            client.receive(stream.updates());
            client.tick();
        }
    }

    @Test
    void aClientFollowsEveryTickFromFarFewerPackets() {
        var model = model();
        var stream = new PoseStream(model);
        var playhead = play(stream, "spin", 0, 1, false);
        var client = new Client();
        int packets = 0;
        for (int tick = 0; tick < 3 * LENGTH; tick++) {
            stream.advance();
            // Where the animation jumps, or starts over elsewhere, the client is a tick behind
            int inRun = tick % LENGTH;
            if (inRun > 1 && inRun != 30 && inRun != 31) {
                assertShows(client, stream.current(0), "tick " + tick);
            }
            var updates = stream.updates();
            packets += (int) updates.stream().filter(u -> u.bone() == 0).count();
            client.receive(updates);
            client.tick();
        }
        assertEquals((3 * LENGTH - 1) % LENGTH, playhead.position());
        // The hand circles, which a client gliding in straight lines cannot do; the arm only turns
        assertTrue(packets < 3 * LENGTH / 4, "packets " + packets);
    }

    @Test
    void seekingShowsWhatPlayingWould() {
        var played = new PoseStream(model());
        play(played, "spin", 0, 1, false);
        run(played, new Client(), 28);

        var sought = new PoseStream(model());
        var playhead = play(sought, "spin", 0, 1, true);
        var client = new Client();
        run(sought, client, 2);
        playhead.seek(27 / 20F);
        run(sought, client, 1);

        assertArrayEquals(played.current(0), sought.current(0), 1e-5F);
        assertShows(client, played.current(0), "after the seek");
        assertEquals(27 / 20F, playhead.time(), 1e-5F);
    }

    @Test
    void onlyPlayedTimeIsHeard() {
        var stream = new PoseStream(model());
        var playhead = play(stream, "spin", 0, 1, false);
        var client = new Client();
        run(stream, client, 3);
        assertArrayEquals(new int[] {-1, 0}, heard.get(0));
        assertArrayEquals(new int[] {1, 2}, heard.get(2));
        playhead.seek(1);
        run(stream, client, 1);
        assertArrayEquals(new int[] {19, 21}, heard.getLast());
    }

    @Test
    void anAnimationPlayedOnceReturnsToRest() {
        var stream = new PoseStream(model());
        var playhead = play(stream, "once", 0, 2, false);
        var client = new Client();
        run(stream, client, LENGTH / 2 + 1);
        assertEquals(LENGTH, playhead.position());
        assertTrue(!stream.idle());
        run(stream, client, 3);
        assertTrue(stream.idle());
        assertShows(client, model().rest(), "at rest");
    }

    @Test
    void someoneWhoStartsWatchingSeesTheSame() {
        var stream = new PoseStream(model());
        play(stream, "spin", 0, 1, false);
        run(stream, new Client(), 7);

        var late = new Client();
        stream.advance();
        late.receive(stream.snapshot());
        stream.updates();
        late.tick();
        for (int tick = 0; tick < LENGTH; tick++) {
            stream.advance();
            if (tick == 0) {
                late.receive(stream.gliding());
            }
            late.receive(stream.updates());
            late.tick();
        }
        stream.advance();
        assertShows(late, stream.current(0), "a run later");
    }

    @Test
    void swappingTheModelKeepsTheTime() {
        var stream = new PoseStream(model());
        var playhead = play(stream, "spin", 0, 1, false);
        run(stream, new Client(), 11);
        stream.swap(model());
        assertEquals(10, playhead.position());
        assertEquals(2, stream.updates().size(), "everything is sent again");
    }

    @Test
    void stepsJumpAndLongTurnsAreSplit() {
        var clip = model().clips().get("spin");
        int[] hand = clip.keys(1);
        assertTrue(java.util.Arrays.stream(hand).anyMatch(k -> k == 29));
        assertTrue(java.util.Arrays.stream(hand).anyMatch(k -> k == 30));
        int[] arm = clip.keys(0);
        for (int i = 1; i < arm.length; i++) {
            assertTrue((arm[i] - arm[i - 1]) * 13.5F <= 90, "arm turns too far in one step");
        }
    }
}
