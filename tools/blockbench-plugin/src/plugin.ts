/**
 * The Blockbench plugin: shows the open model in game, following the timeline as it is scrubbed and edited, and edits
 * the triggers and texts stored in it. Built into one
 * file, `dist/paradisu.js`, whose name must match the plugin id.
 */
import { PreviewClient, type Paired, type Reply } from './client.ts';
import { registerAuthoring } from './authoring.ts';
import { LiveFollower, type TimelineNow } from './live.ts';
import { marksAt, Overlay } from './overlay.ts';
import { preparePreview } from './preview.ts';
import { PackServer } from './server.ts';

interface ModelData {
  triggers: Record<string, string | number>[];
  textDisplays: { text: string; locator?: string; offset?: number[] }[];
}

const SETTINGS = 'paradisu_preview';

/** How long after the last edit the model is sent again, and the wait between attempts to reconnect. */
const EDIT_DELAY = 250;
const RETRY_DELAY = 1000;
const MAX_RETRY_DELAY = 10_000;

const client = new PreviewClient();
const actions: Action[] = [];
const overlay = new Overlay();
let unregisterAuthoring: (() => void) | undefined;
let panel: Panel | undefined;
let server: PackServer | undefined;
let port = 0;
let paired: Paired | undefined;
/** Models previewed, which edits and saves preview again. */
const previewed = new Set<string>();
/** The model the server is showing. */
let shown: string | undefined;
let working = false;
/** A preview was asked for while another was on its way. */
let again = false;
let editTimer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = RETRY_DELAY;

/** What the panel shows. Vue watches it. */
const view = {
  connected: false,
  status: 'Not connected',
  live: true,
  problems: [] as { severity: string; message: string }[],
  triggers: [] as string[],
  texts: [] as string[],
};

const settings = (): { url?: string; session?: string } => JSON.parse(localStorage.getItem(SETTINGS) ?? '{}');
const remember = (values: object) => localStorage.setItem(SETTINGS, JSON.stringify({ ...settings(), ...values }));

const animations = () => globalThis.Animation as unknown as BlockbenchAnimations;

const say = (message: string) => Blockbench.showQuickMessage(message, 3000);
const problem = (message: string) => Blockbench.showMessageBox({ title: 'Paradisu', message });

/** Runs something that talks to the server, showing what goes wrong. */
function attempt(task: () => Promise<unknown>): void {
  task().catch(error => problem(error instanceof Error ? error.message : String(error)));
}

function dialog(title: string, form: Record<string, FormField>, confirm: (result: Record<string, string | number>) => void) {
  new Dialog({ id: 'paradisu_dialog', title, form, onConfirm: confirm }).show();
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
  follower.stop();
  client.close();
  view.connected = false;
  await client.connect(url);
  const session = settings().session;
  paired = code
    ? await client.request<Paired>('pair', { code })
    : await client.request<Paired>('resume', { session });
  remember({ url, session: paired.session });
  retryDelay = RETRY_DELAY;
  view.connected = true;
  view.status = `Connected as ${paired.player}`;
  say(view.status);
  // The server takes its preview away when the connection drops
  // A model the server refuses is no reason to connect again
  if (Project && previewed.has(Project.uuid)) await preview(true).catch((error: Error) => (view.status = error.message));
}

/** Tries to resume the session until it works, or the server says it is over. */
function reconnect(): void {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    const { url, session } = settings();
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
  follower.stop();
  view.connected = false;
  view.status = 'Disconnected from the server';
  say(view.status);
  // 1000 and 1008 are the server ending it on purpose: another window took over, or the permission is gone
  if (code !== 1000 && code !== 1008) reconnect();
}

/** Where the timeline is, if it is the shown model's. */
function timelineNow(): TimelineNow | undefined {
  const animation = Project && Project.uuid === shown ? animations().selected : null;
  if (!animation) return undefined;
  return {
    clip: animation.name,
    time: Timeline.time,
    playing: Timeline.playing,
    speed: Timeline.playback_speed / 100,
    loop: BarItems.looped_animation_playback?.value ? 'loop' : animation.loop,
    length: animation.length,
  };
}

const follower = new LiveFollower(timelineNow, state => client.send('preview.state', state));

function follow(): void {
  if (view.live && client.connected) follower.update();
}

/** Draws the texts and particles of this moment over the model. */
function drawMarks(): void {
  if (!Project || !Modes.animate) return overlay.clear();
  const effects = animations().selected?.animators?.effects;
  const keyframes = effects ? Object.values(effects).flatMap(channel => (Array.isArray(channel) ? channel : [])) : [];
  overlay.draw(marksAt(Timeline.time, keyframes, data().textDisplays));
}

function setLive(live: boolean): void {
  view.live = live;
  if (live) follow();
  else follower.release();
}

/** Sends the model again shortly after the last change to it. */
function sendSoon(): void {
  if (!view.live || !client.connected || !Project || !previewed.has(Project.uuid)) return;
  clearTimeout(editTimer);
  editTimer = setTimeout(() => attempt(() => preview(true)), EDIT_DELAY);
}

function connectDialog(): void {
  const saved = settings();
  dialog(
    'Connect to a server',
    {
      url: { label: 'Server', value: saved.url ?? 'ws://127.0.0.1:8765' },
      code: {
        label: 'Code from /paradisu animation pair',
        value: '',
        description: 'Leave empty to reconnect with the last session',
      },
    },
    result => attempt(() => connect(String(result.url).trim(), String(result.code).trim())),
  );
}

function modelName(): string {
  const path = Project!.save_path || Project!.export_path;
  const file = path ? path.split(/[\\/]/).pop()! : Project!.name;
  return file.replace(/\.[^.]*$/, '') || 'model';
}

/** Selects what an issue is about, if it names a bone or an animation. */
function reveal(message: string): void {
  const [, kind, name] = /(Bone|Animation) `([^`]+)`/.exec(message) ?? [];
  if (kind === 'Bone') Group.all.find(group => group.name.toLowerCase() === name.toLowerCase())?.select();
  if (kind === 'Animation') animations().all.find(animation => animation.name === name)?.select();
}

/** @param quiet whether this is an automatic send, which only lists problems in the panel */
async function preview(quiet = false): Promise<void> {
  if (!Project) throw new Error('Open a model first');
  if (!paired || !client.connected || !server) throw new Error('Connect to a server first');
  if (working) {
    again = true;
    return;
  }
  working = true;
  try {
    const project = Project.uuid;
    const crypto = requireNativeModule('crypto');
    const result = await preparePreview(modelName(), Codecs.project.compile(), paired.sessionId, bytes =>
      crypto.createHash('sha1').update(bytes).digest('hex'),
    );
    view.problems = result.issues.map(({ severity, message }) => ({ severity, message }));
    const errors = result.issues.filter(issue => issue.severity === 'error');
    if (errors.length > 0) {
      if (quiet) return;
      reveal(errors[0].message);
      problem(errors.map(issue => issue.message).join('\n\n'));
      return;
    }
    server.add(result.update!.packHash, result.zip!);
    await client.request<Reply>('model.update', { ...result.update, port, path: server.path });
    previewed.add(project);
    shown = project;
    follower.reset();
    follow();
    if (!quiet) say('Showing the model in game');
  } finally {
    working = false;
    if (again) {
      again = false;
      attempt(() => preview(true));
    }
  }
}

function placeDialog(): void {
  dialog(
    'Place the released model where you stand',
    { name: { label: 'Name of the placement', value: '' } },
    result => attempt(async () => {
      await client.request('preview.place', { name: String(result.name).trim(), model: modelName().toLowerCase() });
      say('Placed');
    }),
  );
}

/** The triggers and texts of the open model. */
function data(): ModelData {
  const stored = (Project?.paradisu ?? {}) as Partial<ModelData>;
  return { triggers: stored.triggers ?? [], textDisplays: stored.textDisplays ?? [] };
}

function change(edit: (data: ModelData) => void): void {
  if (!Project) return;
  const next = data();
  edit(next);
  Project.paradisu = next;
  Project.saved = false;
  refresh();
  drawMarks();
  sendSoon();
}

const describeTrigger = (t: Record<string, string | number>) => `${t.type}: ${t.clip} (${t.audience})`;

/** Lists the open model's triggers and texts in the panel. */
function refresh(): void {
  const { triggers, textDisplays } = data();
  view.triggers = triggers.map(describeTrigger);
  view.texts = textDisplays.map(entry => entry.text);
}

function addTriggerDialog(): void {
  if (!Project || animations().all.length === 0) return problem('Open a model with an animation first');
  dialog(
    'Add a trigger',
    {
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
      radius: { label: 'Distance in blocks (coming near)', type: 'number', value: 5 },
      width: { label: 'Click box width (clicking)', type: 'number', value: 1 },
      height: { label: 'Click box height (clicking)', type: 'number', value: 2 },
    },
    result => {
      const { permission, ...trigger } = result;
      if (trigger.audience === 'permission') {
        if (!String(permission).trim()) return problem('Enter the permission');
        trigger.audience = `permission:${String(permission).trim()}`;
      }
      change(d => d.triggers.push(trigger));
      say('Trigger added');
    },
  );
}

function addTextDialog(): void {
  if (!Project) return problem('Open a model first');
  dialog(
    'Add text',
    {
      text: { label: 'Text (MiniMessage, such as <gold>Hello)', value: '' },
      locator: { label: 'Bone to put it at (optional)', value: '' },
      x: { label: 'Offset east, in blocks', type: 'number', value: 0 },
      y: { label: 'Offset up, in blocks', type: 'number', value: 1 },
      z: { label: 'Offset south, in blocks', type: 'number', value: 0 },
    },
    result => {
      const text = String(result.text).trim();
      if (!text) return;
      const locator = String(result.locator).trim();
      change(d =>
        d.textDisplays.push({
          text,
          ...(locator ? { locator } : {}),
          offset: [Number(result.x), Number(result.y), Number(result.z)],
        }),
      );
      say('Text added');
    },
  );
}

function removeDialog(title: string, key: keyof ModelData, describe: (entry: any) => string): void {
  const entries: unknown[] = data()[key];
  if (entries.length === 0) return problem('This model has none');
  dialog(
    title,
    {
      index: {
        label: 'Remove',
        type: 'select',
        value: '0',
        options: Object.fromEntries(entries.map((entry, i) => [String(i), describe(entry)])),
      },
    },
    result => change(d => d[key].splice(Number(result.index), 1)),
  );
}

function exportToRepository(): void {
  if (!Project) return problem('Open a model first');
  const directory = Blockbench.pickDirectory({ title: 'Choose your ParadisuResourcePack folder', resource_id: SETTINGS });
  if (!directory) return;
  const fs = requireNativeModule('fs', { scope: directory });
  if (!fs) return;
  const folder = `${directory}/models-src`;
  if (!fs.existsSync(folder)) fs.mkdirSync(folder);
  const file = `${folder}/${modelName().toLowerCase()}.bbmodel`;
  fs.writeFileSync(file, Codecs.project.compile());
  say(`Saved to ${file}. Commit it and open a pull request`);
}

/** Keeps the `paradisu` key of the .bbmodel, which Blockbench does not know about. */
const writeData = ({ model }: CompileEvent) => {
  const stored = data();
  if (stored.triggers.length > 0 || stored.textDisplays.length > 0) model.paradisu = stored;
};
const readData = ({ model }: CompileEvent) => {
  if (Project) Project.paradisu = model.paradisu;
  refresh();
};

const onSaved = ({ saved }: { saved: boolean }) => {
  if (saved && view.live && client.connected && Project && previewed.has(Project.uuid)) attempt(() => preview(true));
};
/** Edits of animations are sent as they are made. Texture and shape edits wait for a save: the client reloads a pack. */
const onEdit = ({ aspects }: { aspects?: EditAspects }) => {
  if (aspects?.keyframes || aspects?.animations) {
    drawMarks();
    sendSoon();
  }
};
const onUndo = ({ entry }: { entry?: { before?: { aspects?: EditAspects } } }) => onEdit({ aspects: entry?.before?.aspects });
const onTimeline = () => {
  drawMarks();
  follow();
};

const TIMELINE_EVENTS: TimelineEvent[] = [
  'timeline_play',
  'timeline_pause',
  'display_animation_frame',
  'select_animation',
  'select_mode',
];

function action(id: string, name: string, icon: string, click: () => void): void {
  const created = new Action(`paradisu_${id}`, { name: `Paradisu: ${name}`, icon, click });
  MenuBar.addAction(created, 'tools');
  actions.push(created);
}

const PANEL = `
<div style="padding: 6px; overflow-y: auto; user-select: text">
  <p>{{ status }}</p>
  <div style="display: flex; gap: 4px; flex-wrap: wrap">
    <button v-if="!connected" @click="connect">Connect…</button>
    <button v-if="connected" @click="send">Send model</button>
    <button v-if="connected" @click="bring">Bring to me</button>
  </div>
  <label style="display: flex; gap: 6px; margin: 6px 0">
    <input type="checkbox" :checked="live" @change="toggle($event.target.checked)">
    Live: the game follows the timeline and edits
  </label>
  <template v-if="problems.length">
    <h4>Problems</h4>
    <ul>
      <li v-for="p in problems" @click="show(p.message)" style="cursor: pointer">{{ p.severity }}: {{ p.message }}</li>
    </ul>
  </template>
  <h4>Triggers</h4>
  <ul><li v-for="t in triggers">{{ t }}</li></ul>
  <button @click="addTrigger">Add…</button>
  <button v-if="triggers.length" @click="removeTrigger">Remove…</button>
  <h4>Texts</h4>
  <ul><li v-for="t in texts">{{ t }}</li></ul>
  <button @click="addText">Add…</button>
  <button v-if="texts.length" @click="removeText">Remove…</button>
</div>`;

function createPanel(): Panel {
  return new Panel('paradisu', {
    name: 'Paradisu',
    icon: 'movie',
    condition: { modes: ['animate'] },
    default_position: { slot: 'right_bar', height: 360 },
    component: {
      data: () => view,
      methods: {
        connect: connectDialog,
        send: () => attempt(() => preview()),
        bring: () => attempt(async () => {
          await client.request('preview.move');
          // It is a new model, which knows nothing of the timeline yet
          follower.reset();
          follow();
        }),
        toggle: setLive,
        show: reveal,
        addTrigger: addTriggerDialog,
        removeTrigger: () => removeDialog('Remove a trigger', 'triggers', describeTrigger),
        addText: addTextDialog,
        removeText: () => removeDialog('Remove a text', 'textDisplays', t => t.text),
      },
      template: PANEL,
    },
  });
}

BBPlugin.register('paradisu', {
  title: 'Paradisu',
  author: 'Paradisu',
  description: 'Preview animated models on the Paradisu server',
  icon: 'movie',
  version: '0.3.0',
  variant: 'desktop',
  min_version: '5.0.0',
  onload() {
    unregisterAuthoring = registerAuthoring();
    client.onStatus = status => say(status === 'loading' ? 'Your client is loading the pack…' : `Pack ${status}`);
    client.onClose = disconnected;
    client.onError = message => (view.status = message);
    Codecs.project.on('compile', writeData);
    Codecs.project.on('parsed', readData);
    Blockbench.on('saved_state_changed', onSaved);
    Blockbench.on('finished_edit', onEdit);
    Blockbench.on('undo', onUndo);
    Blockbench.on('redo', onUndo);
    TIMELINE_EVENTS.forEach(event => Blockbench.on(event, onTimeline));
    panel = createPanel();
    refresh();
    action('connect', 'Connect…', 'link', connectDialog);
    action('preview', 'Send model', 'play_circle', () => attempt(() => preview()));
    action('export', 'Save to the resource pack repository…', 'upload', exportToRepository);
    action('place', 'Place released model…', 'add_location', placeDialog);
    // Pick up where the last run left off, if that server is there
    const { url, session } = settings();
    if (url && session) connect(url, '').catch(() => client.close());
  },
  onunload() {
    clearTimeout(editTimer);
    clearTimeout(retryTimer);
    follower.stop();
    Codecs.project.removeListener('compile', writeData);
    Codecs.project.removeListener('parsed', readData);
    Blockbench.removeListener('saved_state_changed', onSaved);
    Blockbench.removeListener('finished_edit', onEdit);
    Blockbench.removeListener('undo', onUndo);
    Blockbench.removeListener('redo', onUndo);
    TIMELINE_EVENTS.forEach(event => Blockbench.removeListener(event, onTimeline));
    overlay.clear();
    unregisterAuthoring?.();
    panel?.delete();
    panel = undefined;
    actions.splice(0).forEach(a => a.delete());
    client.close();
    view.connected = false;
    server?.stop();
    server = undefined;
  },
});
