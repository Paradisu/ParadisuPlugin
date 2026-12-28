/**
 * Snowstorm-style Java Particle Studio dialog with icon-tabbed contextual controls
 * and a live interactive 60fps Three.js 3D preview viewport.
 */
import type { JavaParticleEffect } from '@paradisu/animation-format';
import { buildEmitterShapeWireframe } from './emitter-shapes.ts';
import {
  getParticleDef,
  PARTICLE_CATEGORIES,
  searchParticles,
  type ParticleCategory,
} from './particle-catalog.ts';
import { PARTICLE_TEMPLATES } from './particle-editor.ts';
import { estimateBakedSpawns, simulateParticlesAt } from './particle-sim.ts';
import { buildParticlePoints, createParticleAtlasTexture, getSpriteThumbnailUrl } from './particle-sprites.ts';

function normalizeDraft(initial: JavaParticleEffect): JavaParticleEffect {
  const draft: JavaParticleEffect = JSON.parse(JSON.stringify(initial));
  if (!draft.data) draft.data = {};
  if (!draft.data.color) draft.data.color = '#38bdf8';
  if (!draft.data.toColor) draft.data.toColor = '#ec4899';
  if (draft.data.scale === undefined) draft.data.scale = 1;
  if (draft.data.power === undefined) draft.data.power = 1;
  if (draft.data.roll === undefined) draft.data.roll = 0;
  if (draft.data.delay === undefined) draft.data.delay = 0;
  if (!draft.data.colorGradient) draft.data.colorGradient = [];
  if (!draft.emitter.shape.offset) draft.emitter.shape.offset = [0, 0, 0];
  if (!draft.emitter.shape.halfExtents) draft.emitter.shape.halfExtents = [0.5, 0.5, 0.5];
  if (!draft.emitter.shape.endOffset) draft.emitter.shape.endOffset = [0, 1, 0];
  if (draft.emitter.shape.radius === undefined) draft.emitter.shape.radius = 0.5;
  if (!draft.emitter.shape.plane) draft.emitter.shape.plane = 'xz';
  if (!draft.motion.vector) draft.motion.vector = [0, 1, 0];
  if (draft.motion.speed === undefined) draft.motion.speed = 0.1;
  if (draft.motion.spread === undefined) draft.motion.spread = 15;
  if (draft.motion.gravity === undefined) draft.motion.gravity = 0;
  if (draft.motion.drag === undefined) draft.motion.drag = 0;
  if (draft.motion.orbitSpeed === undefined) draft.motion.orbitSpeed = 0;
  if (draft.motion.particleLifetime === undefined) draft.motion.particleLifetime = 1;
  if (draft.motion.sampleIntervalTicks === undefined) draft.motion.sampleIntervalTicks = 2;
  if (draft.seed === undefined) draft.seed = 1337;
  return draft;
}

const BTN_RESET = 'min-width:0; height:auto; line-height:1.3; box-sizing:border-box;';

const STUDIO_TEMPLATE = `
<div style="display:flex; flex-direction:column; width:100%; max-width:100%; height:min(580px, 72vh); font-size:12px; color:var(--color-text); user-select:none; overflow:hidden; box-sizing:border-box;">
  <!-- Top Header -->
  <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; border-bottom:1px solid var(--color-border); background:var(--color-dark); flex-shrink:0;">
    <div style="display:flex; align-items:center; gap:8px; min-width:0;">
      <strong style="letter-spacing:0.4px; white-space:nowrap;">PARTICLE STUDIO</strong>
      <input type="text" v-model="draft.name" placeholder="Preset name" style="width:160px; padding:3px 6px; background:var(--color-back); border:1px solid var(--color-border); color:var(--color-text);" />
    </div>
    <div style="display:flex; align-items:center; gap:8px; flex-shrink:0;">
      <span style="opacity:0.75; font-size:11px;">{{ currentDef.label }} ({{ currentDef.dataKind }})</span>
      <button @click="randomizeSeed" title="Randomize Seed" style="${BTN_RESET} padding:3px 8px; display:inline-flex; align-items:center; gap:4px;">
        <i class="material-icons" style="font-size:14px;">casino</i> Seed: {{ draft.seed }}
      </button>
    </div>
  </div>

  <!-- Split Body -->
  <div style="display:flex; flex:1; min-height:0; min-width:0; overflow:hidden;">
    <!-- Left Tabbed Controls -->
    <div style="width:340px; flex-shrink:0; display:flex; flex-direction:column; border-right:1px solid var(--color-border); background:var(--color-ui); min-height:0;">
      <!-- Tab Bar -->
      <div style="display:flex; border-bottom:1px solid var(--color-border); background:var(--color-dark); flex-shrink:0;">
        <button v-for="t in tabs" :key="t.id" @click="activeTab=t.id"
          :style="{flex:'1 1 0', minWidth:0, height:'auto', lineHeight:'1.2', padding:'7px 2px', border:'none', borderBottom: activeTab===t.id ? '2px solid var(--color-accent)' : '2px solid transparent', background:'transparent', cursor:'pointer', fontSize:'11px', fontWeight: activeTab===t.id ? 'bold' : 'normal', display:'flex', alignItems:'center', justifyContent:'center', gap:'3px'}">
          <i class="material-icons" style="font-size:14px;">{{ t.icon }}</i>
          <span>{{ t.label }}</span>
        </button>
      </div>

      <!-- Scrollable Tab Body -->
      <div style="flex:1; overflow-y:auto; overflow-x:hidden; padding:10px;">
        <!-- TAB 1: QUICK SETUP -->
        <div v-if="activeTab==='quick'">
          <div style="font-weight:bold; margin-bottom:6px; opacity:0.8; font-size:11px;">TEMPLATES</div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:12px;">
            <button v-for="tpl in templateList" :key="tpl.id" @click="applyTemplate(tpl.id)"
              style="${BTN_RESET} width:100%; text-align:left; padding:7px 8px; border:1px solid var(--color-border); border-radius:4px; background:var(--color-back); cursor:pointer; display:flex; flex-direction:column; gap:2px; align-items:flex-start;">
              <span style="font-weight:bold; font-size:11px;">{{ tpl.label }}</span>
              <span style="font-size:10px; opacity:0.68;">{{ tpl.hint }}</span>
            </button>
          </div>

          <div style="font-weight:bold; margin-bottom:6px; opacity:0.8; font-size:11px;">SHAPE</div>
          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:4px; margin-bottom:12px;">
            <button v-for="s in shapeOptions" :key="s.id" @click="draft.emitter.shape.type=s.id"
              :style="chipStyle(draft.emitter.shape.type===s.id)">
              {{ s.label }}
            </button>
          </div>

          <div style="font-weight:bold; margin-bottom:6px; opacity:0.8; font-size:11px;">TIMING</div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; margin-bottom:10px;">
            <button @click="draft.emitter.rateMode='instant'" :style="chipStyle(draft.emitter.rateMode==='instant')">Burst</button>
            <button @click="draft.emitter.rateMode='steady'" :style="chipStyle(draft.emitter.rateMode==='steady')">Steady</button>
          </div>

          <label style="display:block; margin-bottom:8px;">
            Count ({{ draft.emitter.rateMode==='instant' ? 'per burst' : 'per sec' }}): <strong>{{ draft.emitter.count }}</strong>
            <input type="range" min="1" max="200" step="1" v-model.number="draft.emitter.count" style="width:100%;" />
          </label>
          <label style="display:block; margin-bottom:8px;">
            Speed (blocks/tick): <strong>{{ Number(draft.motion.speed).toFixed(2) }}</strong>
            <input type="range" min="0" max="1.5" step="0.02" v-model.number="draft.motion.speed" style="width:100%;" />
          </label>
          <label v-if="draft.emitter.rateMode==='steady'" style="display:block; margin-bottom:8px;">
            Duration (s): <strong>{{ Number(draft.emitter.duration).toFixed(1) }}</strong>
            <input type="range" min="0.1" max="10" step="0.1" v-model.number="draft.emitter.duration" style="width:100%;" />
          </label>
        </div>

        <!-- TAB 2: PARTICLE & APPEARANCE -->
        <div v-if="activeTab==='particle'">
          <input type="text" v-model="searchQuery" placeholder="Search 128 Java particles…" style="width:100%; margin-bottom:6px; padding:4px 6px; box-sizing:border-box;" />
          <div style="display:flex; flex-wrap:wrap; gap:3px; margin-bottom:8px;">
            <button v-for="c in categories" :key="c.id" @click="selectedCategory=c.id"
              :style="{minWidth:0, height:'auto', lineHeight:'1.2', padding:'3px 6px', fontSize:'10px', border:'1px solid var(--color-border)', borderRadius:'3px', background: selectedCategory===c.id ? 'var(--color-accent)' : 'var(--color-back)', color: selectedCategory===c.id ? '#fff' : 'inherit', cursor:'pointer'}">
              {{ c.label }}
            </button>
          </div>

          <div style="max-height:175px; overflow-y:auto; border:1px solid var(--color-border); border-radius:4px; background:var(--color-back); margin-bottom:10px;">
            <div v-for="p in filteredParticles" :key="p.id" @click="selectParticle(p.id)"
              :style="{display:'flex', alignItems:'center', gap:'8px', padding:'4px 6px', cursor:'pointer', background: draft.particle===p.id ? 'var(--color-selected)' : 'transparent', borderBottom:'1px solid rgba(255,255,255,0.04)'}">
              <img :src="thumb(p.sprite, p.defaultColor)" width="16" height="16" style="image-rendering:pixelated;" />
              <div style="flex:1; min-width:0;">
                <div style="font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">{{ p.label }}</div>
                <div style="font-size:10px; opacity:0.65;">{{ p.id }}</div>
              </div>
              <span v-if="p.dataKind!=='void'" style="font-size:9px; padding:1px 4px; border-radius:3px; background:rgba(56,189,248,0.2); color:#38bdf8;">{{ p.dataKind }}</span>
            </div>
          </div>

          <!-- Contextual Data Controls -->
          <div style="border-top:1px solid var(--color-border); padding-top:8px;">
            <div v-if="currentDef.dataKind==='dust' || currentDef.dataKind==='dust_transition'">
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:8px;">
                <label>From Color <input type="color" v-model="draft.data.color" style="width:100%; height:28px;" /></label>
                <label v-if="currentDef.dataKind==='dust_transition'">To Color <input type="color" v-model="draft.data.toColor" style="width:100%; height:28px;" /></label>
              </div>
              <label style="display:block; margin-bottom:8px;">
                Dust Scale (0.1–4.0): <strong>{{ Number(draft.data.scale).toFixed(1) }}</strong>
                <input type="range" min="0.1" max="4" step="0.1" v-model.number="draft.data.scale" style="width:100%;" />
              </label>
            </div>

            <div v-else-if="currentDef.dataKind==='color' || currentDef.dataKind==='spell' || currentDef.dataKind==='trail'">
              <label style="display:block; margin-bottom:8px;">Color <input type="color" v-model="draft.data.color" style="width:100%; height:28px;" /></label>
              <label v-if="currentDef.dataKind==='spell'" style="display:block; margin-bottom:8px;">
                Spell Power: <strong>{{ Number(draft.data.power).toFixed(2) }}</strong>
                <input type="range" min="0.1" max="3" step="0.1" v-model.number="draft.data.power" style="width:100%;" />
              </label>
            </div>

            <div v-else-if="currentDef.dataKind==='block'">
              <label style="display:block; margin-bottom:8px;">Block ID
                <input type="text" v-model="draft.data.block" placeholder="minecraft:stone" style="width:100%; padding:4px; box-sizing:border-box;" />
              </label>
            </div>

            <div v-else-if="currentDef.dataKind==='item'">
              <label style="display:block; margin-bottom:8px;">Item ID
                <input type="text" v-model="draft.data.item" placeholder="minecraft:diamond" style="width:100%; padding:4px; box-sizing:border-box;" />
              </label>
            </div>

            <div v-else-if="currentDef.dataKind==='float'">
              <label style="display:block; margin-bottom:8px;">
                {{ draft.particle.includes('dragon') ? 'Power' : 'Roll (rad)' }}: <strong>{{ Number(draft.data.roll).toFixed(2) }}</strong>
                <input type="range" min="0" max="6.28" step="0.1" v-model.number="draft.data.roll" style="width:100%;" />
              </label>
            </div>

            <div v-else-if="currentDef.dataKind==='int'">
              <label style="display:block; margin-bottom:8px;">
                Shriek Delay (ticks): <strong>{{ draft.data.delay }}</strong>
                <input type="range" min="0" max="60" step="1" v-model.number="draft.data.delay" style="width:100%;" />
              </label>
            </div>

            <div v-else style="font-size:11px; opacity:0.75; margin-bottom:8px;">
              Native Java particle: lifetime {{ currentDef.lifetimeTicks[0] }}–{{ currentDef.lifetimeTicks[1] }} ticks, gravity {{ currentDef.gravity }}, friction {{ currentDef.friction }}.
            </div>

            <label style="display:flex; align-items:center; gap:6px; margin-top:6px;">
              <input type="checkbox" v-model="draft.force" /> Long-distance visibility (force 512 blocks)
            </label>
          </div>
        </div>

        <!-- TAB 3: EMITTER RATE -->
        <div v-if="activeTab==='rate'">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:10px;">
            <button @click="draft.emitter.rateMode='instant'" :style="chipStyle(draft.emitter.rateMode==='instant')">Instant Burst</button>
            <button @click="draft.emitter.rateMode='steady'" :style="chipStyle(draft.emitter.rateMode==='steady')">Steady Rate</button>
          </div>
          <label style="display:block; margin-bottom:8px;">
            Count ({{ draft.emitter.rateMode==='instant' ? 'total burst' : 'particles/sec' }}): <strong>{{ draft.emitter.count }}</strong>
            <input type="range" min="1" max="300" step="1" v-model.number="draft.emitter.count" style="width:100%;" />
          </label>
          <label v-if="draft.emitter.rateMode==='steady'" style="display:block; margin-bottom:8px;">
            Emitter Duration (seconds): <strong>{{ Number(draft.emitter.duration).toFixed(2) }}</strong>
            <input type="range" min="0.05" max="15" step="0.05" v-model.number="draft.emitter.duration" style="width:100%;" />
          </label>
          <label style="display:block; margin-bottom:8px;">
            Max Particles Cap: <strong>{{ draft.emitter.maxParticles }}</strong>
            <input type="range" min="1" max="500" step="5" v-model.number="draft.emitter.maxParticles" style="width:100%;" />
          </label>
          <label style="display:block; margin-bottom:8px;">
            Deterministic Seed
            <div style="display:flex; gap:6px; margin-top:3px;">
              <input type="number" v-model.number="draft.seed" style="flex:1; padding:3px; min-width:0;" />
              <button @click="randomizeSeed" style="${BTN_RESET} padding:4px 8px;">Random</button>
            </div>
          </label>
        </div>

        <!-- TAB 4: EMITTER SHAPE -->
        <div v-if="activeTab==='shape'">
          <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:4px; margin-bottom:12px;">
            <button v-for="s in shapeOptions" :key="s.id" @click="draft.emitter.shape.type=s.id"
              :style="chipStyle(draft.emitter.shape.type===s.id)">
              {{ s.label }}
            </button>
          </div>

          <div v-if="draft.emitter.shape.type==='sphere' || draft.emitter.shape.type==='disc' || draft.emitter.shape.type==='ring'">
            <label style="display:block; margin-bottom:8px;">
              Radius (blocks): <strong>{{ Number(draft.emitter.shape.radius).toFixed(2) }}</strong>
              <input type="range" min="0.05" max="8" step="0.05" v-model.number="draft.emitter.shape.radius" style="width:100%;" />
            </label>
          </div>

          <div v-if="draft.emitter.shape.type==='box'" style="margin-bottom:8px;">
            <div style="font-weight:bold; margin-bottom:4px;">Half Extents (blocks)</div>
            <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px;">
              <label>X <input type="number" step="0.1" min="0" max="16" v-model.number="draft.emitter.shape.halfExtents[0]" style="width:100%; box-sizing:border-box;" /></label>
              <label>Y <input type="number" step="0.1" min="0" max="16" v-model.number="draft.emitter.shape.halfExtents[1]" style="width:100%; box-sizing:border-box;" /></label>
              <label>Z <input type="number" step="0.1" min="0" max="16" v-model.number="draft.emitter.shape.halfExtents[2]" style="width:100%; box-sizing:border-box;" /></label>
            </div>
          </div>

          <div v-if="draft.emitter.shape.type==='disc' || draft.emitter.shape.type==='ring'" style="margin-bottom:8px;">
            <div style="font-weight:bold; margin-bottom:4px;">Plane</div>
            <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:4px;">
              <button @click="draft.emitter.shape.plane='xz'" :style="chipStyle(draft.emitter.shape.plane==='xz')">XZ (Flat)</button>
              <button @click="draft.emitter.shape.plane='xy'" :style="chipStyle(draft.emitter.shape.plane==='xy')">XY (Front)</button>
              <button @click="draft.emitter.shape.plane='yz'" :style="chipStyle(draft.emitter.shape.plane==='yz')">YZ (Side)</button>
            </div>
          </div>

          <div v-if="draft.emitter.shape.type==='line'" style="margin-bottom:8px;">
            <div style="font-weight:bold; margin-bottom:4px;">End Offset (blocks)</div>
            <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px;">
              <label>X <input type="number" step="0.1" v-model.number="draft.emitter.shape.endOffset[0]" style="width:100%; box-sizing:border-box;" /></label>
              <label>Y <input type="number" step="0.1" v-model.number="draft.emitter.shape.endOffset[1]" style="width:100%; box-sizing:border-box;" /></label>
              <label>Z <input type="number" step="0.1" v-model.number="draft.emitter.shape.endOffset[2]" style="width:100%; box-sizing:border-box;" /></label>
            </div>
          </div>

          <label v-if="draft.emitter.shape.type==='sphere' || draft.emitter.shape.type==='box' || draft.emitter.shape.type==='disc'"
            style="display:flex; align-items:center; gap:6px; margin-bottom:10px;">
            <input type="checkbox" v-model="draft.emitter.shape.surfaceOnly" /> Emit on surface / edge only
          </label>

          <div style="font-weight:bold; margin-bottom:4px;">Shape Center Offset (blocks)</div>
          <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px;">
            <label>X <input type="number" step="0.1" v-model.number="draft.emitter.shape.offset[0]" style="width:100%; box-sizing:border-box;" /></label>
            <label>Y <input type="number" step="0.1" v-model.number="draft.emitter.shape.offset[1]" style="width:100%; box-sizing:border-box;" /></label>
            <label>Z <input type="number" step="0.1" v-model.number="draft.emitter.shape.offset[2]" style="width:100%; box-sizing:border-box;" /></label>
          </div>
        </div>

        <!-- TAB 5: MOTION & PHYSICS -->
        <div v-if="activeTab==='motion'">
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:10px;">
            <button @click="draft.motion.mode='velocity'" :style="chipStyle(draft.motion.mode==='velocity')">Native Velocity</button>
            <button @click="draft.motion.mode='parametric'" :style="chipStyle(draft.motion.mode==='parametric')">Baked Trajectory</button>
          </div>

          <div style="font-weight:bold; margin-bottom:4px;">Direction</div>
          <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:4px; margin-bottom:8px;">
            <button @click="draft.motion.direction='outward'" :style="chipStyle(draft.motion.direction==='outward')">Outward</button>
            <button @click="draft.motion.direction='inward'" :style="chipStyle(draft.motion.direction==='inward')">Inward</button>
            <button @click="draft.motion.direction='custom'" :style="chipStyle(draft.motion.direction==='custom')">Custom</button>
          </div>

          <div v-if="draft.motion.direction==='custom'" style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px; margin-bottom:8px;">
            <label>Dir X <input type="number" step="0.1" v-model.number="draft.motion.vector[0]" style="width:100%; box-sizing:border-box;" /></label>
            <label>Dir Y <input type="number" step="0.1" v-model.number="draft.motion.vector[1]" style="width:100%; box-sizing:border-box;" /></label>
            <label>Dir Z <input type="number" step="0.1" v-model.number="draft.motion.vector[2]" style="width:100%; box-sizing:border-box;" /></label>
          </div>

          <label style="display:block; margin-bottom:8px;">
            Speed (blocks/tick): <strong>{{ Number(draft.motion.speed).toFixed(2) }}</strong>
            <input type="range" min="0" max="2" step="0.02" v-model.number="draft.motion.speed" style="width:100%;" />
          </label>
          <label style="display:block; margin-bottom:8px;">
            Spread (degrees): <strong>{{ draft.motion.spread }}°</strong>
            <input type="range" min="0" max="180" step="1" v-model.number="draft.motion.spread" style="width:100%;" />
          </label>

          <div v-if="draft.motion.mode==='parametric'" style="border-top:1px solid var(--color-border); padding-top:8px;">
            <label style="display:block; margin-bottom:8px;">
              Gravity (blocks/s²): <strong>{{ draft.motion.gravity }}</strong>
              <input type="range" min="-20" max="20" step="0.5" v-model.number="draft.motion.gravity" style="width:100%;" />
            </label>
            <label style="display:block; margin-bottom:8px;">
              Drag: <strong>{{ Number(draft.motion.drag).toFixed(2) }}</strong>
              <input type="range" min="0" max="1" step="0.05" v-model.number="draft.motion.drag" style="width:100%;" />
            </label>
            <label style="display:block; margin-bottom:8px;">
              Orbit Speed (deg/s): <strong>{{ draft.motion.orbitSpeed }}°</strong>
              <input type="range" min="-720" max="720" step="15" v-model.number="draft.motion.orbitSpeed" style="width:100%;" />
            </label>
            <label style="display:block; margin-bottom:8px;">
              Particle Lifetime (s): <strong>{{ Number(draft.motion.particleLifetime).toFixed(2) }}</strong>
              <input type="range" min="0.1" max="5" step="0.1" v-model.number="draft.motion.particleLifetime" style="width:100%;" />
            </label>
            <label style="display:block; margin-bottom:8px;">
              Sample Interval (ticks): <strong>{{ draft.motion.sampleIntervalTicks }}</strong>
              <input type="range" min="1" max="10" step="1" v-model.number="draft.motion.sampleIntervalTicks" style="width:100%;" />
            </label>
          </div>
          <div v-else style="font-size:11px; opacity:0.72; padding:6px; border-radius:4px; background:var(--color-back);">
            Native Velocity uses Minecraft's real client physics for <code>{{ draft.particle }}</code> (lightweight: 1 packet per particle).
          </div>
        </div>
      </div>
    </div>

    <!-- Right Live 3D Preview Viewport -->
    <div style="flex:1; display:flex; flex-direction:column; background:#15181e; position:relative; min-width:0; min-height:0; overflow:hidden;">
      <canvas ref="canvas" style="flex:1; width:100%; height:100%; min-height:0; display:block; cursor:grab;"></canvas>
      <div style="position:absolute; top:8px; left:10px; pointer-events:none; font-size:11px; font-variant-numeric:tabular-nums; background:rgba(21,24,30,0.72); padding:3px 7px; border-radius:4px; color:rgba(255,255,255,0.85);">
        {{ simTime.toFixed(2) }}s · Active: <strong>{{ activeCount }}</strong> · Baked:
        <strong :style="{color: bakedCount >= 500 ? '#f87171' : '#38bdf8'}">{{ bakedCount }}/500</strong>
      </div>

      <!-- Bottom Transport Bar -->
      <div style="display:flex; align-items:center; flex-wrap:nowrap; gap:6px; padding:6px 8px; background:var(--color-dark); border-top:1px solid var(--color-border); font-size:11px; flex-shrink:0; overflow-x:auto;">
        <button @click="playing=!playing" style="${BTN_RESET} padding:4px 8px; display:inline-flex; align-items:center; gap:3px; flex-shrink:0;">
          <i class="material-icons" style="font-size:14px;">{{ playing ? 'pause' : 'play_arrow' }}</i>
          {{ playing ? 'Pause' : 'Play' }}
        </button>
        <button @click="simTime=0" style="${BTN_RESET} padding:4px 8px; display:inline-flex; align-items:center; gap:3px; flex-shrink:0;">
          <i class="material-icons" style="font-size:14px;">replay</i>
          Restart
        </button>
        <label style="display:inline-flex; align-items:center; gap:3px; white-space:nowrap;"><input type="checkbox" v-model="looping" /> Loop</label>
        <label style="display:inline-flex; align-items:center; gap:3px; white-space:nowrap;"><input type="checkbox" v-model="showShape" /> Shape</label>
        <label style="display:inline-flex; align-items:center; gap:3px; white-space:nowrap;"><input type="checkbox" v-model="showGrid" /> Grid</label>
        <button @click="resetCamera" style="${BTN_RESET} padding:4px 8px; margin-left:auto; flex-shrink:0;">Reset View</button>
      </div>
    </div>
  </div>
</div>
`;

/** Opens the Snowstorm-style Java Particle Studio with live 3D WebGL preview. */
export function openParticleStudioDialog(
  initial: JavaParticleEffect,
  onSave: (effect: JavaParticleEffect) => void,
): void {
  const draft = normalizeDraft(initial);
  let rafId = 0;
  let renderer: THREE.WebGLRenderer | undefined;
  let atlasTex: THREE.CanvasTexture | undefined;
  let pointsObj: THREE.Points | undefined;
  let shapeObj: THREE.LineSegments | undefined;
  let lastShapeKey = '';
  let lastFrameMs = 0;

  // Orbit camera state
  let yaw = 0.7;
  let pitch = 0.45;
  let distance = 5.5;
  let dragging = false;
  let lastMouseX = 0;
  let lastMouseY = 0;

  const state = {
    draft,
    activeTab: 'quick' as 'quick' | 'particle' | 'rate' | 'shape' | 'motion',
    searchQuery: '',
    selectedCategory: 'all' as ParticleCategory | 'all',
    playing: true,
    looping: true,
    showShape: true,
    showGrid: true,
    simTime: 0,
    activeCount: 0,
    tabs: [
      { id: 'quick', icon: 'auto_fix_high', label: 'Quick' },
      { id: 'particle', icon: 'palette', label: 'Look' },
      { id: 'rate', icon: 'schedule', label: 'Rate' },
      { id: 'shape', icon: 'category', label: 'Shape' },
      { id: 'motion', icon: 'air', label: 'Motion' },
    ],
    categories: PARTICLE_CATEGORIES,
    shapeOptions: [
      { id: 'point', label: 'Point' },
      { id: 'sphere', label: 'Sphere' },
      { id: 'box', label: 'Box' },
      { id: 'disc', label: 'Disc' },
      { id: 'ring', label: 'Ring' },
      { id: 'line', label: 'Line' },
    ],
    templateList: [
      { id: 'flame_fountain', label: 'Flame Fountain', hint: 'Parametric fire arc' },
      { id: 'magic_spiral', label: 'Magic Spiral', hint: 'Orbiting dust gradient' },
      { id: 'dust_burst', label: 'Dust Burst', hint: 'Color transition sphere' },
      { id: 'ring_shockwave', label: 'Ring Shockwave', hint: 'End rod ring burst' },
      { id: 'campfire_smoke', label: 'Campfire Smoke', hint: 'Slow rising plume' },
      { id: 'rain_shower', label: 'Rain Shower', hint: 'Falling water box' },
      { id: 'portal_vortex', label: 'Portal Vortex', hint: 'Inward portal pull' },
      { id: 'cherry_blossom', label: 'Cherry Blossom', hint: 'Drifting pink leaves' },
    ],
  };

  function cleanup(): void {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    if (pointsObj) {
      pointsObj.geometry.dispose();
      pointsObj.material.dispose();
      pointsObj = undefined;
    }
    if (shapeObj) {
      shapeObj.geometry.dispose();
      shapeObj.material.dispose();
      shapeObj = undefined;
    }
    atlasTex?.dispose();
    atlasTex = undefined;
    renderer?.dispose();
    renderer = undefined;
  }

  new Dialog({
    id: 'paradisu_particle_editor',
    title: `Particle Studio: ${draft.name}`,
    width: 960,
    buttons: ['Save Preset', 'Cancel'],
    component: {
      data: () => state,
      computed: {
        currentDef() {
          return getParticleDef(state.draft.particle);
        },
        filteredParticles() {
          return searchParticles(state.searchQuery, state.selectedCategory);
        },
        bakedCount() {
          return estimateBakedSpawns(state.draft);
        },
      },
      methods: {
        chipStyle(active: boolean) {
          return {
            minWidth: 0,
            height: 'auto',
            lineHeight: '1.3',
            padding: '5px 6px',
            border: '1px solid var(--color-border)',
            borderRadius: '4px',
            background: active ? 'var(--color-accent)' : 'var(--color-back)',
            color: active ? '#fff' : 'inherit',
            cursor: 'pointer',
            fontSize: '11px',
            boxSizing: 'border-box',
          };
        },
        thumb(sprite: import('./particle-catalog.ts').SpriteKind, color: string) {
          return getSpriteThumbnailUrl(sprite, color);
        },
        selectParticle(id: string) {
          state.draft.particle = id;
          state.simTime = 0;
        },
        applyTemplate(id: string) {
          const factory = PARTICLE_TEMPLATES[id];
          if (!factory) return;
          const keepName = state.draft.name;
          const loaded = normalizeDraft(factory());
          loaded.name = keepName || loaded.name;
          Object.assign(state.draft, loaded);
          state.simTime = 0;
        },
        randomizeSeed() {
          state.draft.seed = Math.floor(Math.random() * 99999);
        },
        resetCamera() {
          yaw = 0.7;
          pitch = 0.45;
          distance = 5.5;
        },
      },
      mounted(this: { $refs: { canvas?: HTMLCanvasElement } }) {
        const canvas = this.$refs.canvas;
        if (!canvas || typeof THREE === 'undefined' || !THREE.WebGLRenderer) return;
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 100);
        renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        atlasTex = createParticleAtlasTexture();

        const grid = new THREE.GridHelper(12, 12, 0x3b4252, 0x252a34);
        const axes = new THREE.AxesHelper(1.2);
        scene.add(grid);
        scene.add(axes);

        canvas.addEventListener('mousedown', (e: MouseEvent) => {
          dragging = true;
          lastMouseX = e.clientX;
          lastMouseY = e.clientY;
        });
        window.addEventListener('mouseup', () => (dragging = false));
        window.addEventListener('mousemove', (e: MouseEvent) => {
          if (!dragging) return;
          yaw -= (e.clientX - lastMouseX) * 0.008;
          pitch = Math.max(-1.4, Math.min(1.4, pitch + (e.clientY - lastMouseY) * 0.008));
          lastMouseX = e.clientX;
          lastMouseY = e.clientY;
        });
        canvas.addEventListener('wheel', (e: WheelEvent) => {
          e.preventDefault();
          distance = Math.max(1.5, Math.min(25, distance * (e.deltaY > 0 ? 1.1 : 0.9)));
        }, { passive: false });

        lastFrameMs = performance.now();
        const tick = (now: number) => {
          rafId = requestAnimationFrame(tick);
          const dt = Math.min(0.1, (now - lastFrameMs) / 1000);
          lastFrameMs = now;

          const rect = canvas.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0 && renderer) {
            renderer.setSize(rect.width, rect.height, false);
            camera.aspect = rect.width / rect.height;
            camera.updateProjectionMatrix();
          }

          if (state.playing) {
            const def = getParticleDef(state.draft.particle);
            const maxLife = state.draft.motion.mode === 'parametric'
              ? (state.draft.motion.particleLifetime ?? 1)
              : def.lifetimeTicks[1] / 20;
            const totalLoop = Math.max(1.2, (state.draft.emitter.duration ?? 0) + maxLife + 0.4);
            state.simTime += dt;
            if (state.simTime > totalLoop) {
              state.simTime = state.looping ? 0 : totalLoop;
            }
          }

          grid.visible = state.showGrid;
          axes.visible = state.showGrid;

          // Sync shape wireframe
          const shapeKey = JSON.stringify({ s: state.draft.emitter.shape, d: state.draft.motion.direction, v: state.draft.motion.vector, vis: state.showShape });
          if (shapeKey !== lastShapeKey) {
            lastShapeKey = shapeKey;
            if (shapeObj) {
              scene.remove(shapeObj);
              shapeObj.geometry.dispose();
              shapeObj.material.dispose();
              shapeObj = undefined;
            }
            if (state.showShape) {
              shapeObj = buildEmitterShapeWireframe(state.draft, 1, '#38bdf8', 0.75, false);
              scene.add(shapeObj);
            }
          }

          // Simulate & render particles
          if (pointsObj) {
            scene.remove(pointsObj);
            pointsObj.geometry.dispose();
            pointsObj.material.dispose();
            pointsObj = undefined;
          }
          const sim = simulateParticlesAt(state.draft, state.simTime);
          state.activeCount = sim.length;
          if (sim.length > 0 && atlasTex) {
            pointsObj = buildParticlePoints(sim, atlasTex, 1, Math.max(200, rect.height));
            scene.add(pointsObj);
          }

          camera.position.set(
            Math.cos(pitch) * Math.sin(yaw) * distance,
            Math.sin(pitch) * distance + 0.6,
            Math.cos(pitch) * Math.cos(yaw) * distance,
          );
          camera.lookAt(new THREE.Vector3(0, 0.5, 0));
          renderer?.render(scene, camera);
        };
        rafId = requestAnimationFrame(tick);
      },
      destroyed() {
        cleanup();
      },
      template: STUDIO_TEMPLATE,
    },
    onConfirm() {
      cleanup();
      const result: JavaParticleEffect = JSON.parse(JSON.stringify(state.draft));
      result.name = (result.name || 'particle').trim() || 'particle';
      onSave(result);
    },
    onCancel() {
      cleanup();
    },
  }).show();
}
