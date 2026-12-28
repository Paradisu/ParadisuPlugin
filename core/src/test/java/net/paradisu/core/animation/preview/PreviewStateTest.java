/*
 * The official plugin for the Paradisu server. Copyright (C) 2026 Paradisu. https://paradisu.net
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

package net.paradisu.core.animation.preview;

import net.paradisu.core.animation.pose.Loop;
import org.junit.jupiter.api.Test;

import java.util.concurrent.atomic.AtomicLong;

import static com.google.gson.JsonParser.parseString;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PreviewStateTest {
    private static PreviewState parse(String json) {
        return PreviewState.parse(parseString(json).getAsJsonObject());
    }

    @Test
    void readsATimeline() {
        var state =
                parse("{\"clip\":\"open\",\"time\":1.35,\"playing\":true,\"speed\":0.5,\"loop\":\"hold\",\"seq\":7}");
        assertEquals(new PreviewState("default", "open", 1.35F, true, 0.5F, Loop.HOLD, 7), state);
        assertNull(parse("{\"seq\":8}").clip(), "no clip hands the preview back");
    }

    @Test
    void refusesWhatIsIncompleteOrOutOfRange() {
        for (String json : new String[] {
            "{}",
            "{\"clip\":\"open\",\"seq\":1}",
            "{\"clip\":\"open\",\"time\":-1,\"playing\":false,\"seq\":1}",
            "{\"clip\":\"open\",\"time\":1e99,\"playing\":false,\"seq\":1}",
            "{\"clip\":\"open\",\"time\":1,\"playing\":false,\"speed\":100,\"seq\":1}",
            "{\"clip\":\"open\",\"time\":1,\"playing\":false,\"loop\":\"sideways\",\"seq\":1}",
            "{\"clip\":{},\"time\":1,\"playing\":false,\"seq\":1}"
        }) {
            assertThrows(IllegalArgumentException.class, () -> parse(json), json);
        }
    }

    @Test
    void allowsASecondsWorthAtOnceAndRefills() {
        var now = new AtomicLong();
        var budget = new RateBudget(40, now::get);
        for (int i = 0; i < 40; i++) {
            assertTrue(budget.tryTake());
        }
        assertFalse(budget.tryTake());
        now.addAndGet(100_000_000);
        for (int i = 0; i < 4; i++) {
            assertTrue(budget.tryTake());
        }
        assertFalse(budget.tryTake());
    }
}
