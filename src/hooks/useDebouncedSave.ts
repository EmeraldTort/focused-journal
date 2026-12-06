import { useCallback, useEffect, useRef, useState } from 'react';
import { JournalEntry, SaveStatus } from '../types/journal';
import {
  clearRecoverySnapshot,
  journalStorage,
  writeRecoverySnapshot,
} from '../storage/journalStorage';

interface UseDebouncedSaveOptions {
  delayMs?: number;
  onPersisted?: (entry: JournalEntry) => void;
}

export function useDebouncedSave({ delayMs = 450, onPersisted }: UseDebouncedSaveOptions = {}) {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const pendingEntryRef = useRef<JournalEntry | null>(null);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const cancelledIdsRef = useRef<Set<string>>(new Set());
  const onPersistedRef = useRef(onPersisted);
  onPersistedRef.current = onPersisted;

  const commitEntry = useCallback(async (entry: JournalEntry): Promise<boolean> => {
    const runSave = async (): Promise<boolean> => {
      if (cancelledIdsRef.current.has(entry.id)) {
        return true;
      }
      try {
        setSaveStatus('saving');
        setSaveError(null);

        const persisted = await journalStorage.saveEntry(entry);

        // Do not clear recovery snapshot or mark saved if a newer keystroke queued while saving
        const newerPending =
          pendingEntryRef.current &&
          pendingEntryRef.current.id === entry.id &&
          pendingEntryRef.current.updatedAt > entry.updatedAt;

        if (!newerPending) {
          clearRecoverySnapshot(entry.id);
          if (
            pendingEntryRef.current?.id === entry.id &&
            pendingEntryRef.current.updatedAt === entry.updatedAt
          ) {
            pendingEntryRef.current = null;
          }
          setSaveStatus('saved');
        }

        if (!cancelledIdsRef.current.has(entry.id)) {
          onPersistedRef.current?.(persisted);
        }
        return true;
      } catch (err) {
        writeRecoverySnapshot(entry);
        const message =
          err instanceof Error ? err.message : 'Unable to write to local journal storage.';
        setSaveStatus('error');
        setSaveError(message);
        return false;
      }
    };

    const resultPromise = writeQueueRef.current.then(runSave, runSave);
    writeQueueRef.current = resultPromise.then(
      () => undefined,
      () => undefined
    );
    return resultPromise;
  }, []);

  const scheduleSave = useCallback(
    (entry: JournalEntry) => {
      cancelledIdsRef.current.delete(entry.id);
      pendingEntryRef.current = entry;
      writeRecoverySnapshot(entry);
      setSaveStatus('saving');
      setSaveError(null);

      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }

      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const latest = pendingEntryRef.current;
        if (latest) {
          void commitEntry(latest);
        }
      }, delayMs);
    },
    [commitEntry, delayMs]
  );

  const flushPendingSave = useCallback(async (): Promise<boolean> => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const latest = pendingEntryRef.current;
    if (!latest) {
      await writeQueueRef.current;
      return true;
    }
    return commitEntry(latest);
  }, [commitEntry]);

  const retryPendingSave = useCallback(
    async (fallbackEntry?: JournalEntry): Promise<boolean> => {
      const target = pendingEntryRef.current ?? fallbackEntry;
      if (!target) return true;
      cancelledIdsRef.current.delete(target.id);
      pendingEntryRef.current = target;
      return commitEntry(target);
    },
    [commitEntry]
  );

  const cancelPendingSave = useCallback((entryId?: string) => {
    if (entryId) {
      cancelledIdsRef.current.add(entryId);
      if (pendingEntryRef.current?.id !== entryId) {
        return;
      }
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingEntryRef.current = null;
  }, []);

  const resetStatus = useCallback((status: SaveStatus = 'idle') => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingEntryRef.current = null;
    setSaveStatus(status);
    setSaveError(null);
  }, []);

  useEffect(() => {
    const handleVisibilityOrPageHide = () => {
      const latest = pendingEntryRef.current;
      if (latest) {
        writeRecoverySnapshot(latest);
        if (document.visibilityState === 'hidden') {
          void flushPendingSave();
        }
      }
    };

    window.addEventListener('pagehide', handleVisibilityOrPageHide);
    document.addEventListener('visibilitychange', handleVisibilityOrPageHide);

    return () => {
      window.removeEventListener('pagehide', handleVisibilityOrPageHide);
      document.removeEventListener('visibilitychange', handleVisibilityOrPageHide);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [flushPendingSave]);

  return {
    saveStatus,
    saveError,
    scheduleSave,
    flushPendingSave,
    retryPendingSave,
    cancelPendingSave,
    resetStatus,
  };
}
