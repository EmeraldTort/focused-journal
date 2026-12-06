import { EditorSettings, JournalEntry } from '../types/journal';
import { normalizeEditorSettings } from './editorAppearance';
import { normalizeJournalEntry } from './entryDisplay';
import { verifyPayloadChecksum } from './integrity';

export interface ImportValidationSuccess {
  ok: true;
  validEntries: JournalEntry[];
  totalWords: number;
  dailyCount: number;
  independentCount: number;
  internalDuplicatesCount: number;
  newEntriesCount: number;
  duplicateIdsCount: number;
  identicalCount: number;
  incomingNewerCount: number;
  existingNewerCount: number;
  importedSettings: EditorSettings | null;
  checksumVerified: 'verified' | 'none';
  exportedAtIso?: string;
}

export interface ImportValidationFailure {
  ok: false;
  error: string;
}

export type ImportValidationResult = ImportValidationSuccess | ImportValidationFailure;

function isValidEntryRecord(raw: unknown): raw is Partial<JournalEntry> & { id: string } {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.id !== 'string' || obj.id.trim().length === 0) return false;
  if (obj.kind !== 'daily' && obj.kind !== 'independent') return false;
  if (typeof obj.content !== 'string') return false;
  if (typeof obj.createdAt !== 'number' || !Number.isFinite(obj.createdAt)) return false;
  if (typeof obj.updatedAt !== 'number' || !Number.isFinite(obj.updatedAt)) return false;

  if (obj.kind === 'daily') {
    if (
      obj.dateKey !== undefined &&
      obj.dateKey !== null &&
      (typeof obj.dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(obj.dateKey))
    ) {
      return false;
    }
  } else if (obj.dateKey !== undefined && obj.dateKey !== null) {
    return false;
  }

  if (obj.title !== undefined && typeof obj.title !== 'string') return false;
  return true;
}

function sanitizeImportedSettings(raw: unknown): EditorSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  return normalizeEditorSettings(raw);
}

export async function parseAndValidateImportJson(
  rawText: string,
  existingEntries: JournalEntry[]
): Promise<ImportValidationResult> {
  if (!rawText || !rawText.trim()) {
    return { ok: false, error: 'The selected file is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      error: 'Invalid JSON syntax. Your existing journal entries were not modified.',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      error: 'Unsupported backup structure. Expected a Meridian JSON backup object.',
    };
  }

  const root = parsed as Record<string, unknown>;
  if (!Array.isArray(root.entries)) {
    return {
      ok: false,
      error: 'Missing "entries" array in backup file. Existing data remains untouched.',
    };
  }

  if (root.app !== undefined && root.app !== 'Meridian') {
    return {
      ok: false,
      error: `Unsupported backup source "${String(root.app)}".`,
    };
  }

  for (let i = 0; i < root.entries.length; i++) {
    if (!isValidEntryRecord(root.entries[i])) {
      return {
        ok: false,
        error: `Entry #${i + 1} is missing required fields or has invalid types. Import cancelled safely.`,
      };
    }
  }

  const rawEntries = root.entries as Array<Partial<JournalEntry> & { id: string }>;
  const normalizedRaw = rawEntries.map(normalizeJournalEntry);

  // Verify cryptographic checksum if present on the backup file
  let checksumVerified: 'verified' | 'none' = 'none';
  if (typeof root.checksum === 'string' && root.checksum.trim().length > 0) {
    const rawSettings =
      root.settings && typeof root.settings === 'object'
        ? (root.settings as Partial<EditorSettings>)
        : null;
    const valid = await verifyPayloadChecksum(root.checksum, normalizedRaw, rawSettings);
    if (!valid) {
      return {
        ok: false,
        error:
          'Backup checksum verification failed. The file may have been modified or corrupted.',
      };
    }
    checksumVerified = 'verified';
  }

  // Deduplicate internal duplicate IDs safely (keeping newest updatedAt)
  const dedupedMap = new Map<string, JournalEntry>();
  let internalDuplicatesCount = 0;
  for (const entry of normalizedRaw) {
    const prev = dedupedMap.get(entry.id);
    if (!prev) {
      dedupedMap.set(entry.id, entry);
    } else {
      internalDuplicatesCount += 1;
      if (entry.updatedAt >= prev.updatedAt) {
        dedupedMap.set(entry.id, entry);
      }
    }
  }

  const validEntries = Array.from(dedupedMap.values());
  const existingMap = new Map<string, JournalEntry>();
  for (const e of existingEntries) {
    existingMap.set(e.id, e);
  }

  let dailyCount = 0;
  let independentCount = 0;
  let totalWords = 0;
  let newEntriesCount = 0;
  let duplicateIdsCount = 0;
  let identicalCount = 0;
  let incomingNewerCount = 0;
  let existingNewerCount = 0;

  for (const entry of validEntries) {
    if (entry.kind === 'daily') dailyCount += 1;
    else independentCount += 1;
    totalWords += entry.wordCount;

    const existing = existingMap.get(entry.id);
    if (!existing) {
      newEntriesCount += 1;
    } else {
      duplicateIdsCount += 1;
      if (entry.updatedAt > existing.updatedAt) {
        incomingNewerCount += 1;
      } else if (entry.updatedAt < existing.updatedAt) {
        existingNewerCount += 1;
      } else {
        identicalCount += 1;
      }
    }
  }

  return {
    ok: true,
    validEntries,
    totalWords,
    dailyCount,
    independentCount,
    internalDuplicatesCount,
    newEntriesCount,
    duplicateIdsCount,
    identicalCount,
    incomingNewerCount,
    existingNewerCount,
    importedSettings: sanitizeImportedSettings(root.settings),
    checksumVerified,
    exportedAtIso: typeof root.exportedAtIso === 'string' ? root.exportedAtIso : undefined,
  };
}
