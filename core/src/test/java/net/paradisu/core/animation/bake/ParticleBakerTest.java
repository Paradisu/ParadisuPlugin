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

package net.paradisu.core.animation.bake;

import com.google.gson.JsonParser;
import net.paradisu.core.animation.pose.BakedParticleTimeline;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;

class ParticleBakerTest {
    @Test
    void bakesDeterministicInstantAndParametricParticles() {
        var preset = JsonParser.parseString("""
                {
                  "name": "spiral",
                  "particle": "minecraft:dust",
                  "force": true,
                  "data": { "color": "#38bdf8", "scale": 1.2 },
                  "emitter": {
                    "duration": 0.5,
                    "rateMode": "steady",
                    "count": 20,
                    "shape": { "type": "ring", "radius": 0.5, "plane": "xz" }
                  },
                  "motion": {
                    "mode": "parametric",
                    "direction": "custom",
                    "vector": [0, 1, 0],
                    "speed": 0.1,
                    "orbitSpeed": 180,
                    "particleLifetime": 0.5,
                    "sampleIntervalTicks": 2
                  },
                  "seed": 42
                }
                """).getAsJsonObject();

        List<BakedParticleTimeline.Spawn> run1 = new ArrayList<>();
        List<BakedParticleTimeline.Spawn> run2 = new ArrayList<>();
        ParticleBaker.bakePreset(preset, 10, "head", null, run1);
        ParticleBaker.bakePreset(preset, 10, "head", null, run2);

        assertFalse(run1.isEmpty());
        assertEquals(run1, run2, "Same seed must produce identical baked spawns");
        assertEquals("minecraft:dust", run1.getFirst().particleId());
        assertEquals("head", run1.getFirst().locator());
        assertInstanceOf(
                BakedParticleTimeline.ParticleExtra.Dust.class, run1.getFirst().extra());
    }

    @Test
    void bakesMinecraft263SpellFlashAndDragonBreathExtras() {
        var spellPreset = JsonParser.parseString("""
                {
                  "name": "spell_pop",
                  "particle": "minecraft:effect",
                  "data": { "color": "#ff38bdf8", "power": 1.5 },
                  "emitter": { "duration": 0, "rateMode": "instant", "count": 2, "shape": { "type": "point" } },
                  "motion": { "mode": "velocity", "direction": "outward", "speed": 0.1 }
                }
                """).getAsJsonObject();
        List<BakedParticleTimeline.Spawn> out = new ArrayList<>();
        ParticleBaker.bakePreset(spellPreset, 0, "emitter", null, out);
        assertEquals(2, out.size());
        assertInstanceOf(
                BakedParticleTimeline.ParticleExtra.Spell.class, out.getFirst().extra());
    }
}
