import { EditorSettings, JournalEntry } from '../types/journal';

function canonicalizeEntries(entries: JournalEntry[]): Array<Record<string, unknown>> {
  return [...entries]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((e) => ({
      id: e.id,
      kind: e.kind,
      title: e.title ?? null,
      dateKey: e.dateKey ?? null,
      content: e.content,
      wordCount: e.wordCount,
      characterCount: e.characterCount,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      tags: e.tags ?? null,
      syncVersion: e.syncVersion,
    }));
}

function canonicalizeSettings(settings?: Partial<EditorSettings> | null): Record<string, unknown> | null {
  if (!settings) return null;
  const out: Record<string, unknown> = {
    theme: settings.theme ?? null,
    cursorColor: settings.cursorColor ?? null,
    baseFontSize: settings.baseFontSize ?? null,
    caretBlink: settings.caretBlink ?? null,
    dimChromeWhileTyping: settings.dimChromeWhileTyping ?? null,
    smoothMotion: settings.smoothMotion ?? null,
    goal: settings.goal
      ? {
          enabled: Boolean(settings.goal.enabled),
          type: settings.goal.type,
          target: settings.goal.target,
        }
      : null,
    backupConfig: settings.backupConfig
      ? {
          autoBackupEnabled: Boolean(settings.backupConfig.autoBackupEnabled),
          intervalMinutes: settings.backupConfig.intervalMinutes,
          maxSnapshots: settings.backupConfig.maxSnapshots,
        }
      : null,
  };
  if (settings.cursorWidth !== undefined) {
    out.cursorWidth = settings.cursorWidth;
  }
  if (settings.typography !== undefined) {
    out.typography = settings.typography;
  }
  if (settings.layout !== undefined) {
    out.layout = settings.layout;
  }
  if (settings.focus !== undefined) {
    out.focus = settings.focus;
  }
  return out;
}

/**
 * Deterministic 64-bit FNV-1a fallback when WebCrypto SubtleCrypto is unavailable.
 */
function fallbackHashHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `fnv:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

export async function computePayloadChecksum(
  entries: JournalEntry[],
  settings?: Partial<EditorSettings> | null
): Promise<string> {
  const payload = JSON.stringify({
    entries: canonicalizeEntries(entries),
    settings: canonicalizeSettings(settings),
  });

  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    try {
      const encoded = new TextEncoder().encode(payload);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
      const bytes = Array.from(new Uint8Array(digest));
      const hex = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
      return `sha256:${hex}`;
    } catch {
      return fallbackHashHex(payload);
    }
  }

  return fallbackHashHex(payload);
}

export async function verifyPayloadChecksum(
  expectedChecksum: string,
  entries: JournalEntry[],
  settings?: Partial<EditorSettings> | null
): Promise<boolean> {
  if (!expectedChecksum || typeof expectedChecksum !== 'string') {
    return false;
  }

  if (expectedChecksum.startsWith('fnv:')) {
    const payload = JSON.stringify({
      entries: canonicalizeEntries(entries),
      settings: canonicalizeSettings(settings),
    });
    return fallbackHashHex(payload) === expectedChecksum;
  }

  const computed = await computePayloadChecksum(entries, settings);
  return computed === expectedChecksum;
}
