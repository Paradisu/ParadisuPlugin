/**
 * The Blockbench plugin: previews the open model in game, and edits the triggers and texts stored in it. Built into one
 * file, `dist/paradisu.js`, whose name must match the plugin id.
 */
import { PreviewClient, type Paired, type Reply } from './client.ts';
import { preparePreview } from './preview.ts';
import { PackServer } from './server.ts';

interface ModelData {
  triggers: Record<string, string | number>[];
  textDisplays: { text: string; locator?: string; offset?: number[] }[];
}

const SETTINGS = 'paradisu_preview';

const client = new PreviewClient();
const actions: Action[] = [];
let server: PackServer | undefined;
let port = 0;
let paired: Paired | undefined;
let autoPreview = false;
/** Models previewed since connecting, which saving previews again. */
const previewed = new Set<string>();
let working = false;
/** A preview was asked for while another was on its way. */
let again = false;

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
  client.close();
  await client.connect(url);
  const session = settings().session;
  paired = code
    ? await client.request<Paired>('pair', { code })
    : await client.request<Paired>('resume', { session });
  remember({ url, session: paired.session });
  previewed.clear();
  say(`Connected as ${paired.player}`);
}

function connectDialog(): void {
  const saved = settings();
  dialog(
    'Connect to a server',
    {
      url: { label: 'Server', value: saved.url ?? 'ws://127.0.0.1:8765' },
      code: {
        label: 'Code from /animation pair',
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

async function preview(): Promise<void> {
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
    const errors = result.issues.filter(issue => issue.severity === 'error');
    if (errors.length > 0) {
      reveal(errors[0].message);
      problem(errors.map(issue => issue.message).join('\n\n'));
      return;
    }
    server.add(result.update!.packHash, result.zip!);
    const reply = await client.request<Reply>('model.update', { ...result.update, port, path: server.path });
    previewed.add(project);
    const clip = animations().selected?.name;
    if (clip && reply.clips?.includes(clip)) await client.request('preview.play', { clip });
    const warnings = result.issues.length;
    say(warnings > 0 ? `Previewing, with ${warnings} warnings: ${result.issues[0].message}` : 'Previewing in game');
  } finally {
    working = false;
    if (again) {
      again = false;
      attempt(preview);
    }
  }
}

function playback(type: 'preview.play' | 'preview.stop'): Promise<unknown> {
  const clip = animations().selected?.name;
  if (!clip) return Promise.reject(new Error('Select an animation first'));
  return client.request(type, { clip });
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
};
const onSaved = ({ saved }: { saved: boolean }) => {
  if (saved && autoPreview && client.connected && Project && previewed.has(Project.uuid)) attempt(preview);
};

function action(id: string, name: string, icon: string, click: () => void): void {
  const created = new Action(`paradisu_${id}`, { name: `Paradisu: ${name}`, icon, click });
  MenuBar.addAction(created, 'tools');
  actions.push(created);
}

BBPlugin.register('paradisu', {
  title: 'Paradisu',
  author: 'Paradisu',
  description: 'Preview animated models on the Paradisu server',
  icon: 'movie',
  version: '0.1.0',
  variant: 'desktop',
  min_version: '5.0.0',
  onload() {
    client.onStatus = status => say(status === 'loading' ? 'Your client is loading the pack…' : `Pack ${status}`);
    client.onClose = () => say('Disconnected from the server');
    Codecs.project.on('compile', writeData);
    Codecs.project.on('parsed', readData);
    Blockbench.on('saved_state_changed', onSaved);
    action('connect', 'Connect…', 'link', connectDialog);
    action('preview', 'Preview in game', 'play_circle', () => attempt(preview));
    action('auto_preview', 'Preview on save (on/off)', 'autorenew', () => {
      autoPreview = !autoPreview;
      say(`Preview on save is ${autoPreview ? 'on' : 'off'}`);
    });
    action('play', 'Play animation', 'play_arrow', () => attempt(() => playback('preview.play')));
    action('stop', 'Stop animation', 'stop', () => attempt(() => playback('preview.stop')));
    action('move', 'Bring preview to me', 'near_me', () => attempt(() => client.request('preview.move')));
    action('add_trigger', 'Add trigger…', 'sensors', addTriggerDialog);
    action('remove_trigger', 'Remove trigger…', 'sensors_off', () =>
      removeDialog('Remove a trigger', 'triggers', t => `${t.type}: ${t.clip} (${t.audience})`),
    );
    action('add_text', 'Add text…', 'title', addTextDialog);
    action('remove_text', 'Remove text…', 'format_clear', () => removeDialog('Remove a text', 'textDisplays', t => t.text));
    action('export', 'Save to the resource pack repository…', 'upload', exportToRepository);
    action('place', 'Place released model…', 'add_location', placeDialog);
  },
  onunload() {
    Codecs.project.removeListener('compile', writeData);
    Codecs.project.removeListener('parsed', readData);
    Blockbench.removeListener('saved_state_changed', onSaved);
    actions.splice(0).forEach(a => a.delete());
    client.close();
    server?.stop();
    server = undefined;
  },
});
