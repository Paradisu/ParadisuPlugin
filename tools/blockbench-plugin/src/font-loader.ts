/**
 * Minecraft Resource Pack font loader for Blockbench Text Display preview.
 * Supports `bitmap`, `ttf`, `space`, and `reference` providers from `assets/<ns>/font/*.json`.
 */

export interface BitmapGlyph {
  kind: 'bitmap';
  image: HTMLImageElement;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  height: number;
  ascent: number;
  advance: number;
}

export interface SpaceGlyph {
  kind: 'space';
  advance: number;
}

export interface TtfFontSpec {
  family: string;
  size: number;
  shiftX: number;
  shiftY: number;
}

export interface LoadedFont {
  id: string;
  glyphs: Map<string, BitmapGlyph | SpaceGlyph>;
  ttf?: TtfFontSpec;
}

/** Approximate vanilla Minecraft Mojangles character widths (in MC pixels, excluding 1px gap). */
const DEFAULT_WIDTHS: Record<string, number> = {
  ' ': 3, '!': 1, '"': 3, "'": 1, '(': 3, ')': 3, ',': 1, '.': 1, ':': 1, ';': 1,
  I: 3, '[': 3, ']': 3, '`': 2, f: 4, i: 1, k: 4, l: 2, t: 3, '{': 3, '|': 1, '}': 3, '~': 6,
};

export function defaultGlyphAdvance(ch: string): number {
  return (DEFAULT_WIDTHS[ch] ?? 5) + 1;
}

export class FontRegistry {
  private readonly fonts = new Map<string, LoadedFont>();
  private packDir: string | undefined;

  list(): string[] {
    return ['minecraft:default', ...[...this.fonts.keys()].filter(k => k !== 'minecraft:default').sort()];
  }

  get(fontId: string): LoadedFont | undefined {
    const normalized = fontId.includes(':') ? fontId : `minecraft:${fontId}`;
    return this.fonts.get(normalized);
  }

  /** Measures the advance width of a single character in Minecraft pixels. */
  measureChar(ch: string, fontId = 'minecraft:default', bold = false): number {
    const font = this.get(fontId);
    const glyph = font?.glyphs.get(ch);
    if (glyph) {
      return glyph.advance + (bold && glyph.kind === 'bitmap' ? 1 : 0);
    }
    return defaultGlyphAdvance(ch) + (bold ? 1 : 0);
  }

  /** Scans a resource pack directory for `assets/<ns>/font/*.json`. */
  async loadFromPack(directory: string): Promise<number> {
    this.packDir = directory;
    this.fonts.clear();
    const fs = typeof requireNativeModule === 'function' ? requireNativeModule('fs', { scope: directory }) : undefined;
    if (!fs) return 0;
    const assetsDir = `${directory}/assets`;
    if (!fs.existsSync(assetsDir)) return 0;

    let loaded = 0;
    for (const ns of fs.readdirSync(assetsDir)) {
      const fontDir = `${assetsDir}/${ns}/font`;
      if (!fs.existsSync(fontDir)) continue;
      for (const file of fs.readdirSync(fontDir)) {
        if (!file.endsWith('.json')) continue;
        const fontId = `${ns}:${file.slice(0, -5)}`;
        try {
          const raw = JSON.parse(fs.readFileSync(`${fontDir}/${file}`, 'utf8')) as { providers?: any[] };
          const font = await this.parseProviders(fontId, raw.providers ?? [], directory, fs, new Set([fontId]));
          this.fonts.set(fontId, font);
          loaded++;
        } catch {
          // Ignore malformed font JSON files
        }
      }
    }
    return loaded;
  }

  get directory(): string | undefined {
    return this.packDir;
  }

  private async parseProviders(
    fontId: string,
    providers: any[],
    packDir: string,
    fs: typeof import('node:fs'),
    visited: Set<string>,
  ): Promise<LoadedFont> {
    const font: LoadedFont = { id: fontId, glyphs: new Map() };
    for (const p of providers) {
      if (!p || typeof p !== 'object') continue;
      if (p.type === 'space' && p.advances && typeof p.advances === 'object') {
        for (const [ch, adv] of Object.entries(p.advances)) {
          font.glyphs.set(ch, { kind: 'space', advance: Number(adv) || 0 });
        }
      } else if (p.type === 'bitmap' && typeof p.file === 'string' && Array.isArray(p.chars)) {
        const [ns, rel] = p.file.includes(':') ? p.file.split(':') : ['minecraft', p.file];
        const pngPath = `${packDir}/assets/${ns}/textures/${rel}`;
        if (!fs.existsSync(pngPath)) continue;
        const base64 = fs.readFileSync(pngPath).toString('base64');
        const img = await loadImage(`data:image/png;base64,${base64}`);
        const rows = p.chars.length;
        const cols = Math.max(1, ...p.chars.map((r: string) => [...r].length));
        const cw = Math.floor(img.width / cols);
        const ch = Math.floor(img.height / rows);
        const height = Number(p.height ?? 8);
        const ascent = Number(p.ascent ?? 7);
        for (let r = 0; r < rows; r++) {
          const chars = [...String(p.chars[r])];
          for (let c = 0; c < chars.length; c++) {
            const code = chars[c];
            if (code === '\u0000') continue;
            const adv = Math.max(1, Math.round((cw / Math.max(1, ch)) * height)) + 1;
            font.glyphs.set(code, {
              kind: 'bitmap',
              image: img,
              sx: c * cw,
              sy: r * ch,
              sw: cw,
              sh: ch,
              height,
              ascent,
              advance: adv,
            });
          }
        }
      } else if (p.type === 'ttf' && typeof p.file === 'string' && typeof FontFace !== 'undefined') {
        const [ns, rel] = p.file.includes(':') ? p.file.split(':') : ['minecraft', p.file];
        const ttfPath = `${packDir}/assets/${ns}/font/${rel}`;
        if (!fs.existsSync(ttfPath)) continue;
        const family = `paradisu_${fontId.replace(/[^a-z0-9_]/gi, '_')}`;
        try {
          const bytes = fs.readFileSync(ttfPath);
          const face = new FontFace(family, bytes);
          await face.load();
          (document as any).fonts?.add(face);
          font.ttf = {
            family,
            size: Number(p.size ?? 11),
            shiftX: Array.isArray(p.shift) ? Number(p.shift[0]) || 0 : 0,
            shiftY: Array.isArray(p.shift) ? Number(p.shift[1]) || 0 : 0,
          };
        } catch {
          // Ignore unsupported font face
        }
      } else if (p.type === 'reference' && typeof p.id === 'string') {
        const refId = p.id.includes(':') ? p.id : `minecraft:${p.id}`;
        if (visited.has(refId)) continue;
        visited.add(refId);
        const [ns, name] = refId.split(':');
        const refPath = `${packDir}/assets/${ns}/font/${name}.json`;
        if (!fs.existsSync(refPath)) continue;
        try {
          const raw = JSON.parse(fs.readFileSync(refPath, 'utf8')) as { providers?: any[] };
          const ref = await this.parseProviders(refId, raw.providers ?? [], packDir, fs, visited);
          ref.glyphs.forEach((g, k) => {
            if (!font.glyphs.has(k)) font.glyphs.set(k, g);
          });
          if (!font.ttf && ref.ttf) font.ttf = ref.ttf;
        } catch {
          // Ignore
        }
      }
    }
    return font;
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
