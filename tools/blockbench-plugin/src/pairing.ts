/**
 * Pairing input parsing and server preset storage for the Blockbench plugin.
 * Pure TypeScript (no Blockbench globals) so it can be unit-tested directly.
 */

export interface ServerPreset {
  name: string;
  url: string;
  session?: string;
}

export interface ParsedPairing {
  url: string;
  code: string;
}

export const DEFAULT_SERVER_URL = 'ws://127.0.0.1:8765';

const CODE_PATTERN = /^[A-Za-z0-9]{4,32}$/;

/**
 * Parses a pairing URI (`paradisu://pair?url=...&code=...`), a URL with `#CODE`,
 * or a plain pairing code (using `fallbackUrl`).
 */
export function parsePairingInput(raw: string, fallbackUrl: string = DEFAULT_SERVER_URL): ParsedPairing {
  const input = raw.trim();
  if (!input) {
    return { url: fallbackUrl.trim() || DEFAULT_SERVER_URL, code: '' };
  }
  if (input.startsWith('paradisu://')) {
    let parsed: URL;
    try {
      parsed = new URL(input);
    } catch {
      throw new Error('Invalid paradisu:// pairing link');
    }
    const url = parsed.searchParams.get('url')?.trim() || fallbackUrl.trim() || DEFAULT_SERVER_URL;
    const code = parsed.searchParams.get('code')?.trim().toUpperCase() || '';
    if (!code) throw new Error('Pairing link is missing a code');
    return { url, code };
  }
  if (input.startsWith('ws://') || input.startsWith('wss://')) {
    const hash = input.indexOf('#');
    if (hash >= 0) {
      const url = input.slice(0, hash).trim();
      const code = input.slice(hash + 1).trim().toUpperCase();
      return { url, code };
    }
    return { url: input, code: '' };
  }
  if (CODE_PATTERN.test(input)) {
    return { url: fallbackUrl.trim() || DEFAULT_SERVER_URL, code: input.toUpperCase() };
  }
  throw new Error('Enter a pairing link (paradisu://pair?...) or 8-character code');
}

/** Ensures a preset list always has at least one entry and deduplicates by URL. */
export function upsertPreset(presets: ServerPreset[], next: ServerPreset): ServerPreset[] {
  const normalizedUrl = next.url.trim();
  const existing = presets.findIndex(p => p.url === normalizedUrl);
  if (existing >= 0) {
    const copy = [...presets];
    copy[existing] = { ...copy[existing], ...next, url: normalizedUrl };
    return copy;
  }
  return [...presets, { ...next, url: normalizedUrl }];
}
