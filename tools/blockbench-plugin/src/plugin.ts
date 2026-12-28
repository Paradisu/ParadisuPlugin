/**
 * The Paradisu Blockbench plugin:
 * - Custom OutlinerElement types (Text Display, Camera, Particle Emitter) with element-specific animators
 * - Outliner `+` menu integration, unified top-level Paradisu menu, and 4-tab sidebar panel
 * - One-click pairing (`paradisu://pair?...`), multi-tab live preview, & synchronized playback
 * - Snowstorm-style Java Particle Studio, live viewport simulation, & resource pack Sound Browser
 */
import {
  defaultParticleEffect,
  type JavaParticleEffect,
  type TextAlignment,
  type TextBillboard,
} from '@paradisu/animation-format';
import { registerAuthoring } from './authoring.ts';
import { PreviewClient, type Paired, type Reply } from './client.ts';
import {
  deleteParadisuElements,
  registerParadisuElements,
  selectedParentGroup,
  type CameraElement,
  type ParadisuElements,
  type ParticleEmitterElement,
  type TextDisplayElement,
} from './elements/index.ts';
import { FontRegistry } from './font-loader.ts';
import {
  ICON_CAMERA,
  ICON_PARADISU,
  ICON_PARTICLE_EMITTER,
  ICON_TEXT_DISPLAY,
  registerIcons,
} from './icons.ts';
import { type TimelineNow } from './live.ts';
import { marksAt, Overlay } from './overlay.ts';
import { DEFAULT_SERVER_URL, parsePairingInput, upsertPreset, type ServerPreset } from './pairing.ts';
import { importSnowstormDialog } from './particle-editor.ts';
import { ParticleOverlay } from './particle-overlay.ts';
import { openParticleStudioDialog } from './particle-studio.ts';
import { preparePreview } from './preview.ts';
import { SceneCoordinator, type TabInfo } from './scene.ts';
import { PackServer } from './server.ts';
import { SoundLibrary } from './sound-library.ts';

interface ModelData {
  triggers: Record<string, string | number>[];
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

const scene = new SceneCoordinator(
  state => client.send('preview.state', state),
  states => client.send('preview.sync', { states }),
);

const actions: Action[] = [];
const addMenuEntries: unknown[] = [];
let topMenu: BarMenu | undefined;
let unregisterIcons: (() => void) | undefined;
let unregisterAuthoring: (() => void) | undefined;
let elements: ParadisuElements | undefined;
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

/** Reactive Vue state for the unified Paradisu sidebar panel. */
const view = {
  tab: 'inspector' as 'inspector' | 'preview' | 'assets' | 'triggers',
  connected: false,
  status: 'Not connected',
  packDir: '',
  attachedCamera: '',
  lookThroughName: '',
  tabs: [] as {
    uuid: string;
    slotId: string;
    name: string;
    active: boolean;
    previewing: boolean;
    live: boolean;
    synced: boolean;
    offset: [number, number, number, number];
  }[],
  selectedKind: '' as '' | 'text' | 'camera' | 'emitter',
  selectedName: '',
  textProps: null as {
    text: string;
    lineWidth: number;
    textOpacity: number;
    backgroundColor: string;
    alignment: TextAlignment;
    billboard: TextBillboard;
    shadow: boolean;
    seeThrough: boolean;
    audience: string;
  } | null,
  camProps: null as {
    fov: number;
    lookAtBone: string;
    pathColor: string;
    showPath: boolean;
    showFrustum: boolean;
  } | null,
  emitterProps: null as {
    preset: string;
    shapeColor: string;
    audience: string;
    showShape: boolean;
    previewLoop: boolean;
  } | null,
  emitterKeyframes: [] as { time: number; preset: string }[],
  lookThroughSelected: false,
  attachedSelected: false,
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
  const sel = elements?.selected();
  elements?.textDisplay.syncAll();
  elements?.camera.syncAll(animations().selected);
  elements?.particleEmitter.syncAll(data.particles, sel?.kind === 'emitter' ? sel.element.uuid : undefined);
  if (!Project || !Modes.animate) {
    overlay.clear();
    particleOverlay.clear();
    if (typeof Preview !== 'undefined') Preview.selected?.render?.();
    return;
  }
  const effects = animations().selected?.animators?.effects;
  const keyframes = effects ? Object.values(effects).flatMap(ch => (Array.isArray(ch) ? ch : [])) : [];
  overlay.draw(marksAt(Timeline.time, keyframes), fonts);
  particleOverlay.draw(Timeline.time, elements?.particleEmitter.ElementClass.all ?? [], data.particles);
  if (typeof Preview !== 'undefined') Preview.selected?.render?.();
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

  const sel = elements?.selected();
  const lookCam = elements?.camera.activeLookThrough();
  view.lookThroughName = lookCam?.name ?? '';

  if (sel?.kind === 'text') {
    const el = sel.element;
    view.selectedKind = 'text';
    view.selectedName = el.name;
    view.textProps = {
      text: el.text,
      lineWidth: el.lineWidth,
      textOpacity: el.textOpacity,
      backgroundColor: el.backgroundColor,
      alignment: el.alignment,
      billboard: el.billboard,
      shadow: el.shadow,
      seeThrough: el.seeThrough,
      audience: el.audience,
    };
    view.camProps = null;
    view.emitterProps = null;
    view.emitterKeyframes = [];
  } else if (sel?.kind === 'camera') {
    const el = sel.element;
    view.selectedKind = 'camera';
    view.selectedName = el.name;
    view.camProps = {
      fov: el.fov,
      lookAtBone: el.lookAtBone,
      pathColor: el.pathColor,
      showPath: el.showPath,
      showFrustum: el.showFrustum,
    };
    view.textProps = null;
    view.emitterProps = null;
    view.emitterKeyframes = [];
  } else if (sel?.kind === 'emitter') {
    const el = sel.element;
    view.selectedKind = 'emitter';
    view.selectedName = el.name;
    view.emitterProps = {
      preset: el.preset,
      shapeColor: el.shapeColor,
      audience: el.audience,
      showShape: el.showShape,
      previewLoop: el.previewLoop,
    };
    view.emitterKeyframes = elements?.particleEmitter.listEmitKeyframes(el) ?? [];
    view.textProps = null;
    view.camProps = null;
  } else {
    view.selectedKind = '';
    view.selectedName = '';
    view.textProps = null;
    view.camProps = null;
    view.emitterProps = null;
    view.emitterKeyframes = [];
  }

  view.lookThroughSelected = Boolean(sel?.kind === 'camera' && lookCam?.uuid === sel.element.uuid);
  view.attachedSelected = Boolean(
    sel?.kind === 'camera' && view.attachedCamera && view.attachedCamera === sel.element.name.toLowerCase(),
  );
  view.boneNames = Group.all.map(g => g.name);

  const data = modelData();
  view.particles = Object.values(data.particles).map(p => ({
    name: p.name,
    particle: p.particle,
    summary: `${p.emitter.rateMode} x${p.emitter.count} (${p.emitter.shape.type})`,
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
  view.status = `Connected as ${paired.player}`;
  say(view.status);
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
  view.status = 'Disconnected';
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
  const [, kind, name] = /(Bone|Animation|Text Display) `([^`]+)`/.exec(message) ?? [];
  if (kind === 'Bone') Group.all.find(g => g.name.toLowerCase() === name.toLowerCase())?.select();
  if (kind === 'Text Display') {
    elements?.textDisplay.ElementClass.all.find(e => e.name.toLowerCase() === name.toLowerCase())?.select();
  }
  if (kind === 'Animation') animations().all.find(a => a.name === name)?.select();
}

function toggleAttachInGameCamera(cam: CameraElement): void {
  if (!Project) return;
  const camName = cam.name.toLowerCase();
  if (view.attachedCamera === camName) {
    detachInGameCamera();
    return;
  }
  if (!client.connected) return problem('Connect to a server first');
  const slot = scene.get(Project.uuid);
  if (!slot?.previewing) return problem('Preview this model first');
  attempt(async () => {
    await client.request('preview.camera', { slot: slot.slotId, camera: camName });
    view.attachedCamera = camName;
    refreshView();
    say(`Attached in-game camera to ${camName}`);
  });
}

function detachInGameCamera(): void {
  if (!view.attachedCamera) return;
  attempt(async () => {
    await client.request('preview.camera', { camera: '' });
    view.attachedCamera = '';
    refreshView();
    say('Detached in-game camera');
  });
}

function createTextDisplay(): void {
  if (!elements?.textDisplay.create('text_display', selectedParentGroup())) return;
  view.tab = 'inspector';
  refreshView();
  drawViewport();
  sendSoon();
}

function createCamera(): void {
  if (!elements?.camera.create('camera', selectedParentGroup())) return;
  view.tab = 'inspector';
  refreshView();
  drawViewport();
  sendSoon();
}

function createParticleEmitter(): void {
  const data = modelData();
  let firstPreset = Object.keys(data.particles)[0];
  if (!firstPreset) {
    const starter = defaultParticleEffect('spark_burst');
    editModelData(d => {
      d.particles[starter.name] = starter;
    });
    firstPreset = starter.name;
  }
  if (!elements?.particleEmitter.create(firstPreset, 'particle_emitter', selectedParentGroup())) return;
  view.tab = 'inspector';
  refreshView();
  drawViewport();
  sendSoon();
}

function editParticlePreset(name: string): void {
  const existing = modelData().particles[name];
  if (!existing) return;
  openParticleStudioDialog(existing, saved => {
    editModelData(d => {
      if (saved.name !== name) delete d.particles[name];
      d.particles[saved.name] = saved;
    });
  });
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
  const options = Object.fromEntries(list.map(s => [s.id, `${s.custom ? '[Custom] ' : ''}${s.id}`]));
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
        if (!ok) say(`Sound ID: ${res.sound} (set Resource Pack folder to preview custom .ogg files)`);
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
<div class="paradisu-panel">
  <div class="paradisu-header">
    <span class="paradisu-status">
      <span class="paradisu-dot" :style="{ background: connected ? '#22c55e' : '#ef4444' }"></span>
      <strong>{{ status }}</strong>
    </span>
    <div>
      <button v-if="!connected" class="paradisu-btn" @click="connect">Pair…</button>
      <button v-if="connected" class="paradisu-btn" @click="disconnect">Disconnect</button>
    </div>
  </div>

  <div v-if="attachedCamera" class="paradisu-camera-bar">
    <span class="paradisu-camera-bar-label">
      <i class="${ICON_CAMERA}"></i>
      <span>In-Game Camera: <strong>{{ attachedCamera }}</strong></span>
    </span>
    <button class="paradisu-btn" @click="detachCamera">Detach</button>
  </div>
  <div v-if="lookThroughName" class="paradisu-camera-bar">
    <span class="paradisu-camera-bar-label">
      <i class="material-icons" style="font-size:15px;">visibility</i>
      <span>Viewport Camera: <strong>{{ lookThroughName }}</strong></span>
    </span>
    <button class="paradisu-btn" @click="exitLookThrough">Exit</button>
  </div>

  <div class="paradisu-tabs">
    <button class="paradisu-tab" :class="{ active: tab==='inspector' }" @click="tab='inspector'">Inspector</button>
    <button class="paradisu-tab" :class="{ active: tab==='preview' }" @click="tab='preview'">
      Preview<span v-if="problems.length" class="paradisu-badge">{{ problems.length }}</span>
    </button>
    <button class="paradisu-tab" :class="{ active: tab==='assets' }" @click="tab='assets'">Assets</button>
    <button class="paradisu-tab" :class="{ active: tab==='triggers' }" @click="tab='triggers'">Triggers</button>
  </div>

  <div v-if="tab==='inspector'">
    <div class="paradisu-toolbar">
      <button class="paradisu-btn" @click="addTextNode"><i class="${ICON_TEXT_DISPLAY}"></i> Text</button>
      <button class="paradisu-btn" @click="addCameraNode"><i class="${ICON_CAMERA}"></i> Camera</button>
      <button class="paradisu-btn" @click="addEmitterNode"><i class="${ICON_PARTICLE_EMITTER}"></i> Emitter</button>
    </div>

    <div v-if="selectedKind==='text' && textProps" class="paradisu-card">
      <div class="paradisu-section-title"><i class="${ICON_TEXT_DISPLAY}"></i> {{ selectedName }}</div>
      <label class="paradisu-field">Text (MiniMessage)
        <textarea v-model="textProps.text" @input="saveText" rows="3"></textarea>
      </label>
      <div class="paradisu-grid-2">
        <label class="paradisu-field">Line Width <input type="number" v-model.number="textProps.lineWidth" @change="saveText"></label>
        <label class="paradisu-field">Opacity (0-255) <input type="number" v-model.number="textProps.textOpacity" @change="saveText"></label>
        <label class="paradisu-field">Background <input type="text" v-model="textProps.backgroundColor" @change="saveText"></label>
        <label class="paradisu-field">Alignment
          <select v-model="textProps.alignment" @change="saveText">
            <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
          </select>
        </label>
        <label class="paradisu-field">Billboard
          <select v-model="textProps.billboard" @change="saveText">
            <option value="fixed">Fixed (3D)</option><option value="center">Center</option><option value="vertical">Vertical</option><option value="horizontal">Horizontal</option>
          </select>
        </label>
        <label class="paradisu-field">Audience <input type="text" v-model="textProps.audience" @change="saveText"></label>
      </div>
      <div class="paradisu-checks">
        <label><input type="checkbox" v-model="textProps.shadow" @change="saveText"> Shadow</label>
        <label><input type="checkbox" v-model="textProps.seeThrough" @change="saveText"> See Through</label>
      </div>
    </div>

    <div v-else-if="selectedKind==='camera' && camProps" class="paradisu-card">
      <div class="paradisu-section-title"><i class="${ICON_CAMERA}"></i> {{ selectedName }}</div>
      <div class="paradisu-grid-2">
        <label class="paradisu-field">FOV <input type="number" v-model.number="camProps.fov" @change="saveCam"></label>
        <label class="paradisu-field">Path Color <input type="color" v-model="camProps.pathColor" @change="saveCam"></label>
      </div>
      <label class="paradisu-field" style="margin-top:6px;">Look-At Bone
        <select v-model="camProps.lookAtBone" @change="saveCam">
          <option value="">None (use rotation)</option>
          <option v-for="b in boneNames" :value="b">{{ b }}</option>
        </select>
      </label>
      <div class="paradisu-checks">
        <label><input type="checkbox" v-model="camProps.showPath" @change="saveCam"> Show Path</label>
        <label><input type="checkbox" v-model="camProps.showFrustum" @change="saveCam"> Show Frustum</label>
      </div>
      <div class="paradisu-toolbar" style="margin-top:8px; margin-bottom:0;">
        <button class="paradisu-btn" :class="{ 'paradisu-btn-accent': lookThroughSelected }" @click="toggleLookThrough">
          {{ lookThroughSelected ? 'Exit Camera View' : 'Look Through Camera' }}
        </button>
        <button v-if="connected" class="paradisu-btn" :class="{ 'paradisu-btn-accent': attachedSelected }" @click="toggleAttachCamera">
          {{ attachedSelected ? 'Detach In-Game Camera' : (attachedCamera ? 'Switch In-Game Camera' : 'Attach In-Game Camera') }}
        </button>
      </div>
    </div>

    <div v-else-if="selectedKind==='emitter' && emitterProps" class="paradisu-card">
      <div class="paradisu-section-title"><i class="${ICON_PARTICLE_EMITTER}"></i> {{ selectedName }}</div>
      <label class="paradisu-field">Particle Preset
        <select v-model="emitterProps.preset" @change="saveEmitter">
          <option value="">Select preset</option>
          <option v-for="p in particles" :value="p.name">{{ p.name }} ({{ p.particle }})</option>
        </select>
      </label>
      <div class="paradisu-toolbar" style="margin-top:6px;">
        <button class="paradisu-btn paradisu-btn-accent" @click="emitNow" :disabled="!emitterProps.preset">Emit at Playhead</button>
        <button v-if="emitterProps.preset" class="paradisu-btn" @click="editParticle(emitterProps.preset)">Edit Studio…</button>
        <button class="paradisu-btn" @click="newParticleForEmitter">New Preset…</button>
      </div>
      <div class="paradisu-grid-2">
        <label class="paradisu-field">Shape Color <input type="color" v-model="emitterProps.shapeColor" @change="saveEmitter"></label>
        <label class="paradisu-field">Audience <input type="text" v-model="emitterProps.audience" @change="saveEmitter" placeholder="all"></label>
      </div>
      <div class="paradisu-checks">
        <label><input type="checkbox" v-model="emitterProps.showShape" @change="saveEmitter"> Show Shape</label>
        <label><input type="checkbox" v-model="emitterProps.previewLoop" @change="saveEmitter"> Idle Loop Preview</label>
      </div>
      <div v-if="emitterKeyframes.length" style="margin-top:8px; border-top:1px solid var(--color-border); padding-top:4px;">
        <div class="paradisu-section-title" style="margin-top:0;">Emit Keyframes</div>
        <div v-for="(kf, idx) in emitterKeyframes" :key="idx" @click="jumpToTime(kf.time)" class="paradisu-list-row" style="cursor:pointer;">
          <span>{{ kf.time.toFixed(2) }}s</span>
          <small>{{ kf.preset }}</small>
        </div>
      </div>
    </div>

    <p v-else class="paradisu-empty">Select a Text Display, Camera, or Particle Emitter in the Outliner to edit its properties.</p>
  </div>

  <div v-if="tab==='preview'">
    <div class="paradisu-toolbar">
      <button class="paradisu-btn paradisu-btn-accent" :disabled="!connected" @click="sendCurrent">Preview Active</button>
      <button class="paradisu-btn" :disabled="!connected" @click="bringScene">Bring Scene to Me</button>
    </div>
    <div v-for="t in tabs" :key="t.uuid" class="paradisu-card" :class="{ 'active-tab': t.active }">
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <strong @click="selectTab(t.uuid)" style="cursor:pointer;">{{ t.name }}</strong>
        <span style="display:flex; gap:4px;">
          <button v-if="connected && !t.previewing && t.active" class="paradisu-btn" @click="sendCurrent">Show</button>
          <button v-if="connected && t.previewing" class="paradisu-btn" @click="removeSlot(t.uuid)">Hide</button>
          <button v-if="connected && t.previewing" class="paradisu-btn" @click="bringSlot(t.uuid)">Move</button>
        </span>
      </div>
      <div v-if="t.previewing" class="paradisu-checks" style="margin-top:4px;">
        <label><input type="checkbox" :checked="t.live" @change="toggleLive(t.uuid, $event.target.checked)"> Live</label>
        <label><input type="checkbox" :checked="t.synced" @change="toggleSync(t.uuid, $event.target.checked)"> Sync Playhead</label>
      </div>
    </div>

    <div v-if="problems.length" style="margin-top:8px;">
      <div class="paradisu-section-title">Validation Issues ({{ problems.length }})</div>
      <div v-for="(p, idx) in problems" :key="idx" @click="revealIssue(p.message)" class="paradisu-card" style="cursor:pointer;">
        <strong>{{ p.severity }}</strong>: {{ p.message }}
      </div>
    </div>
  </div>

  <div v-if="tab==='assets'">
    <div class="paradisu-section-title" style="margin-top:0;">Particle Presets</div>
    <div class="paradisu-toolbar">
      <button class="paradisu-btn" @click="newParticle">New Preset…</button>
      <button class="paradisu-btn" @click="importSnowstorm">Import Snowstorm…</button>
    </div>
    <div v-if="particles.length" class="paradisu-card" style="padding:2px 4px;">
      <div v-for="p in particles" :key="p.name" class="paradisu-list-row">
        <div><strong>{{ p.name }}</strong><br><small>{{ p.particle }} · {{ p.summary }}</small></div>
        <div style="display:flex; gap:4px;">
          <button class="paradisu-btn" @click="editParticle(p.name)">Edit</button>
          <button class="paradisu-icon-btn" title="Delete preset" @click="deleteParticle(p.name)"><i class="material-icons" style="font-size:15px;">close</i></button>
        </div>
      </div>
    </div>
    <p v-else class="paradisu-empty">No particle presets yet.</p>

    <div class="paradisu-section-title">Resource Pack &amp; Audio</div>
    <div class="paradisu-toolbar">
      <button class="paradisu-btn" @click="openSoundBrowser">Sound Browser…</button>
      <button class="paradisu-btn" @click="pickPack">Pack Folder…</button>
    </div>
    <p v-if="packDir" class="paradisu-empty" style="word-break:break-all;">{{ packDir }}</p>
  </div>

  <div v-if="tab==='triggers'">
    <div class="paradisu-toolbar">
      <button class="paradisu-btn" @click="addTrigger">Add Trigger…</button>
    </div>
    <div v-if="triggers.length" class="paradisu-card" style="padding:2px 4px;">
      <div v-for="t in triggers" :key="t.index" class="paradisu-list-row">
        <span>{{ t.label }}</span>
        <button class="paradisu-icon-btn" title="Delete trigger" @click="deleteTrigger(t.index)"><i class="material-icons" style="font-size:15px;">close</i></button>
      </div>
    </div>
    <p v-else class="paradisu-empty">No triggers configured.</p>
  </div>
</div>`;

function createPanel(): Panel {
  return new Panel('paradisu', {
    name: 'Paradisu',
    icon: ICON_PARADISU,
    condition: { modes: ['edit', 'animate'] },
    default_position: { slot: 'right_bar', height: 420 },
    component: {
      data: () => view,
      methods: {
        connect: connectDialog,
        disconnect: () => {
          clearTimeout(retryTimer);
          scene.stopAll();
          client.close();
          view.connected = false;
          view.attachedCamera = '';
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
        addTextNode: createTextDisplay,
        addCameraNode: createCamera,
        addEmitterNode: createParticleEmitter,
        saveText: () => {
          const sel = elements?.selected();
          if (sel?.kind !== 'text' || !view.textProps) return;
          Object.assign(sel.element as TextDisplayElement, view.textProps);
          if (Project) Project.saved = false;
          drawViewport();
          sendSoon();
        },
        saveCam: () => {
          const sel = elements?.selected();
          if (sel?.kind !== 'camera' || !view.camProps) return;
          Object.assign(sel.element as CameraElement, view.camProps);
          if (Project) Project.saved = false;
          drawViewport();
          sendSoon();
        },
        saveEmitter: () => {
          const sel = elements?.selected();
          if (sel?.kind !== 'emitter' || !view.emitterProps) return;
          Object.assign(sel.element as ParticleEmitterElement, view.emitterProps);
          if (Project) Project.saved = false;
          drawViewport();
          sendSoon();
        },
        emitNow: () => {
          const sel = elements?.selected();
          if (sel?.kind !== 'emitter') return;
          if (!elements?.particleEmitter.emitAtPlayhead(sel.element)) {
            return problem('Select an animation in Animate mode first');
          }
          say(`Added Emit keyframe for "${sel.element.name}" at ${Timeline.time.toFixed(2)}s`);
          refreshView();
          drawViewport();
          sendSoon();
        },
        newParticleForEmitter: () => {
          const sel = elements?.selected();
          openParticleStudioDialog(defaultParticleEffect('spark_burst'), saved => {
            editModelData(d => {
              d.particles[saved.name] = saved;
            });
            if (sel?.kind === 'emitter') {
              sel.element.preset = saved.name;
              if (Project) Project.saved = false;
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
        toggleLookThrough: () => {
          const sel = elements?.selected();
          if (sel?.kind !== 'camera') return;
          elements?.camera.toggleLookThrough(sel.element.uuid);
          refreshView();
        },
        exitLookThrough: () => {
          elements?.camera.toggleLookThrough(undefined);
          refreshView();
        },
        toggleAttachCamera: () => {
          const sel = elements?.selected();
          if (sel?.kind !== 'camera') return;
          toggleAttachInGameCamera(sel.element);
        },
        detachCamera: detachInGameCamera,
        newParticle: () => {
          openParticleStudioDialog(defaultParticleEffect('spark_burst'), saved => {
            editModelData(d => {
              d.particles[saved.name] = saved;
            });
            say(`Saved particle preset "${saved.name}"`);
          });
        },
        editParticle: editParticlePreset,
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

function makeAction(id: string, name: string, icon: string, click: () => void, category?: string): Action {
  const a = new Action(`paradisu_${id}`, { name, icon, category, click });
  actions.push(a);
  return a;
}

const writeData = ({ model }: CompileEvent) => {
  const stored = modelData();
  if (stored.triggers.length > 0 || Object.keys(stored.particles).length > 0) {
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
const onSelection = () => {
  refreshView();
  drawViewport();
};

const onKeyDown = (event: KeyboardEvent) => {
  if (!Modes.animate || (event.key !== 'Delete' && event.key !== 'Backspace')) return;
  const tag = (event.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (event.target as HTMLElement | null)?.isContentEditable) return;
  // Let Blockbench delete selected keyframes first when any keyframe is selected
  if ((Timeline as unknown as { selected?: unknown[] }).selected?.length) return;
  const selected = [
    ...(elements?.textDisplay.ElementClass.selected ?? []),
    ...(elements?.camera.ElementClass.selected ?? []),
    ...(elements?.particleEmitter.ElementClass.selected ?? []),
  ];
  if (selected.length === 0) return;
  event.preventDefault();
  event.stopPropagation();
  deleteParadisuElements(selected, () => {
    refreshView();
    drawViewport();
    sendSoon();
  });
};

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
  icon: ICON_PARADISU,
  version: '0.5.0',
  variant: 'desktop',
  min_version: '5.0.0',
  onload() {
    unregisterIcons = registerIcons();
    unregisterAuthoring = registerAuthoring();
    if (typeof OutlinerElement !== 'undefined' && typeof NodePreviewController !== 'undefined') {
      elements = registerParadisuElements({
        fonts,
        getPresets: () => modelData().particles,
        onChange: () => {
          refreshView();
          drawViewport();
          sendSoon();
        },
        onEditPreset: editParticlePreset,
        onToggleAttachInGame: toggleAttachInGameCamera,
        isAttachedInGame: cam => view.attachedCamera === cam.name.toLowerCase(),
      });
    }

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
    if (typeof document !== 'undefined') document.addEventListener('keydown', onKeyDown, true);

    const addTextAction = makeAction('add_text', 'Add Text Display', ICON_TEXT_DISPLAY, createTextDisplay, 'edit');
    const addCameraAction = makeAction('add_camera', 'Add Camera', ICON_CAMERA, createCamera, 'edit');
    const addEmitterAction = makeAction('add_emitter', 'Add Particle Emitter', ICON_PARTICLE_EMITTER, createParticleEmitter, 'edit');

    // Add custom elements to Blockbench's native Outliner `+` dropdown
    if (BarItems.add_element?.side_menu?.structure) {
      const sep = new MenuSeparator('paradisu');
      addMenuEntries.push(sep, addTextAction, addCameraAction, addEmitterAction);
      BarItems.add_element.side_menu.structure.push(...addMenuEntries);
    }

    panel = createPanel();
    topMenu = new BarMenu(
      'paradisu',
      [
        addTextAction,
        addCameraAction,
        addEmitterAction,
        '-',
        makeAction('particle_studio', 'Particle Studio…', 'auto_awesome', () => {
          openParticleStudioDialog(defaultParticleEffect('spark_burst'), saved => {
            editModelData(d => {
              d.particles[saved.name] = saved;
            });
          });
        }),
        makeAction('import_snowstorm', 'Import Snowstorm Particle…', 'file_open', () => {
          importSnowstormDialog(imported => {
            editModelData(d => {
              d.particles[imported.name] = imported;
            });
            say(`Imported Snowstorm particle "${imported.name}"`);
          });
        }),
        makeAction('sound_browser', 'Sound Browser…', 'volume_up', soundBrowserDialog),
        '-',
        makeAction('connect', 'Pair / Connect…', 'link', connectDialog),
        makeAction('preview', 'Preview Current Model', 'play_circle', () => attempt(() => previewCurrent())),
        makeAction('detach_camera', 'Detach In-Game Camera', 'videocam_off', detachInGameCamera),
        '-',
        makeAction('pack_dir', 'Set Resource Pack Folder…', 'folder_open', choosePackDirectory),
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
    if (typeof document !== 'undefined') document.removeEventListener('keydown', onKeyDown, true);

    if (BarItems.add_element?.side_menu?.structure) {
      const s = BarItems.add_element.side_menu.structure;
      for (const entry of addMenuEntries) {
        const idx = s.indexOf(entry);
        if (idx !== -1) s.splice(idx, 1);
      }
    }
    addMenuEntries.splice(0);

    overlay.clear();
    particleOverlay.clear();
    elements?.unregister();
    elements = undefined;
    unregisterAuthoring?.();
    unregisterAuthoring = undefined;
    unregisterIcons?.();
    unregisterIcons = undefined;
    panel?.delete();
    panel = undefined;
    topMenu?.delete();
    topMenu = undefined;
    actions.splice(0).forEach(a => a.delete());
    client.close();
    view.connected = false;
    view.attachedCamera = '';
    server?.stop();
    server = undefined;
  },
});
