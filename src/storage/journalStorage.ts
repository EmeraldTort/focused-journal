import { EditorSettings, JournalEntry } from '../types/journal';
import { normalizeEditorSettings } from '../utils/editorAppearance';
import { normalizeJournalEntry } from '../utils/entryDisplay';

const DB_NAME = 'meridian_journal_db';
const DB_VERSION = 1;
const STORE_ENTRIES = 'entries';
const STORE_SETTINGS = 'settings';
const SETTINGS_KEY = 'editor_settings';
const LEGACY_RECOVERY_STORAGE_KEY = 'meridian_recovery_snapshot_v1';
const RECOVERY_MAP_STORAGE_KEY = 'meridian_recovery_snapshots_v2';
const ACTIVE_ENTRY_STORAGE_KEY = 'meridian_active_entry_id_v1';

export interface RecoverySnapshot {
  entry: JournalEntry;
  savedAt: number;
}

export interface StorageUsageEstimate {
  supported: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
}

export function formatStorageError(err: unknown, fallback: string): Error {
  if (err && typeof err === 'object') {
    const domErr = err as { name?: string; code?: number; message?: string };
    if (domErr.name === 'QuotaExceededError' || domErr.code === 22) {
      return new Error(
        'Browser storage quota reached. Export a backup or remove old local backups to free space.'
      );
    }
    if (domErr.message) {
      return err instanceof Error ? err : new Error(domErr.message);
    }
  }
  return new Error(fallback);
}

function openDatabase(onVersionChange?: () => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(
        new Error(
          'Local browser storage (IndexedDB) is unavailable in this session. Drafts remain in temporary recovery storage.'
        )
      );
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(formatStorageError(err, 'Failed to access local browser storage.'));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        const entriesStore = db.createObjectStore(STORE_ENTRIES, { keyPath: 'id' });
        entriesStore.createIndex('dateKey', 'dateKey', { unique: false });
        entriesStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        entriesStore.createIndex('kind', 'kind', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
    };

    request.onblocked = () => {
      reject(
        new Error(
          'Local journal storage is temporarily blocked by another tab. Close other Meridian tabs or reload.'
        )
      );
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        onVersionChange?.();
      };
      resolve(db);
    };
    request.onerror = () =>
      reject(formatStorageError(request.error, 'Failed to open local journal storage.'));
  });
}

function wrapRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(formatStorageError(request.error, 'Local journal storage request failed.'));
  });
}

function waitForTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(formatStorageError(tx.error, 'Local journal storage transaction failed.'));
    tx.onabort = () =>
      reject(formatStorageError(tx.error, 'Local journal storage transaction was aborted.'));
  });
}

export type BulkApplyMode = 'replace' | 'merge-keep-newer' | 'merge-skip-existing';

export interface JournalStorageAdapter {
  getAllEntries(): Promise<JournalEntry[]>;
  getEntryById(id: string): Promise<JournalEntry | null>;
  saveEntry(entry: JournalEntry, options?: { forceOverwrite?: boolean }): Promise<JournalEntry>;
  bulkApplyEntries(entries: JournalEntry[], mode: BulkApplyMode): Promise<JournalEntry[]>;
  deleteEntry(id: string): Promise<void>;
  loadSettings(): Promise<EditorSettings>;
  saveSettings(settings: EditorSettings): Promise<void>;
}

class IndexedDBJournalStorage implements JournalStorageAdapter {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDB(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openDatabase(() => {
        this.dbPromise = null;
      }).catch((err) => {
        this.dbPromise = null;
        throw err;
      });
    }
    return this.dbPromise;
  }

  async getAllEntries(): Promise<JournalEntry[]> {
    const db = await this.getDB();
    const tx = db.transaction(STORE_ENTRIES, 'readonly');
    const store = tx.objectStore(STORE_ENTRIES);
    const items = (await wrapRequest(store.getAll())) as Array<Partial<JournalEntry> & { id: string }>;
    return items
      .filter((item) => item && typeof item.id === 'string')
      .map(normalizeJournalEntry)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async getEntryById(id: string): Promise<JournalEntry | null> {
    const db = await this.getDB();
    const tx = db.transaction(STORE_ENTRIES, 'readonly');
    const store = tx.objectStore(STORE_ENTRIES);
    const item = (await wrapRequest(store.get(id))) as
      | (Partial<JournalEntry> & { id: string })
      | undefined;
    return item ? normalizeJournalEntry(item) : null;
  }

  /**
   * Saves an entry inside a single transaction while preventing stale older
   * versions from overwriting newer persisted records unless explicitly forced.
   */
  async saveEntry(
    entry: JournalEntry,
    options: { forceOverwrite?: boolean } = {}
  ): Promise<JournalEntry> {
    const normalized = normalizeJournalEntry(entry);
    const db = await this.getDB();
    const tx = db.transaction(STORE_ENTRIES, 'readwrite');
    const store = tx.objectStore(STORE_ENTRIES);

    const existingRaw = (await wrapRequest(store.get(normalized.id))) as
      | (Partial<JournalEntry> & { id: string })
      | undefined;
    const existing = existingRaw ? normalizeJournalEntry(existingRaw) : null;

    if (!options.forceOverwrite && existing && existing.updatedAt > normalized.updatedAt) {
      await waitForTransaction(tx);
      return existing;
    }

    store.put(normalized);
    await waitForTransaction(tx);
    return normalized;
  }

  /**
   * Atomically merges or replaces journal entries within one IndexedDB transaction.
   * If any write fails (e.g. storage quota exceeded), the transaction aborts and
   * existing journal data remains completely untouched.
   */
  async bulkApplyEntries(
    incomingEntries: JournalEntry[],
    mode: BulkApplyMode
  ): Promise<JournalEntry[]> {
    const db = await this.getDB();
    const tx = db.transaction(STORE_ENTRIES, 'readwrite');
    const store = tx.objectStore(STORE_ENTRIES);

    const currentRaw = (await wrapRequest(store.getAll())) as Array<
      Partial<JournalEntry> & { id: string }
    >;
    const existingMap = new Map<string, JournalEntry>();
    for (const item of currentRaw) {
      if (item && typeof item.id === 'string') {
        const norm = normalizeJournalEntry(item);
        existingMap.set(norm.id, norm);
      }
    }

    if (mode === 'replace') {
      store.clear();
      for (const entry of incomingEntries) {
        store.put(normalizeJournalEntry(entry));
      }
    } else {
      for (const rawEntry of incomingEntries) {
        const incoming = normalizeJournalEntry(rawEntry);
        const existing = existingMap.get(incoming.id);
        if (!existing) {
          store.put(incoming);
        } else if (mode === 'merge-keep-newer' && incoming.updatedAt > existing.updatedAt) {
          store.put(incoming);
        }
      }
    }

    await waitForTransaction(tx);
    return this.getAllEntries();
  }

  async deleteEntry(id: string): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(STORE_ENTRIES, 'readwrite');
    const store = tx.objectStore(STORE_ENTRIES);
    store.delete(id);
    await waitForTransaction(tx);
  }

  async loadSettings(): Promise<EditorSettings> {
    try {
      const db = await this.getDB();
      const tx = db.transaction(STORE_SETTINGS, 'readonly');
      const store = tx.objectStore(STORE_SETTINGS);
      const record = (await wrapRequest(store.get(SETTINGS_KEY))) as
        | { key: string; value: Partial<EditorSettings> }
        | undefined;
      return normalizeEditorSettings(record?.value);
    } catch {
      return normalizeEditorSettings(null);
    }
  }

  async saveSettings(settings: EditorSettings): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(STORE_SETTINGS, 'readwrite');
    const store = tx.objectStore(STORE_SETTINGS);
    store.put({ key: SETTINGS_KEY, value: settings });
    await waitForTransaction(tx);
  }
}

export const journalStorage: JournalStorageAdapter = new IndexedDBJournalStorage();

export async function estimateStorageUsage(): Promise<StorageUsageEstimate> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { supported: false, usageBytes: null, quotaBytes: null };
  }
  try {
    const estimate = await navigator.storage.estimate();
    return {
      supported: true,
      usageBytes: typeof estimate.usage === 'number' ? estimate.usage : null,
      quotaBytes: typeof estimate.quota === 'number' ? estimate.quota : null,
    };
  } catch {
    return { supported: false, usageBytes: null, quotaBytes: null };
  }
}

function readRecoveryMap(): Record<string, RecoverySnapshot> {
  const out: Record<string, RecoverySnapshot> = {};
  try {
    const legacyRaw = window.localStorage.getItem(LEGACY_RECOVERY_STORAGE_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as RecoverySnapshot;
      if (parsed?.entry?.id) {
        out[parsed.entry.id] = {
          entry: normalizeJournalEntry(parsed.entry),
          savedAt: parsed.savedAt ?? Date.now(),
        };
      }
    }
  } catch {
    // Ignore malformed legacy recovery
  }

  try {
    const raw = window.localStorage.getItem(RECOVERY_MAP_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, RecoverySnapshot>;
      if (parsed && typeof parsed === 'object') {
        for (const [id, snap] of Object.entries(parsed)) {
          if (snap?.entry?.id) {
            out[id] = {
              entry: normalizeJournalEntry(snap.entry),
              savedAt: snap.savedAt ?? Date.now(),
            };
          }
        }
      }
    }
  } catch {
    // Ignore malformed recovery map
  }

  return out;
}

function writeRecoveryMap(map: Record<string, RecoverySnapshot>): void {
  try {
    const keys = Object.keys(map);
    if (keys.length === 0) {
      window.localStorage.removeItem(RECOVERY_MAP_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_RECOVERY_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(RECOVERY_MAP_STORAGE_KEY, JSON.stringify(map));
    window.localStorage.removeItem(LEGACY_RECOVERY_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors for synchronous snapshot
  }
}

export function writeRecoverySnapshot(entry: JournalEntry): void {
  const map = readRecoveryMap();
  map[entry.id] = {
    entry: normalizeJournalEntry(entry),
    savedAt: Date.now(),
  };
  writeRecoveryMap(map);
}

export function readAllRecoverySnapshots(): RecoverySnapshot[] {
  return Object.values(readRecoveryMap()).sort((a, b) => b.savedAt - a.savedAt);
}

export function readRecoverySnapshot(): RecoverySnapshot | null {
  const all = readAllRecoverySnapshots();
  return all[0] ?? null;
}

export function clearRecoverySnapshot(entryId?: string): void {
  if (!entryId) {
    writeRecoveryMap({});
    return;
  }
  const map = readRecoveryMap();
  if (map[entryId]) {
    delete map[entryId];
    writeRecoveryMap(map);
  }
}

export function saveLastActiveEntryId(id: string): void {
  try {
    window.localStorage.setItem(ACTIVE_ENTRY_STORAGE_KEY, id);
  } catch {
    // Ignore
  }
}

export function getLastActiveEntryId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_ENTRY_STORAGE_KEY);
  } catch {
    return null;
  }
}

const ONBOARDING_STORAGE_KEY = 'meridian_onboarding_seen_v1';

export function hasSeenOnboarding(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingSeen(): void {
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    // Ignore storage restriction
  }
}
