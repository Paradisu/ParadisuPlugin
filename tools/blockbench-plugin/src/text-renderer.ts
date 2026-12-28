/**
 * Pure MiniMessage parser, Minecraft line wrapper, and Canvas2D Text Display renderer.
 * Supports colors, hex, gradients, bold/italic/underlined/strikethrough, `<font:ns:name>`, and custom fonts.
 */
import type { TextDisplayConfig } from '@paradisu/animation-format';
import { defaultGlyphAdvance, type FontRegistry } from './font-loader.ts';
import { minecraftGlyph } from './minecraft-font.ts';

export interface TextStyle {
  color: string;
  bold: boolean;
  italic: boolean;
  underlined: boolean;
  strikethrough: boolean;
  font: string;
}

export interface StyledRun {
  text: string;
  style: TextStyle;
}

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  dark_blue: '#0000aa',
  dark_green: '#00aa00',
  dark_aqua: '#00aaaa',
  dark_red: '#aa0000',
  dark_purple: '#aa00aa',
  gold: '#ffaa00',
  gray: '#aaaaaa',
  dark_gray: '#555555',
  blue: '#5555ff',
  green: '#55ff55',
  aqua: '#55ffff',
  red: '#ff5555',
  light_purple: '#ff55ff',
  yellow: '#ffff55',
  white: '#ffffff',
};

const DEFAULT_STYLE: TextStyle = {
  color: '#ffffff',
  bold: false,
  italic: false,
  underlined: false,
  strikethrough: false,
  font: 'minecraft:default',
};

/** Parses a MiniMessage string into flat styled runs (splitting explicit newlines as `'\n'`). */
export function parseMiniMessage(input: string): StyledRun[] {
  const runs: StyledRun[] = [];
  const stack: TextStyle[] = [{ ...DEFAULT_STYLE }];
  const current = () => stack[stack.length - 1];
  let buffer = '';

  const flush = () => {
    if (buffer.length > 0) {
      runs.push({ text: buffer, style: { ...current() } });
      buffer = '';
    }
  };

  for (let i = 0; i < input.length; i++) {
    if (input[i] === '\\' && input[i + 1] === '<') {
      buffer += '<';
      i++;
      continue;
    }
    if (input[i] === '\n') {
      flush();
      runs.push({ text: '\n', style: { ...current() } });
      continue;
    }
    if (input[i] !== '<') {
      buffer += input[i];
      continue;
    }
    const close = input.indexOf('>', i + 1);
    if (close < 0) {
      buffer += input[i];
      continue;
    }
    const tag = input.slice(i + 1, close).trim();
    const lower = tag.toLowerCase();
    flush();

    if (lower === 'newline' || lower === 'br') {
      runs.push({ text: '\n', style: { ...current() } });
      i = close;
      continue;
    }
    if (lower === 'reset' || lower === 'r') {
      stack.length = 1;
      stack[0] = { ...DEFAULT_STYLE };
      i = close;
      continue;
    }
    if (lower.startsWith('/')) {
      if (stack.length > 1) stack.pop();
      i = close;
      continue;
    }

    const next = { ...current() };
    if (lower in NAMED_COLORS) {
      next.color = NAMED_COLORS[lower];
      stack.push(next);
    } else if (/^#[0-9a-f]{6}$/i.test(lower)) {
      next.color = lower;
      stack.push(next);
    } else if (lower.startsWith('color:')) {
      const val = lower.slice(6);
      next.color = NAMED_COLORS[val] ?? (/^#[0-9a-f]{6}$/i.test(val) ? val : next.color);
      stack.push(next);
    } else if (lower.startsWith('gradient:')) {
      const first = lower.split(':')[1] ?? '#ffffff';
      next.color = NAMED_COLORS[first] ?? (/^#[0-9a-f]{6}$/i.test(first) ? first : '#ffffff');
      stack.push(next);
    } else if (lower === 'bold' || lower === 'b') {
      next.bold = true;
      stack.push(next);
    } else if (lower === 'italic' || lower === 'i' || lower === 'em') {
      next.italic = true;
      stack.push(next);
    } else if (lower === 'underlined' || lower === 'u') {
      next.underlined = true;
      stack.push(next);
    } else if (lower === 'strikethrough' || lower === 'st') {
      next.strikethrough = true;
      stack.push(next);
    } else if (lower.startsWith('font:')) {
      next.font = tag.slice(5).trim();
      stack.push(next);
    } else {
      // Unknown tag: keep literal
      buffer += `<${tag}>`;
    }
    i = close;
  }
  flush();
  return runs;
}

export interface WrappedLine {
  runs: StyledRun[];
  width: number;
}

/** Wraps styled runs into lines fitting within `lineWidth` Minecraft pixels. */
export function wrapRuns(runs: StyledRun[], lineWidth: number, fonts?: FontRegistry): WrappedLine[] {
  const measure = (ch: string, style: TextStyle) =>
    fonts ? fonts.measureChar(ch, style.font, style.bold) : defaultGlyphAdvance(ch) + (style.bold ? 1 : 0);

  const lines: WrappedLine[] = [];
  let curRuns: StyledRun[] = [];
  let curWidth = 0;

  const pushLine = () => {
    lines.push({ runs: curRuns, width: curWidth });
    curRuns = [];
    curWidth = 0;
  };

  for (const run of runs) {
    if (run.text === '\n') {
      pushLine();
      continue;
    }
    let seg = '';
    let segW = 0;
    for (const ch of [...run.text]) {
      const cw = measure(ch, run.style);
      if (curWidth + segW + cw > lineWidth && (curWidth > 0 || seg.length > 0)) {
        if (seg.length > 0) {
          curRuns.push({ text: seg, style: run.style });
          curWidth += segW;
        }
        pushLine();
        seg = ch === ' ' ? '' : ch;
        segW = ch === ' ' ? 0 : cw;
      } else {
        seg += ch;
        segW += cw;
      }
    }
    if (seg.length > 0) {
      curRuns.push({ text: seg, style: run.style });
      curWidth += segW;
    }
  }
  if (curRuns.length > 0 || lines.length === 0) pushLine();
  return lines;
}

/** Parses `#RRGGBB`, `#AARRGGBB`, `default`, or `transparent` into CSS rgba(). */
export function backgroundToCss(bg: string | undefined): string {
  if (!bg || bg === 'default') return 'rgba(0, 0, 0, 0.25)';
  if (bg === 'transparent') return 'rgba(0, 0, 0, 0)';
  const hex = bg.startsWith('#') ? bg.slice(1) : bg;
  if (hex.length === 6) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, 1)`;
  }
  if (hex.length === 8) {
    const a = parseInt(hex.slice(0, 2), 16) / 255;
    const r = parseInt(hex.slice(2, 4), 16);
    const g = parseInt(hex.slice(4, 6), 16);
    const b = parseInt(hex.slice(6, 8), 16);
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
  }
  return 'rgba(0, 0, 0, 0.25)';
}

/** Renders a TextDisplayConfig to an HTMLCanvasElement (at 4x Minecraft pixel resolution). */
export function renderTextDisplayCanvas(
  config: TextDisplayConfig,
  fonts?: FontRegistry,
): { canvas: HTMLCanvasElement; pixelWidth: number; pixelHeight: number } {
  const SCALE = 4;
  const LINE_H = 10;
  const PAD = 2;
  const runs = parseMiniMessage(config.text || ' ');
  const lines = wrapRuns(runs, Math.max(10, config.lineWidth ?? 200), fonts);
  const pixelWidth = Math.max(8, ...lines.map(l => l.width)) + PAD * 2;
  const pixelHeight = Math.max(LINE_H, lines.length * LINE_H) + PAD * 2;

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(pixelWidth * SCALE);
  canvas.height = Math.ceil(pixelHeight * SCALE);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = backgroundToCss(config.backgroundColor);
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const opacity = Math.min(1, Math.max(0, (config.textOpacity ?? 255) / 255));
  ctx.globalAlpha = opacity;
  const align = config.alignment ?? 'center';

  lines.forEach((line, li) => {
    let x = PAD;
    if (align === 'center') x = (pixelWidth - line.width) / 2;
    else if (align === 'right') x = pixelWidth - PAD - line.width;
    const y = PAD + li * LINE_H;

    for (const run of line.runs) {
      const font = fonts?.get(run.style.font);
      const weight = run.style.bold ? 'bold ' : '';
      const slant = run.style.italic ? 'italic ' : '';
      const family = font?.ttf?.family ?? 'monospace';
      ctx.font = `${slant}${weight}${8 * SCALE}px ${family}`;
      ctx.textBaseline = 'top';

      for (const ch of [...run.text]) {
        const glyph = font?.glyphs.get(ch);
        if (glyph?.kind === 'space') {
          x += glyph.advance;
          continue;
        }
        if (glyph?.kind === 'bitmap') {
          const gw = (glyph.sw / Math.max(1, glyph.sh)) * glyph.height;
          ctx.drawImage(
            glyph.image,
            glyph.sx,
            glyph.sy,
            glyph.sw,
            glyph.sh,
            x * SCALE,
            (y + (8 - glyph.ascent)) * SCALE,
            gw * SCALE,
            glyph.height * SCALE,
          );
          x += glyph.advance + (run.style.bold ? 1 : 0);
          continue;
        }
        const pixelGlyph = !font?.ttf ? minecraftGlyph(ch) : undefined;
        const adv = pixelGlyph
          ? pixelGlyph.width + 1 + (run.style.bold ? 1 : 0)
          : fonts
            ? fonts.measureChar(ch, run.style.font, run.style.bold)
            : defaultGlyphAdvance(ch);

        if (pixelGlyph) {
          const drawPixels = (ox: number, oy: number, color: string) => {
            ctx.fillStyle = color;
            for (let row = 0; row < pixelGlyph.rows.length; row++) {
              const bits = pixelGlyph.rows[row];
              if (!bits) continue;
              const italicShift = run.style.italic ? (row < 2 ? 1 : row >= 5 ? -1 : 0) : 0;
              for (let col = 0; col < 5; col++) {
                if (bits & (1 << (4 - col))) {
                  ctx.fillRect((x + col + ox + italicShift) * SCALE, (y + row + oy) * SCALE, SCALE, SCALE);
                  if (run.style.bold) {
                    ctx.fillRect((x + col + ox + italicShift + 1) * SCALE, (y + row + oy) * SCALE, SCALE, SCALE);
                  }
                }
              }
            }
          };
          if (config.shadow) drawPixels(1, 1, 'rgba(0, 0, 0, 0.75)');
          drawPixels(0, 0, run.style.color);
        } else {
          if (config.shadow) {
            ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
            ctx.fillText(ch, (x + 1) * SCALE, (y + 1) * SCALE);
          }
          ctx.fillStyle = run.style.color;
          ctx.fillText(ch, x * SCALE, y * SCALE);
        }
        ctx.fillStyle = run.style.color;
        if (run.style.underlined) {
          ctx.fillRect(x * SCALE, (y + 8) * SCALE, adv * SCALE, SCALE);
        }
        if (run.style.strikethrough) {
          ctx.fillRect(x * SCALE, (y + 4) * SCALE, adv * SCALE, SCALE);
        }
        x += adv;
      }
    }
  });
  return { canvas, pixelWidth, pixelHeight };
}
