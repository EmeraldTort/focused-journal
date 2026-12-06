import {
  BackupReason,
  EditorSettings,
  JournalEntry,
  LocalBackupSnapshot,
} from '../types/journal';
import { normalizeJournalEntry } from '../utils/entryDisplay';
import { computePayloadChecksum, verifyPayloadChecksum } from '../utils/integrity';
import { formatStorageError } from './journalStorage';

const BACKUP_DB_NAME = 'meridian_backups_db';
const BACKUP_DB_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';

function openBackupDatabase(onVersionChange?: () => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(BACKUP_DB_NAME, BACKUP_DB_VERSION);
    } catch (err) {
      reject(formatStorageError(err, 'Failed to access local backup store.'));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        const store = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };

    request.onblocked = () => {
      reject(new Error('Local backup store is blocked by another tab.'));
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
      reject(formatStorageError(request.error, 'Failed to open local backup store.'));
  });
}

function wrapBackupRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(formatStorageError(request.error, 'Local backup storage request failed.'));
  });
}

function waitForBackupTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(formatStorageError(tx.error, 'Local backup transaction failed.'));
    tx.onabort = () =>
      reject(formatStorageError(tx.error, 'Local backup transaction was aborted.'));
  });
}

class SeparateLocalBackupStorage {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private getDB(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = openBackupDatabase(() => {
        this.dbPromise = null;
      }).catch((err) => {
        this.dbPromise = null;
        throw err;
      });
    }
    return this.dbPromise;
  }

  async listSnapshots(): Promise<LocalBackupSnapshot[]> {
    const db = await this.getDB();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
    const store = tx.objectStore(STORE_SNAPSHOTS);
    const all = (await wrapBackupRequest(store.getAll())) as LocalBackupSnapshot[];
    return all
      .filter((item) => item && typeof item.id === 'string' && Array.isArray(item.entries))
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async createSnapshot(
    rawEntries: JournalEntry[],
    settings: EditorSettings,
    reason: BackupReason,
    maxSnapshots: number = 10
  ): Promise<{ created: boolean; snapshot: LocalBackupSnapshot }> {
    const entries = rawEntries.map(normalizeJournalEntry);
    const checksum = await computePayloadChecksum(entries, settings);
    const existing = await this.listSnapshots();

    // Avoid creating duplicate identical automatic backups when nothing changed
    if (reason === 'auto' && existing[0] && existing[0].checksum === checksum) {
      return { created: false, snapshot: existing[0] };
    }

    const now = Date.now();
    const totalWords = entries.reduce((sum, e) => sum + e.wordCount, 0);
    const snapshot: LocalBackupSnapshot = {
      id: `bkp-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: now,
      reason,
      entryCount: entries.length,
      totalWords,
      checksum,
      payloadVersion: 1,
      entries,
      settings,
    };

    const db = await this.getDB();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    const store = tx.objectStore(STORE_SNAPSHOTS);
    store.put(snapshot);

    const limit = Math.max(2, Math.min(50, Math.round(maxSnapshots)));
    if (existing.length + 1 > limit) {
      const toRemove = existing.slice(limit - 1);
      for (const old of toRemove) {
        store.delete(old.id);
      }
    }

    await waitForBackupTransaction(tx);
    return { created: true, snapshot };
  }

  async deleteSnapshot(id: string): Promise<void> {
    const db = await this.getDB();
    const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
    const store = tx.objectStore(STORE_SNAPSHOTS);
    store.delete(id);
    await waitForBackupTransaction(tx);
  }

  async verifySnapshotIntegrity(
    snapshot: LocalBackupSnapshot
  ): Promise<{ valid: boolean; reason?: string }> {
    if (!snapshot || !Array.isArray(snapshot.entries) || typeof snapshot.checksum !== 'string') {
      return { valid: false, reason: 'Snapshot structure is incomplete or malformed.' };
    }

    for (const item of snapshot.entries) {
      if (
        !item ||
        typeof item.id !== 'string' ||
        typeof item.content !== 'string' ||
        (item.kind !== 'daily' && item.kind !== 'independent')
      ) {
        return { valid: false, reason: 'Snapshot contains invalid entry records.' };
      }
    }

    const ok = await verifyPayloadChecksum(snapshot.checksum, snapshot.entries, snapshot.settings);
    if (!ok) {
      return {
        valid: false,
        reason: 'Snapshot checksum verification failed. The backup may be corrupted.',
      };
    }

    return { valid: true };
  }
}

export const backupStorage = new SeparateLocalBackupStorage();
