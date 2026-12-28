/**
 * The Paradisu Blockbench plugin:
 * - Top-level Paradisu menu & multi-mode tabbed artist panel
 * - One-click pairing (`paradisu://pair?...`) & server presets
 * - Multi-tab concurrent in-game preview & synchronized playback
 * - 3D-rigged Text Display nodes with custom resource pack font rendering
 * - Snowstorm-style Java Particle Editor & live viewport simulation
 * - Full Sound authoring, resource pack sound browser & WebAudio preview
 * - Camera nodes with visible 3D spline paths, Look-Through-Camera & in-game camera preview
 */
import {
  defaultParticleEffect,
  type CameraConfig,
  type JavaParticleEffect,
  type ParticleEmitterNodeConfig,
  type TextDisplayConfig,
} from '@paradisu/animation-format';
import { registerAuthoring } from './authoring.ts';
import { CameraNodeRenderer, createCameraNode, readCameraConfig, writeCameraConfig } from './camera-nodes.ts';
import { PreviewClient, type Paired, type Reply } from './client.ts';
import {
  createParticleEmitterNode,
  EmitterNodeRenderer,
  listEmitterKeyframes,
  readEmitterConfig,
  setEmitterOrigin,
  triggerEmitterAtPlayhead,
  writeEmitterConfig,
} from './emitter-nodes.ts';
import { FontRegistry } from './font-loader.ts';
import { type TimelineNow } from './live.ts';
import { marksAt, Overlay } from './overlay.ts';
import { DEFAULT_SERVER_URL, parsePairingInput, upsertPreset, type ServerPreset } from './pairing.ts';
import { importSnowstormDialog, openParticleEditorDialog } from './particle-editor.ts';
import { ParticleOverlay } from './particle-overlay.ts';
import { preparePreview } from './preview.ts';
import { SceneCoordinator, type TabInfo } from './scene.ts';
import { PackServer } from './server.ts';
import { SoundLibrary } from './sound-library.ts';
import { createTextDisplayNode, readTextConfig, TextNodeRenderer, writeTextConfig } from './text-nodes.ts';

interface ModelData {
  triggers: Record<string, string | number>[];
  textDisplays: { text: string; locator?: string; offset?: number[] }[];
  particles: Record<string, JavaParticleEffect>;
}

interface StoredSettings {
  url?: string;
  session?: string;
  packDir?: string;
  presets?: ServerPreset[];
}

const SETTINGS = 'paradisu_preview';
const EDIT_DELAY = 250;
const RETRY_DELAY = 1000;
const MAX_RETRY_DELAY = 10_000;

const client = new PreviewClient();
const overlay = new Overlay();
const particleOverlay = new ParticleOverlay();
const fonts = new FontRegistry();
const sounds = new SoundLibrary();
const textRenderer = new TextNodeRenderer(fonts);
const cameraRenderer = new CameraNodeRenderer();
const emitterRenderer = new EmitterNodeRenderer();

const scene = new SceneCoordinator(
  state => client.send('preview.state', state),
  states => client.send('preview.sync', { states }),
);

const actions: Action[] = [];
let topMenu: BarMenu | undefined;
let unregisterAuthoring: (() => void) | undefined;
let panel: Panel | undefined;
let server: PackServer | undefined;
let port = 0;
let paired: Paired | undefined;
let editTimer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = RETRY_DELAY;
const workingSlots = new Set<string>();
const againSlots = new Set<string>();

const readSettings = (): StoredSettings => JSON.parse(localStorage.getItem(SETTINGS) ?? '{}');
const saveSettings = (patch: Partial<StoredSettings>) =>
  localStorage.setItem(SETTINGS, JSON.stringify({ ...readSettings(), ...patch }));

const animations = () => globalThis.Animation as unknown as BlockbenchAnimations;
const say = (message: string) => Blockbench.showQuickMessage(message, 3000);
const problem = (message: string) => Blockbench.showMessageBox({ title: 'Paradisu', message });
const attempt = (task: () => Promise<unknown>) =>
  task().catch(error => problem(error instanceof Error ? error.message : String(error)));

/** Reactive Vue state for the Paradisu sidebar panel. */
const view = {
  tab: 'scene' as 'scene' | 'inspector' | 'effects' | 'triggers' | 'issues',
  connected: false,
  status: 'Not connected',
  player: '',
  packDir: '',
  attachedCamera: '',
  tabs: [] as { uuid: string; slotId: string; name: string; active: boolean; previewing: boolean; live: boolean; synced: boolean; offset: [number, number, number, number] }[],
  selectedNodeKind: '' as '' | 'text' | 'camera' | 'emitter',
  selectedNodeName: '',
  textCfg: null as TextDisplayConfig | null,
  camCfg: null as CameraConfig | null,
  emitterCfg: null as ParticleEmitterNodeConfig | null,
  emitterOrigin: [0, 0, 0] as [number, number, number],
  emitterKeyframes: [] as { time: number; preset: string }[],
  lookThroughActive: false,
  availableFonts: ['minecraft:default'] as string[],
  boneNames: [] as string[],
  particles: [] as { name: string; particle: string; summary: string }[],
  triggers: [] as { index: number; label: string }[],
  problems: [] as { severity: string; message: string }[],
};

function projectName(proj: BlockbenchProject): string {
  const path = proj.save_path || proj.export_path;
  const file = path ? path.split(/[\\/]/).pop()! : proj.name;
  return file.replace(/\.[^.]*$/, '') || 'model';
}

function modelData(): ModelData {
  const stored = (Project?.paradisu ?? {}) as Partial<ModelData>;
  return {
    triggers: stored.triggers ?? [],
    textDisplays: stored.textDisplays ?? [],
    particles: stored.particles ?? {},
  };
}

function editModelData(edit: (d: ModelData) => void): void {
  if (!Project) return;
  const next = modelData();
  edit(next);
  Project.paradisu = next;
  Project.saved = false;
  refreshView();
  drawViewport();
  sendSoon();
}

function timelineFor(proj: BlockbenchProject): TimelineNow | undefined {
  if (Project && proj.uuid === Project.uuid) {
    const anim = animations().selected;
    if (!anim) return undefined;
    return {
      clip: anim.name,
      time: Timeline.time,
      playing: Timeline.playing,
      speed: Timeline.playback_speed / 100,
      loop: BarItems.looped_animation_playback?.value ? 'loop' : anim.loop,
      length: anim.length,
    };
  }
  const first = proj.animations?.[0];
  if (!first) return undefined;
  return {
    clip: first.name,
    time: 0,
    playing: false,
    speed: 1,
    loop: first.loop,
    length: first.length,
  };
}

function followTimeline(): void {
  if (!client.connected || !Project) return;
  const slot = scene.get(Project.uuid);
  if (!slot?.previewing || !slot.live) return;
  const now = timelineFor(Project);
  if (now && slot.synced) {
    const allTabs: TabInfo[] = (ModelProject?.all ?? [Project]).map(p => ({
      uuid: p.uuid,
      name: projectName(p),
      animation: timelineFor(p),
    }));
    if (scene.syncFrom(Project.uuid, now, allTabs)) return;
  }
  scene.followerFor(Project.uuid, () => (Project ? timelineFor(Project) : undefined)).update();
}

function drawViewport(): void {
  const data = modelData();
  textRenderer.sync();
  cameraRenderer.sync(animations().selected);
  emitterRenderer.sync(data.particles, selectedGroup()?.uuid);
  if (!Project || !Modes.animate) {
    overlay.clear();
    particleOverlay.clear();
    Preview.selected?.render?.();
    return;
  }
  const effects = animations().selected?.animators?.effects;
  const keyframes = effects ? Object.values(effects).flatMap(ch => (Array.isArray(ch) ? ch : [])) : [];
  overlay.draw(marksAt(Timeline.time, keyframes, data.textDisplays), fonts);
  particleOverlay.draw(Timeline.time, keyframes, data.particles);
  Preview.selected?.render?.();
}

function selectedGroup(): BlockbenchGroup | undefined {
  if (Group.first_selected) return Group.first_selected;
  return Array.isArray(Group.selected) ? Group.selected[0] : (Group.selected ?? undefined);
}

function refreshView(): void {
  const openProjects = typeof ModelProject !== 'undefined' && Array.isArray(ModelProject.all)
    ? ModelProject.all
    : Project
      ? [Project]
      : [];
  view.tabs = openProjects.map(p => {
    const slot = scene.ensure(p.uuid, projectName(p));
    return {
      uuid: p.uuid,
      slotId: slot.slotId,
      name: slot.name,
      active: Project?.uuid === p.uuid,
      previewing: slot.previewing,
      live: slot.live,
      synced: slot.synced,
      offset: slot.offset,
    };
  });

  const sel = selectedGroup();
  const tCfg = readTextConfig(sel);
  const cCfg = readCameraConfig(sel);
  const eCfg = readEmitterConfig(sel);
  view.selectedNodeName = sel?.name ?? '';
  if (tCfg) {
    view.selectedNodeKind = 'text';
    view.textCfg = { ...tCfg };
    view.camCfg = null;
    view.emitterCfg = null;
    view.emitterKeyframes = [];
  } else if (cCfg) {
    view.selectedNodeKind = 'camera';
    view.camCfg = { ...cCfg };
    view.textCfg = null;
    view.emitterCfg = null;
    view.emitterKeyframes = [];
  } else if (eCfg && sel) {
    view.selectedNodeKind = 'emitter';
    view.emitterCfg = { ...eCfg };
    view.emitterOrigin = [sel.origin?.[0] ?? 0, sel.origin?.[1] ?? 0, sel.origin?.[2] ?? 0];
    view.emitterKeyframes = listEmitterKeyframes(sel);
    view.textCfg = null;
    view.camCfg = null;
  } else {
    view.selectedNodeKind = '';
    view.textCfg = null;
    view.camCfg = null;
    view.emitterCfg = null;
    view.emitterKeyframes = [];
  }
  view.lookThroughActive = Boolean(sel && cameraRenderer.activeLookThrough === sel.uuid);
  view.availableFonts = fonts.list();
  view.boneNames = Group.all.map(g => g.name);

  const data = modelData();
  view.particles = Object.values(data.particles).map(p => ({
    name: p.name,
    particle: p.particle,
    summary: `${p.emitter.rateMode} ×${p.emitter.count} (${p.emitter.shape.type})`,
  }));
  view.triggers = data.triggers.map((t, index) => ({
    index,
    label: `${t.type}: ${t.clip} (${t.audience ?? 'all'})`,
  }));
  view.packDir = readSettings().packDir ?? '';
}

async function connect(url: string, code: string): Promise<void> {
  if (!server) {
    const net = requireNativeModule('net');
    if (!net) throw new Error('The preview needs network access to serve resource packs');
    const path = requireNativeModule('crypto').randomBytes(16).toString('hex');
    server = new PackServer(net, path);
    port = await server.start();
  }
  clearTimeout(retryTimer);
  scene.stopAll();
  client.close();
  view.connected = false;
  await client.connect(url);
  const stored = readSettings();
  const presetSession = stored.presets?.find(p => p.url === url)?.session ?? stored.session;
  paired = code
    ? await client.request<Paired>('pair', { code })
    : await client.request<Paired>('resume', { session: presetSession });
  const presets = upsertPreset(stored.presets ?? [{ name: 'Local Dev', url: DEFAULT_SERVER_URL }], {
    name: url.includes('127.0.0.1') ? 'Local Dev' : url,
    url,
    session: paired.session,
  });
  saveSettings({ url, session: paired.session, presets });
  retryDelay = RETRY_DELAY;
  view.connected = true;
  view.player = paired.player;
  view.status = `Connected as ${paired.player}`;
  say(view.status);
  // Re-send any previously previewed active project
  if (Project && scene.get(Project.uuid)?.previewing) {
    await previewCurrent(true).catch((err: Error) => (view.status = err.message));
  }
}

function reconnect(): void {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    const { url, session } = readSettings();
    if (!url || !session) return;
    connect(url, '').catch((error: Error) => {
      view.status = error.message;
      if (/pair again/.test(error.message)) return client.close();
      retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY);
      reconnect();
    });
  }, retryDelay);
}

function disconnected(code: number): void {
  scene.stopAll();
  view.connected = false;
  view.attachedCamera = '';
  view.status = 'Disconnected from server';
  say(view.status);
  if (code !== 1000 && code !== 1008) reconnect();
}

function connectDialog(): void {
  const saved = readSettings();
  const presets = saved.presets?.length ? saved.presets : [{ name: 'Local Dev', url: DEFAULT_SERVER_URL }];
  new Dialog({
    id: 'paradisu_pair_dialog',
    title: 'Connect to Paradisu Server',
    form: {
      pairing: {
        label: 'Pairing link or code (from /paradisu animation pair)',
        value: '',
        description: 'Paste paradisu://pair?... or an 8-character code. Leave empty to resume.',
      },
      server: {
        label: 'Server URL (used if pasting a plain code)',
        value: saved.url ?? presets[0].url,
      },
    },
    onConfirm(result) {
      attempt(async () => {
        const parsed = parsePairingInput(String(result.pairing ?? ''), String(result.server ?? DEFAULT_SERVER_URL));
        await connect(parsed.url, parsed.code);
      });
    },
  }).show();
}

async function previewCurrent(quiet = false): Promise<void> {
  if (!Project) throw new Error('Open a model first');
  if (!paired || !client.connected || !server) throw new Error('Connect to a server first');
  const uuid = Project.uuid;
  const slot = scene.ensure(uuid, projectName(Project));
  if (workingSlots.has(uuid)) {
    againSlots.add(uuid);
    return;
  }
  workingSlots.add(uuid);
  try {
    const crypto = requireNativeModule('crypto');
    const result = await preparePreview(
      slot.name,
      Codecs.project.compile(),
      paired.sessionId,
      bytes => crypto.createHash('sha1').update(bytes).digest('hex'),
      slot.slotId,
    );
    view.problems = result.issues.map(({ severity, message }) => ({ severity, message }));
    const errors = result.issues.filter(i => i.severity === 'error');
    if (errors.length > 0) {
      if (quiet) return;
      reveal(errors[0].message);
      problem(errors.map(i => i.message).join('\n\n'));
      return;
    }
    server.add(result.update!.packHash, result.zip!);
    await client.request<Reply>('model.update', {
      ...result.update,
      slot: slot.slotId,
      port,
      path: server.path,
      offset: slot.offset,
    });
    slot.previewing = true;
    slot.lastPackHash = result.update!.packHash;
    scene.followerFor(uuid, () => (Project?.uuid === uuid ? timelineFor(Project) : undefined)).reset();
    followTimeline();
    refreshView();
    if (!quiet) say(`Previewing ${slot.name} in game`);
  } finally {
    workingSlots.delete(uuid);
    if (againSlots.has(uuid)) {
      againSlots.delete(uuid);
      attempt(() => previewCurrent(true));
    }
  }
}

function sendSoon(): void {
  if (!client.connected || !Project) return;
  const slot = scene.get(Project.uuid);
  if (!slot?.previewing || !slot.live) return;
  clearTimeout(editTimer);
  editTimer = setTimeout(() => attempt(() => previewCurrent(true)), EDIT_DELAY);
}

function reveal(message: string): void {
  const [, kind, name] = /(Bone|Animation) `([^`]+)`/.exec(message) ?? [];
  if (kind === 'Bone') Group.all.find(g => g.name.toLowerCase() === name.toLowerCase())?.select();
  if (kind === 'Animation') animations().all.find(a => a.name === name)?.select();
}

function choosePackDirectory(): void {
  const dir = Blockbench.pickDirectory({ title: 'Select ParadisuResourcePack folder', resource_id: SETTINGS });
  if (!dir) return;
  saveSettings({ packDir: dir });
  loadPackAssets(dir);
}

function loadPackAssets(dir: string): void {
  const soundCount = sounds.loadFromPack(dir);
  fonts.loadFromPack(dir).then(fontCount => {
    refreshView();
    drawViewport();
    say(`Loaded ${fontCount} custom font(s) and ${soundCount} custom sound(s)`);
  });
}

function soundBrowserDialog(): void {
  const list = sounds.list();
  const options = Object.fromEntries(list.map(s => [s.id, `${s.custom ? '★ ' : ''}${s.id}`]));
  new Dialog({
    id: 'paradisu_sound_browser',
    title: 'Paradisu Sound Browser',
    form: {
      sound: { label: 'Sound ID', type: 'select', value: list[0]?.id ?? 'minecraft:block.bell.use', options },
      volume: { label: 'Preview Volume', type: 'number', value: 1, min: 0, max: 2, step: 0.1 },
      pitch: { label: 'Preview Pitch', type: 'number', value: 1, min: 0.5, max: 2, step: 0.05 },
    },
    buttons: ['Play Preview', 'Close'],
    onConfirm(res) {
      sounds.play(String(res.sound), { volume: Number(res.volume), pitch: Number(res.pitch) }).then(ok => {
        if (!ok) say(`Sound ID: ${res.sound} (configure Resource Pack folder to hear custom .ogg files)`);
      });
    },
  }).show();
}

function addTriggerDialog(): void {
  if (!Project || animations().all.length === 0) return problem('Open a model with an animation first');
  new Dialog({
    id: 'paradisu_trigger_dialog',
    title: 'Add a trigger',
    form: {
      type: {
        label: 'Plays when',
        type: 'select',
        value: 'proximity',
        options: { loop: 'Always, while someone watches', proximity: 'A player comes near', interact: 'A player clicks it' },
      },
      clip: {
        label: 'Animation',
        type: 'select',
        value: animations().selected?.name ?? animations().all[0].name,
        options: Object.fromEntries(animations().all.map(a => [a.name, a.name])),
      },
      audience: {
        label: 'Who sees it',
        type: 'select',
        value: 'all',
        options: { all: 'Everyone nearby', trigger: 'Only the player who caused it', permission: 'Players with a permission' },
      },
      permission: { label: 'Permission (if chosen above)', value: '' },
      cooldown: { label: 'Cooldown in seconds', type: 'number', value: 0 },
      mode: {
        label: 'If it is already playing',
        type: 'select',
        value: 'restart',
        options: { restart: 'Start again', ignore: 'Do nothing', queue: 'Play once more afterwards' },
      },
      radius: { label: 'Distance in blocks', type: 'number', value: 5 },
      width: { label: 'Click box width', type: 'number', value: 1 },
      height: { label: 'Click box height', type: 'number', value: 2 },
    },
    onConfirm(result) {
      const { permission, ...trigger } = result;
      if (trigger.audience === 'permission') {
        if (!String(permission).trim()) return problem('Enter the permission');
        trigger.audience = `permission:${String(permission).trim()}`;
      }
      editModelData(d => d.triggers.push(trigger));
      say('Trigger added');
    },
  }).show();
}

function placeDialog(): void {
  if (!Project) return problem('Open a model first');
  new Dialog({
    id: 'paradisu_place_dialog',
    title: 'Place released model where you stand',
    form: { name: { label: 'Placement name', value: '' } },
    onConfirm(res) {
      attempt(async () => {
        await client.request('preview.place', { name: String(res.name).trim(), model: projectName(Project!).toLowerCase() });
        say('Placed');
      });
    },
  }).show();
}

function exportToRepository(): void {
  if (!Project) return problem('Open a model first');
  const directory = readSettings().packDir || Blockbench.pickDirectory({ title: 'Choose your ParadisuResourcePack folder', resource_id: SETTINGS });
  if (!directory) return;
  saveSettings({ packDir: directory });
  const fs = requireNativeModule('fs', { scope: directory });
  if (!fs) return;
  const folder = `${directory}/models-src`;
  if (!fs.existsSync(folder)) fs.mkdirSync(folder);
  const file = `${folder}/${projectName(Project).toLowerCase()}.bbmodel`;
  fs.writeFileSync(file, Codecs.project.compile());
  say(`Saved to ${file}`);
}

const PANEL_TEMPLATE = `
<div style="padding: 8px; overflow-y: auto; user-select: text; font-size: 12px;">
  <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; margin-bottom:8px; padding-bottom:6px; border-bottom:1px solid var(--color-border);">
    <span style="display:flex; align-items:center; gap:6px;">
      <span :style="{width:'8px',height:'8px',borderRadius:'50%',display:'inline-block',background: connected ? '#22c55e' : '#ef4444'}"></span>
      <strong>{{ status }}</strong>
    </span>
    <div>
      <button v-if="!connected" @click="connect">Pair…</button>
      <button v-if="connected" @click="disconnect">Disconnect</button>
    </div>
  </div>

  <div style="display:flex; gap:4px; margin-bottom:8px; flex-wrap:wrap;">
    <button @click="tab='scene'" :style="tabStyle('scene')">Scene</button>
    <button @click="tab='inspector'" :style="tabStyle('inspector')">Inspector</button>
    <button @click="tab='effects'" :style="tabStyle('effects')">Effects</button>
    <button @click="tab='triggers'" :style="tabStyle('triggers')">Triggers</button>
    <button @click="tab='issues'" :style="tabStyle('issues')">Issues ({{ problems.length }})</button>
  </div>

  <div v-if="tab==='scene'">
    <div style="display:flex; gap:4px; flex-wrap:wrap; margin-bottom:8px;">
      <button :disabled="!connected" @click="sendCurrent">Preview Active</button>
      <button :disabled="!connected" @click="bringScene">Bring Scene to Me</button>
      <button v-if="attachedCamera" @click="detachCamera">Detach Camera</button>
    </div>
    <div v-for="t in tabs" :key="t.uuid" style="padding:6px; margin-bottom:4px; border:1px solid var(--color-border); border-radius:4px; background:var(--color-back);">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <strong @click="selectTab(t.uuid)" style="cursor:pointer;">{{ t.active ? '▶ ' : '' }}{{ t.name }}</strong>
        <span style="display:flex; gap:4px;">
          <button v-if="connected && !t.previewing && t.active" @click="sendCurrent">Show</button>
          <button v-if="connected && t.previewing" @click="removeSlot(t.uuid)">Hide</button>
          <button v-if="connected && t.previewing" @click="bringSlot(t.uuid)">Move</button>
        </span>
      </div>
      <div v-if="t.previewing" style="display:flex; gap:8px; margin-top:4px; align-items:center;">
        <label><input type="checkbox" :checked="t.live" @change="toggleLive(t.uuid, $event.target.checked)"> Live</label>
        <label><input type="checkbox" :checked="t.synced" @change="toggleSync(t.uuid, $event.target.checked)"> Sync Playhead</label>
      </div>
    </div>
  </div>

  <div v-if="tab==='inspector'">
    <div style="display:flex; gap:4px; flex-wrap:wrap; margin-bottom:8px;">
      <button @click="addTextNode">+ Text Display</button>
      <button @click="addCameraNode">+ Camera</button>
      <button @click="addEmitterNode">+ Particle Emitter</button>
    </div>
    <div v-if="selectedNodeKind==='text' && textCfg">
      <h4 style="margin:4px 0;">Text Display: {{ selectedNodeName }}</h4>
      <label>Text (MiniMessage)</label>
      <textarea v-model="textCfg.text" @input="saveText" rows="3" style="width:100%;"></textarea>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; margin-top:4px;">
        <label>Line Width <input type="number" v-model.number="textCfg.lineWidth" @change="saveText" style="width:100%;"></label>
        <label>Opacity (0-255) <input type="number" v-model.number="textCfg.textOpacity" @change="saveText" style="width:100%;"></label>
        <label>Background <input type="text" v-model="textCfg.backgroundColor" @change="saveText" style="width:100%;"></label>
        <label>Alignment
          <select v-model="textCfg.alignment" @change="saveText" style="width:100%;">
            <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
          </select>
        </label>
        <label>Billboard
          <select v-model="textCfg.billboard" @change="saveText" style="width:100%;">
            <option value="fixed">Fixed (3D)</option><option value="center">Center</option><option value="vertical">Vertical</option><option value="horizontal">Horizontal</option>
          </select>
        </label>
        <label>Audience <input type="text" v-model="textCfg.audience" @change="saveText" style="width:100%;"></label>
      </div>
      <div style="display:flex; gap:10px; margin-top:6px;">
        <label><input type="checkbox" v-model="textCfg.shadow" @change="saveText"> Shadow</label>
        <label><input type="checkbox" v-model="textCfg.seeThrough" @change="saveText"> See Through</label>
      </div>
    </div>
    <div v-else-if="selectedNodeKind==='camera' && camCfg">
      <h4 style="margin:4px 0;">Camera: {{ selectedNodeName }}</h4>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px;">
        <label>FOV <input type="number" v-model.number="camCfg.fov" @change="saveCam" style="width:100%;"></label>
        <label>Path Color <input type="color" v-model="camCfg.pathColor" @change="saveCam" style="width:100%;"></label>
      </div>
      <label style="display:block; margin-top:4px;">Look-At Bone
        <select v-model="camCfg.lookAtBone" @change="saveCam" style="width:100%;">
          <option value="">— None (use rotation) —</option>
          <option v-for="b in boneNames" :value="b">{{ b }}</option>
        </select>
      </label>
      <div style="display:flex; gap:10px; margin-top:6px;">
        <label><input type="checkbox" v-model="camCfg.showPath" @change="saveCam"> Show Path</label>
        <label><input type="checkbox" v-model="camCfg.showFrustum" @change="saveCam"> Show Frustum</label>
      </div>
      <div style="display:flex; gap:4px; margin-top:8px; flex-wrap:wrap;">
        <button @click="toggleLookThrough">{{ lookThroughActive ? 'Exit Camera View' : 'Look Through Camera' }}</button>
        <button v-if="connected" @click="attachInGameCamera">Attach In-Game Camera</button>
      </div>
    </div>
    <div v-else-if="selectedNodeKind==='emitter' && emitterCfg">
      <h4 style="margin:4px 0;">Particle Emitter: {{ selectedNodeName }}</h4>
      <label style="display:block; margin-bottom:4px;">Particle Preset
        <select v-model="emitterCfg.preset" @change="saveEmitter" style="width:100%;">
          <option value="">— Select preset —</option>
          <option v-for="p in particles" :value="p.name">{{ p.name }} ({{ p.particle }})</option>
        </select>
      </label>
      <div style="display:flex; gap:4px; flex-wrap:wrap; margin-bottom:6px;">
        <button v-if="emitterCfg.preset" @click="editParticle(emitterCfg.preset)">Edit in Studio…</button>
        <button @click="newParticleForEmitter">+ New Preset…</button>
        <button @click="triggerEmitter" :disabled="!emitterCfg.preset" style="font-weight:bold;">+ Trigger at Playhead</button>
      </div>
      <div style="font-size:11px; margin-bottom:4px;">Base Origin (BB units)</div>
      <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:4px; margin-bottom:6px;">
        <label>X <input type="number" step="1" v-model.number="emitterOrigin[0]" @change="saveEmitterOrigin" style="width:100%;"></label>
        <label>Y <input type="number" step="1" v-model.number="emitterOrigin[1]" @change="saveEmitterOrigin" style="width:100%;"></label>
        <label>Z <input type="number" step="1" v-model.number="emitterOrigin[2]" @change="saveEmitterOrigin" style="width:100%;"></label>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:4px; margin-bottom:6px;">
        <label>Shape Color <input type="color" v-model="emitterCfg.shapeColor" @change="saveEmitter" style="width:100%;"></label>
        <label>Audience <input type="text" v-model="emitterCfg.audience" @change="saveEmitter" placeholder="all" style="width:100%;"></label>
      </div>
      <div style="display:flex; gap:10px; margin-bottom:6px;">
        <label><input type="checkbox" v-model="emitterCfg.showShape" @change="saveEmitter"> Show Shape</label>
        <label><input type="checkbox" v-model="emitterCfg.previewLoop" @change="saveEmitter"> Idle Loop Preview</label>
      </div>
      <div v-if="emitterKeyframes.length" style="border-top:1px solid var(--color-border); padding-top:4px; margin-top:4px;">
        <div style="font-size:11px; opacity:0.8; margin-bottom:2px;">Timeline Triggers</div>
        <div v-for="(kf, idx) in emitterKeyframes" :key="idx" @click="jumpToTime(kf.time)"
          style="display:flex; justify-content:space-between; padding:2px 4px; cursor:pointer; border-radius:3px; background:var(--color-back); margin-bottom:2px;">
          <span>{{ kf.time.toFixed(2) }}s</span>
          <small>{{ kf.preset }}</small>
        </div>
      </div>
    </div>
    <p v-else style="color:var(--color-subtle_text);">Select a Text Display, Camera, or Particle Emitter group in the Outliner to edit its properties.</p>
  </div>

  <div v-if="tab==='effects'">
    <div style="display:flex; gap:4px; flex-wrap:wrap; margin-bottom:8px;">
      <button @click="newParticle">+ Particle Preset</button>
      <button @click="addEmitterNode">+ Particle Emitter</button>
      <button @click="importSnowstorm">Import Snowstorm…</button>
      <button @click="openSoundBrowser">Sound Browser…</button>
      <button @click="pickPack">Pack Folder…</button>
    </div>
    <div v-for="p in particles" :key="p.name" style="display:flex; justify-content:space-between; align-items:center; padding:4px; border-bottom:1px solid var(--color-border);">
      <div><strong>{{ p.name }}</strong><br><small>{{ p.particle }} · {{ p.summary }}</small></div>
      <div style="display:flex; gap:4px;">
        <button @click="editParticle(p.name)">Edit</button>
        <button @click="deleteParticle(p.name)">×</button>
      </div>
    </div>
  </div>

  <div v-if="tab==='triggers'">
    <button @click="addTrigger" style="margin-bottom:6px;">+ Add Trigger</button>
    <div v-for="t in triggers" :key="t.index" style="display:flex; justify-content:space-between; align-items:center; padding:4px; border-bottom:1px solid var(--color-border);">
      <span>{{ t.label }}</span>
      <button @click="deleteTrigger(t.index)">×</button>
    </div>
  </div>

  <div v-if="tab==='issues'">
    <p v-if="!problems.length" style="color:var(--color-subtle_text);">No validation issues.</p>
    <ul v-else style="padding-left:14px;">
      <li v-for="p in problems" @click="revealIssue(p.message)" style="cursor:pointer; margin-bottom:4px;">
        <strong>{{ p.severity }}</strong>: {{ p.message }}
      </li>
    </ul>
  </div>
</div>`;

function createPanel(): Panel {
  return new Panel('paradisu', {
    name: 'Paradisu',
    icon: 'movie',
    condition: { modes: ['edit', 'animate'] },
    default_position: { slot: 'right_bar', height: 420 },
    component: {
      data: () => view,
      methods: {
        tabStyle(name: string) {
          return view.tab === name ? 'border-bottom: 2px solid var(--color-accent); font-weight: bold;' : '';
        },
        connect: connectDialog,
        disconnect: () => {
          clearTimeout(retryTimer);
          scene.stopAll();
          client.close();
          view.connected = false;
          view.status = 'Not connected';
        },
        sendCurrent: () => attempt(() => previewCurrent()),
        bringScene: () =>
          attempt(async () => {
            await client.request('preview.move', {});
            scene.resetAll();
            followTimeline();
          }),
        selectTab(uuid: string) {
          ModelProject?.all?.find(p => p.uuid === uuid)?.select();
        },
        bringSlot(uuid: string) {
          const slot = scene.get(uuid);
          if (!slot) return;
          attempt(async () => {
            await client.request('preview.move', { slot: slot.slotId });
            scene.resetAll();
            followTimeline();
          });
        },
        removeSlot(uuid: string) {
          const slot = scene.get(uuid);
          if (!slot) return;
          attempt(async () => {
            await client.request('preview.remove', { slot: slot.slotId });
            slot.previewing = false;
            refreshView();
          });
        },
        toggleLive(uuid: string, live: boolean) {
          const slot = scene.get(uuid);
          if (!slot) return;
          slot.live = live;
          if (live) followTimeline();
          else scene.followerFor(uuid, () => undefined).release();
          refreshView();
        },
        toggleSync(uuid: string, synced: boolean) {
          const slot = scene.get(uuid);
          if (!slot) return;
          slot.synced = synced;
          refreshView();
          followTimeline();
        },
        addTextNode: () => {
          createTextDisplayNode();
          refreshView();
          drawViewport();
          sendSoon();
        },
        addCameraNode: () => {
          createCameraNode();
          refreshView();
          drawViewport();
          sendSoon();
        },
        addEmitterNode: () => {
          const data = modelData();
          let firstPreset = Object.keys(data.particles)[0];
          if (!firstPreset) {
            const starter = defaultParticleEffect('spark_burst');
            editModelData(d => {
              d.particles[starter.name] = starter;
            });
            firstPreset = starter.name;
          }
          createParticleEmitterNode(firstPreset);
          view.tab = 'inspector';
          refreshView();
          drawViewport();
          sendSoon();
        },
        saveEmitter: () => {
          const sel = selectedGroup();
          if (sel && view.emitterCfg) {
            writeEmitterConfig(sel, view.emitterCfg);
            drawViewport();
            sendSoon();
          }
        },
        saveEmitterOrigin: () => {
          const sel = selectedGroup();
          if (sel) {
            setEmitterOrigin(sel, [
              Number(view.emitterOrigin[0]) || 0,
              Number(view.emitterOrigin[1]) || 0,
              Number(view.emitterOrigin[2]) || 0,
            ]);
            drawViewport();
            sendSoon();
          }
        },
        triggerEmitter: () => {
          const sel = selectedGroup();
          if (!sel || !view.emitterCfg) return;
          if (!triggerEmitterAtPlayhead(sel, view.emitterCfg)) {
            return problem('Select an animation in Animate mode first');
          }
          say(`Added particle trigger for "${sel.name}" at ${Timeline.time.toFixed(2)}s`);
          refreshView();
          drawViewport();
          sendSoon();
        },
        newParticleForEmitter: () => {
          const sel = selectedGroup();
          openParticleEditorDialog(defaultParticleEffect('spark_burst'), saved => {
            editModelData(d => {
              d.particles[saved.name] = saved;
            });
            if (sel && view.emitterCfg) {
              view.emitterCfg.preset = saved.name;
              writeEmitterConfig(sel, view.emitterCfg);
              refreshView();
              drawViewport();
              sendSoon();
            }
          });
        },
        jumpToTime: (time: number) => {
          Timeline.setTime(time);
          drawViewport();
        },
        saveText: () => {
          const sel = selectedGroup();
          if (sel && view.textCfg) {
            writeTextConfig(sel, view.textCfg);
            drawViewport();
            sendSoon();
          }
        },
        saveCam: () => {
          const sel = selectedGroup();
          if (sel && view.camCfg) {
            writeCameraConfig(sel, view.camCfg);
            drawViewport();
            sendSoon();
          }
        },
        toggleLookThrough: () => {
          const sel = selectedGroup();
          if (!sel) return;
          cameraRenderer.toggleLookThrough(sel.uuid);
          refreshView();
        },
        attachInGameCamera: () => {
          const sel = selectedGroup();
          if (!Project || !sel) return;
          const slot = scene.get(Project.uuid);
          if (!slot?.previewing) return problem('Preview this model first');
          const camName = sel.name.toLowerCase();
          attempt(async () => {
            await client.request('preview.camera', { slot: slot.slotId, camera: camName });
            view.attachedCamera = camName;
            say(`Attached in-game camera to ${camName}`);
          });
        },
        detachCamera: () => {
          attempt(async () => {
            await client.request('preview.camera', { camera: '' });
            view.attachedCamera = '';
            say('Detached in-game camera');
          });
        },
        newParticle: () => {
          openParticleEditorDialog(defaultParticleEffect('spark_burst'), saved => {
            editModelData(d => {
              d.particles[saved.name] = saved;
            });
            say(`Saved particle preset "${saved.name}"`);
          });
        },
        editParticle: (name: string) => {
          const existing = modelData().particles[name];
          if (!existing) return;
          openParticleEditorDialog(existing, saved => {
            editModelData(d => {
              if (saved.name !== name) delete d.particles[name];
              d.particles[saved.name] = saved;
            });
          });
        },
        deleteParticle: (name: string) => {
          editModelData(d => {
            delete d.particles[name];
          });
        },
        importSnowstorm: () => {
          importSnowstormDialog(imported => {
            editModelData(d => {
              d.particles[imported.name] = imported;
            });
            say(`Imported Snowstorm particle "${imported.name}"`);
          });
        },
        openSoundBrowser: soundBrowserDialog,
        pickPack: choosePackDirectory,
        addTrigger: addTriggerDialog,
        deleteTrigger: (index: number) => editModelData(d => d.triggers.splice(index, 1)),
        revealIssue: reveal,
      },
      template: PANEL_TEMPLATE,
    },
  });
}

function makeAction(id: string, name: string, icon: string, click: () => void): Action {
  const a = new Action(`paradisu_${id}`, { name, icon, click });
  actions.push(a);
  return a;
}

const writeData = ({ model }: CompileEvent) => {
  const stored = modelData();
  if (
    stored.triggers.length > 0 ||
    stored.textDisplays.length > 0 ||
    Object.keys(stored.particles).length > 0
  ) {
    model.paradisu = stored;
  }
};
const readData = ({ model }: CompileEvent) => {
  if (Project) Project.paradisu = model.paradisu;
  refreshView();
  drawViewport();
};
const onSaved = ({ saved }: { saved: boolean }) => {
  if (saved && client.connected && Project && scene.get(Project.uuid)?.previewing) {
    attempt(() => previewCurrent(true));
  }
};
const onEdit = ({ aspects }: { aspects?: EditAspects }) => {
  if (aspects?.keyframes || aspects?.animations || aspects?.outliner || aspects?.group) {
    refreshView();
    drawViewport();
    sendSoon();
  }
};
const onUndo = ({ entry }: { entry?: { before?: { aspects?: EditAspects } } }) => onEdit({ aspects: entry?.before?.aspects });
const onTimeline = () => {
  drawViewport();
  followTimeline();
};
const onSelectProject = () => {
  refreshView();
  drawViewport();
};
const onCloseProject = (proj?: BlockbenchProject) => {
  if (!proj) return;
  const removed = scene.remove(proj.uuid);
  if (removed?.previewing && client.connected) {
    client.request('preview.remove', { slot: removed.slotId }).catch(() => {});
  }
  refreshView();
};
const onSelection = () => refreshView();

const TIMELINE_EVENTS: TimelineEvent[] = [
  'timeline_play',
  'timeline_pause',
  'display_animation_frame',
  'select_animation',
  'select_mode',
];

BBPlugin.register('paradisu', {
  title: 'Paradisu',
  author: 'Paradisu',
  description: 'Author and live-preview Paradisu animated models, text displays, particles, sounds, and cameras',
  icon: 'movie',
  version: '0.4.0',
  variant: 'desktop',
  min_version: '5.0.0',
  onload() {
    unregisterAuthoring = registerAuthoring();
    client.onStatus = status => say(status === 'loading' ? 'Client loading preview pack…' : `Pack ${status}`);
    client.onClose = disconnected;
    client.onError = message => (view.status = message);
    Codecs.project.on('compile', writeData);
    Codecs.project.on('parsed', readData);
    Blockbench.on('saved_state_changed', onSaved);
    Blockbench.on('finished_edit', onEdit);
    Blockbench.on('undo', onUndo);
    Blockbench.on('redo', onUndo);
    Blockbench.on('select_project', onSelectProject);
    Blockbench.on('close_project', onCloseProject);
    Blockbench.on('update_selection', onSelection);
    TIMELINE_EVENTS.forEach(ev => Blockbench.on(ev, onTimeline));

    panel = createPanel();
    topMenu = new BarMenu(
      'paradisu',
      [
        makeAction('connect', 'Pair / Connect…', 'link', connectDialog),
        makeAction('preview', 'Preview Current Model', 'play_circle', () => attempt(() => previewCurrent())),
        '-',
        makeAction('add_text', 'Add Text Display', 'title', () => {
          createTextDisplayNode();
          refreshView();
          drawViewport();
          sendSoon();
        }),
        makeAction('add_camera', 'Add Camera', 'videocam', () => {
          createCameraNode();
          refreshView();
          drawViewport();
          sendSoon();
        }),
        makeAction('add_emitter', 'Add Particle Emitter', 'blur_on', () => {
          const firstPreset = Object.keys(modelData().particles)[0] ?? '';
          createParticleEmitterNode(firstPreset);
          view.tab = 'inspector';
          refreshView();
          drawViewport();
          sendSoon();
        }),
        makeAction('particle_editor', 'Particle Effect Editor…', 'auto_awesome', () => {
          openParticleEditorDialog(defaultParticleEffect('spark_burst'), saved => {
            editModelData(d => {
              d.particles[saved.name] = saved;
            });
          });
        }),
        makeAction('sound_browser', 'Sound Browser…', 'volume_up', soundBrowserDialog),
        makeAction('pack_dir', 'Set Resource Pack Folder…', 'folder_open', choosePackDirectory),
        '-',
        makeAction('export', 'Save to Resource Pack Repository…', 'upload', exportToRepository),
        makeAction('place', 'Place Released Model…', 'add_location', placeDialog),
      ],
      { name: 'Paradisu' },
    );
    MenuBar.addAction(topMenu, 'help');

    const stored = readSettings();
    if (stored.packDir) loadPackAssets(stored.packDir);
    refreshView();
    drawViewport();
    if (stored.url && stored.session) connect(stored.url, '').catch(() => client.close());
  },
  onunload() {
    clearTimeout(editTimer);
    clearTimeout(retryTimer);
    scene.stopAll();
    sounds.stopAll();
    Codecs.project.removeListener('compile', writeData);
    Codecs.project.removeListener('parsed', readData);
    Blockbench.removeListener('saved_state_changed', onSaved);
    Blockbench.removeListener('finished_edit', onEdit);
    Blockbench.removeListener('undo', onUndo);
    Blockbench.removeListener('redo', onUndo);
    Blockbench.removeListener('select_project', onSelectProject);
    Blockbench.removeListener('close_project', onCloseProject);
    Blockbench.removeListener('update_selection', onSelection);
    TIMELINE_EVENTS.forEach(ev => Blockbench.removeListener(ev, onTimeline));
    overlay.clear();
    particleOverlay.clear();
    textRenderer.clear();
    cameraRenderer.clear();
    emitterRenderer.clear();
    unregisterAuthoring?.();
    panel?.delete();
    panel = undefined;
    topMenu?.delete();
    topMenu = undefined;
    actions.splice(0).forEach(a => a.delete());
    client.close();
    view.connected = false;
    server?.stop();
    server = undefined;
  },
});
