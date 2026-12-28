/**
 * Resource pack `sounds.json` scanner and WebAudio API sound preview player for Blockbench.
 */

export interface SoundEntry {
  id: string;
  files: string[];
  custom: boolean;
}

const COMMON_VANILLA_SOUNDS = [
  'minecraft:block.bell.use',
  'minecraft:block.amethyst_block.chime',
  'minecraft:block.anvil.land',
  'minecraft:block.chest.open',
  'minecraft:block.chest.close',
  'minecraft:block.note_block.harp',
  'minecraft:block.note_block.pling',
  'minecraft:block.piston.extend',
  'minecraft:block.piston.contract',
  'minecraft:block.portal.ambient',
  'minecraft:block.wooden_door.open',
  'minecraft:block.wooden_door.close',
  'minecraft:entity.experience_orb.pickup',
  'minecraft:entity.firework_rocket.launch',
  'minecraft:entity.firework_rocket.blast',
  'minecraft:entity.generic.explode',
  'minecraft:entity.lightning_bolt.thunder',
  'minecraft:entity.player.levelup',
  'minecraft:ui.button.click',
];

export class SoundLibrary {
  private readonly entries = new Map<string, SoundEntry>();
  private ctx: AudioContext | undefined;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly active = new Set<AudioBufferSourceNode>();
  private packDir: string | undefined;

  constructor() {
    for (const id of COMMON_VANILLA_SOUNDS) {
      this.entries.set(id, { id, files: [], custom: false });
    }
  }

  list(): SoundEntry[] {
    return [...this.entries.values()].sort((a, b) => Number(b.custom) - Number(a.custom) || a.id.localeCompare(b.id));
  }

  /** Scans `assets/<ns>/sounds.json` inside a resource pack folder. */
  loadFromPack(directory: string): number {
    this.packDir = directory;
    const fs = typeof requireNativeModule === 'function' ? requireNativeModule('fs', { scope: directory }) : undefined;
    if (!fs) return 0;
    const assetsDir = `${directory}/assets`;
    if (!fs.existsSync(assetsDir)) return 0;

    let count = 0;
    for (const ns of fs.readdirSync(assetsDir)) {
      const soundsJson = `${assetsDir}/${ns}/sounds.json`;
      if (!fs.existsSync(soundsJson)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(soundsJson, 'utf8')) as Record<string, { sounds?: (string | { name: string })[] }>;
        for (const [key, def] of Object.entries(parsed)) {
          const id = `${ns}:${key}`;
          const files = (def.sounds ?? []).map(s => {
            const raw = typeof s === 'string' ? s : s.name;
            const [sNs, rel] = raw.includes(':') ? raw.split(':') : [ns, raw];
            return `${directory}/assets/${sNs}/sounds/${rel}.ogg`;
          });
          this.entries.set(id, { id, files, custom: true });
          count++;
        }
      } catch {
        // Ignore malformed sounds.json
      }
    }
    return count;
  }

  /** Plays a sound via WebAudio API with volume, pitch, and optional pitchVariance. */
  async play(
    soundId: string,
    options: { volume?: number; pitch?: number; pitchVariance?: number; fallbackFile?: string } = {},
  ): Promise<boolean> {
    if (typeof AudioContext === 'undefined') return false;
    const entry = this.entries.get(soundId.includes(':') ? soundId : `minecraft:${soundId}`);
    const filePath = entry?.files.length
      ? entry.files[Math.floor(Math.random() * entry.files.length)]
      : options.fallbackFile;
    if (!filePath || !this.packDir) return false;

    const fs = typeof requireNativeModule === 'function' ? requireNativeModule('fs', { scope: this.packDir }) : undefined;
    if (!fs || !fs.existsSync(filePath)) return false;

    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') await this.ctx.resume();

    let buffer = this.buffers.get(filePath);
    if (!buffer) {
      const bytes = fs.readFileSync(filePath);
      const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      buffer = await this.ctx.decodeAudioData(ab);
      if (this.buffers.size >= 64) {
        const oldest = this.buffers.keys().next().value;
        if (oldest) this.buffers.delete(oldest);
      }
      this.buffers.set(filePath, buffer);
    }

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const variance = options.pitchVariance ?? 0;
    const delta = variance > 0 ? (Math.random() * 2 - 1) * variance : 0;
    source.playbackRate.value = Math.min(2, Math.max(0.5, (options.pitch ?? 1) + delta));

    const gain = this.ctx.createGain();
    gain.gain.value = Math.min(2, Math.max(0, options.volume ?? 1));
    source.connect(gain);
    gain.connect(this.ctx.destination);
    source.onended = () => this.active.delete(source);
    this.active.add(source);
    source.start();
    return true;
  }

  stopAll(): void {
    this.active.forEach(s => {
      try {
        s.stop();
      } catch {
        // Already stopped
      }
    });
    this.active.clear();
  }
}
