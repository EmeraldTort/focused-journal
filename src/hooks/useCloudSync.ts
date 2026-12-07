import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CloudSyncStatus,
  CloudSyncUser,
  RemoteJournalDoc,
  SyncBackendKind,
  checkSyncEndpointStatus,
  clearLocalEntryDeletion,
  createEncryptedSyncAccount,
  encryptAndPushVault,
  formatCloudSyncError,
  getActiveSyncSession,
  getCustomSyncEndpoint,
  getEntrySignature,
  getLastCloudSyncAt,
  getLocalSettingsUpdatedAt,
  getSettingsSignature,
  isOfflineSyncError,
  pullAndDecryptVault,
  readLocalTombstones,
  recordLastCloudSyncAt,
  recordLocalEntryDeletion,
  recordLocalSettingsUpdatedAt,
  remoteDocToJournalEntry,
  restoreEncryptedSyncSession,
  saveCustomSyncEndpoint,
  signInEncryptedSyncAccount,
  signOutEncryptedSyncAccount,
  subscribeAuthChanges,
} from '../storage/cloudSync';
import { journalStorage } from '../storage/journalStorage';
import { EditorSettings, JournalEntry } from '../types/journal';
import { createFreshEntry } from '../utils/entryDisplay';

interface UseCloudSyncOptions {
  entriesRef: { current: JournalEntry[] };
  activeEntryRef: { current: JournalEntry };
  settingsRef: { current: EditorSettings };
  lastTypeAtRef: { current: number };
  isLocalHydrated?: boolean;
  onEntriesSynchronized: (
    nextEntries: JournalEntry[],
    updatedActiveEntry: JournalEntry | null
  ) => void;
  onSettingsSynchronized: (nextSettings: EditorSettings) => void;
}

function isCountableEntryRecord(entry: JournalEntry): boolean {
  return entry.content.length > 0 || Boolean(entry.title?.trim());
}

export function useCloudSync({
  entriesRef,
  activeEntryRef,
  settingsRef,
  lastTypeAtRef,
  isLocalHydrated = true,
  onEntriesSynchronized,
  onSettingsSynchronized,
}: UseCloudSyncOptions) {
  const [cloudUser, setCloudUser] = useState<CloudSyncUser | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('signed-out');
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [lastCloudSyncedAt, setLastCloudSyncedAt] = useState<number | null>(() =>
    getLastCloudSyncAt()
  );
  const [syncBackendKind, setSyncBackendKind] = useState<SyncBackendKind>('checking');
  const [customSyncEndpoint, setCustomSyncEndpoint] = useState<string>(() =>
    getCustomSyncEndpoint()
  );

  const cloudUserRef = useRef<CloudSyncUser | null>(null);
  cloudUserRef.current = cloudUser;
  const isLocalHydratedRef = useRef<boolean>(isLocalHydrated);
  isLocalHydratedRef.current = isLocalHydrated;

  const knownRemoteIdsRef = useRef<Set<string>>(new Set());
  const lastSyncedEntrySigRef = useRef<Map<string, string>>(new Map());
  const lastSyncedSettingsSigRef = useRef<string>('');
  const entryTimersRef = useRef<Map<string, number>>(new Map());
  const settingsTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef<Promise<void> | null>(null);

  const callbacksRef = useRef({ onEntriesSynchronized, onSettingsSynchronized });
  callbacksRef.current = { onEntriesSynchronized, onSettingsSynchronized };

  const refreshSyncBackendStatus = useCallback(async () => {
    setSyncBackendKind('checking');
    const res = await checkSyncEndpointStatus();
    setSyncBackendKind(res.backend);
    return res;
  }, []);

  useEffect(() => {
    void refreshSyncBackendStatus();
  }, [refreshSyncBackendStatus]);

  const clearCloudTimers = useCallback(() => {
    for (const timer of entryTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    entryTimersRef.current.clear();
    if (settingsTimerRef.current !== null) {
      window.clearTimeout(settingsTimerRef.current);
      settingsTimerRef.current = null;
    }
  }, []);

  const markSyncedSuccess = useCallback(() => {
    const now = Date.now();
    recordLastCloudSyncAt(now);
    setLastCloudSyncedAt(now);
    setCloudSyncStatus('synced');
    setCloudSyncError(null);
  }, []);

  const handleSyncFailure = useCallback((err: unknown) => {
    if (isOfflineSyncError(err)) {
      setCloudSyncStatus('offline');
      setCloudSyncError(formatCloudSyncError(err));
    } else {
      setCloudSyncStatus('error');
      setCloudSyncError(formatCloudSyncError(err));
    }
  }, []);

  const applyRemoteSnapshotLocally = useCallback(
    async (
      remoteDocs: RemoteJournalDoc[],
      options: { updateSignatures: boolean }
    ) => {
      for (const doc of remoteDocs) {
        knownRemoteIdsRef.current.add(doc.id);
      }

      const currentLocalMap = new Map(entriesRef.current.map((e) => [e.id, e]));
      let changed = false;
      let nextActive: JournalEntry | null = null;

      for (const remote of remoteDocs) {
        const local = currentLocalMap.get(remote.id);
        if (remote.deleted) {
          if (local && local.updatedAt <= remote.clientUpdatedAt) {
            await journalStorage.deleteEntry(remote.id);
            currentLocalMap.delete(remote.id);
            clearLocalEntryDeletion(remote.id);
            if (options.updateSignatures) {
              lastSyncedEntrySigRef.current.set(
                remote.id,
                getEntrySignature(remoteDocToJournalEntry(remote), true)
              );
            }
            changed = true;
            if (activeEntryRef.current.id === remote.id) {
              const remaining = Array.from(currentLocalMap.values()).sort(
                (a, b) => b.updatedAt - a.updatedAt
              );
              nextActive = remaining[0] ?? createFreshEntry('daily');
            }
          }
          continue;
        }

        const incoming = remoteDocToJournalEntry(remote);
        const incomingSig = getEntrySignature(incoming, false);
        if (!local || incoming.updatedAt > local.updatedAt) {
          if (options.updateSignatures) {
            lastSyncedEntrySigRef.current.set(incoming.id, incomingSig);
          }
          await journalStorage.saveEntry(incoming);
          currentLocalMap.set(incoming.id, incoming);
          changed = true;

          if (
            activeEntryRef.current.id === incoming.id &&
            incoming.updatedAt > activeEntryRef.current.updatedAt &&
            Date.now() - lastTypeAtRef.current > 1500
          ) {
            nextActive = incoming;
          }
        } else if (options.updateSignatures && incoming.updatedAt === local.updatedAt) {
          lastSyncedEntrySigRef.current.set(incoming.id, incomingSig);
        }
      }

      if (changed) {
        const sorted = Array.from(currentLocalMap.values()).sort(
          (a, b) => b.updatedAt - a.updatedAt
        );
        callbacksRef.current.onEntriesSynchronized(sorted, nextActive);
      }
    },
    [activeEntryRef, entriesRef, lastTypeAtRef]
  );

  const runFullCloudSync = useCallback(async () => {
    const session = getActiveSyncSession();
    if (!session) return;
    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const task = (async () => {
      setCloudSyncStatus('syncing');
      setCloudSyncError(null);

      try {
        const pulled = await pullAndDecryptVault(session);
        if (getActiveSyncSession()?.user.uid !== session.user.uid) return;

        knownRemoteIdsRef.current = new Set(pulled.entries.map((d) => d.id));
        const remoteMap = new Map<string, RemoteJournalDoc>();
        for (const doc of pulled.entries) {
          remoteMap.set(doc.id, doc);
        }

        const localPersisted = await journalStorage.getAllEntries();
        const localMap = new Map<string, JournalEntry>();
        for (const entry of localPersisted) {
          localMap.set(entry.id, entry);
        }
        const currentActive = activeEntryRef.current;
        if (isCountableEntryRecord(currentActive)) {
          const existing = localMap.get(currentActive.id);
          if (!existing || currentActive.updatedAt >= existing.updatedAt) {
            localMap.set(currentActive.id, currentActive);
          }
        }

        const tombstones = readLocalTombstones();
        const allIds = new Set<string>([
          ...localMap.keys(),
          ...remoteMap.keys(),
          ...Object.keys(tombstones),
        ]);

        const toSaveLocal: JournalEntry[] = [];
        const toDeleteLocal: string[] = [];
        const toUpload: Array<{ entry: JournalEntry; deleted: boolean }> = [];

        for (const id of allIds) {
          const local = localMap.get(id);
          const remote = remoteMap.get(id);
          const localTombstoneAt = tombstones[id] ?? 0;

          if (remote?.deleted) {
            if (local && local.updatedAt > remote.clientUpdatedAt) {
              clearLocalEntryDeletion(id);
              toUpload.push({ entry: local, deleted: false });
            } else {
              if (local) toDeleteLocal.push(id);
              clearLocalEntryDeletion(id);
              lastSyncedEntrySigRef.current.set(
                id,
                getEntrySignature(remoteDocToJournalEntry(remote), true)
              );
            }
            continue;
          }

          if (localTombstoneAt > 0) {
            if (remote && remote.clientUpdatedAt > localTombstoneAt) {
              const restored = remoteDocToJournalEntry(remote);
              clearLocalEntryDeletion(id);
              toSaveLocal.push(restored);
              lastSyncedEntrySigRef.current.set(id, getEntrySignature(restored, false));
            } else if (remote) {
              const tombstoneEntry: JournalEntry = {
                ...remoteDocToJournalEntry(remote),
                content: '',
                wordCount: 0,
                characterCount: 0,
                updatedAt: localTombstoneAt,
              };
              delete tombstoneEntry.title;
              toUpload.push({ entry: tombstoneEntry, deleted: true });
            } else {
              clearLocalEntryDeletion(id);
            }
            continue;
          }

          if (remote && local) {
            if (remote.clientUpdatedAt > local.updatedAt) {
              const incoming = remoteDocToJournalEntry(remote);
              toSaveLocal.push(incoming);
              lastSyncedEntrySigRef.current.set(id, getEntrySignature(incoming, false));
            } else if (local.updatedAt > remote.clientUpdatedAt) {
              toUpload.push({ entry: local, deleted: false });
            } else {
              lastSyncedEntrySigRef.current.set(id, getEntrySignature(local, false));
            }
          } else if (remote) {
            const incoming = remoteDocToJournalEntry(remote);
            toSaveLocal.push(incoming);
            lastSyncedEntrySigRef.current.set(id, getEntrySignature(incoming, false));
          } else if (local && isCountableEntryRecord(local)) {
            toUpload.push({ entry: local, deleted: false });
          }
        }

        for (const id of toDeleteLocal) {
          await journalStorage.deleteEntry(id);
        }
        for (const item of toSaveLocal) {
          await journalStorage.saveEntry(item);
        }

        if (toDeleteLocal.length > 0 || toSaveLocal.length > 0) {
          const refreshed = await journalStorage.getAllEntries();
          let nextActive: JournalEntry | null = null;
          const activeId = activeEntryRef.current.id;
          if (toDeleteLocal.includes(activeId)) {
            nextActive = refreshed[0] ?? createFreshEntry('daily');
          } else {
            const savedMatch = toSaveLocal.find((e) => e.id === activeId);
            if (
              savedMatch &&
              savedMatch.updatedAt > activeEntryRef.current.updatedAt &&
              Date.now() - lastTypeAtRef.current > 1500
            ) {
              nextActive = savedMatch;
            }
          }
          callbacksRef.current.onEntriesSynchronized(refreshed, nextActive);
        }

        const remotePrefs = pulled.preferences;
        const localSettingsUpdatedAt = getLocalSettingsUpdatedAt();
        const currentLocalSettings = settingsRef.current;

        let settingsUpload: { settings: EditorSettings; clientUpdatedAt: number } | undefined;
        let nextSyncedSettingsSig = lastSyncedSettingsSigRef.current;

        if (!remotePrefs) {
          const writeAt = localSettingsUpdatedAt || Date.now();
          settingsUpload = { settings: currentLocalSettings, clientUpdatedAt: writeAt };
          recordLocalSettingsUpdatedAt(writeAt);
          nextSyncedSettingsSig = getSettingsSignature(currentLocalSettings);
        } else if (remotePrefs.clientUpdatedAt > localSettingsUpdatedAt) {
          lastSyncedSettingsSigRef.current = getSettingsSignature(remotePrefs.settings);
          nextSyncedSettingsSig = lastSyncedSettingsSigRef.current;
          recordLocalSettingsUpdatedAt(remotePrefs.clientUpdatedAt);
          await journalStorage.saveSettings(remotePrefs.settings).catch(() => undefined);
          callbacksRef.current.onSettingsSynchronized(remotePrefs.settings);
        } else if (
          localSettingsUpdatedAt > remotePrefs.clientUpdatedAt &&
          getSettingsSignature(currentLocalSettings) !== getSettingsSignature(remotePrefs.settings)
        ) {
          settingsUpload = {
            settings: currentLocalSettings,
            clientUpdatedAt: localSettingsUpdatedAt,
          };
          nextSyncedSettingsSig = getSettingsSignature(currentLocalSettings);
        } else {
          nextSyncedSettingsSig = getSettingsSignature(remotePrefs.settings);
          lastSyncedSettingsSigRef.current = nextSyncedSettingsSig;
        }

        if (toUpload.length > 0 || settingsUpload) {
          if (getActiveSyncSession()?.user.uid !== session.user.uid) return;
          // Batch push in chunks of up to 250 entries
          const batchSize = 250;
          const totalBatches = Math.max(1, Math.ceil(toUpload.length / batchSize));
          for (let i = 0; i < totalBatches; i++) {
            const chunk = toUpload.slice(i * batchSize, (i + 1) * batchSize);
            await encryptAndPushVault(session, {
              entries: chunk,
              settingsUpdate: i === 0 ? settingsUpload : undefined,
            });
            for (const item of chunk) {
              knownRemoteIdsRef.current.add(item.entry.id);
              lastSyncedEntrySigRef.current.set(
                item.entry.id,
                getEntrySignature(item.entry, item.deleted)
              );
              if (item.deleted) {
                clearLocalEntryDeletion(item.entry.id);
              }
            }
          }
          if (settingsUpload) {
            lastSyncedSettingsSigRef.current = nextSyncedSettingsSig;
          }
        }

        markSyncedSuccess();
      } catch (err) {
        handleSyncFailure(err);
        throw err;
      } finally {
        syncInFlightRef.current = null;
      }
    })();

    syncInFlightRef.current = task;
    return task;
  }, [
    activeEntryRef,
    handleSyncFailure,
    lastTypeAtRef,
    markSyncedSuccess,
    settingsRef,
  ]);

  // Subscribe to session unlocks/sign-outs, restore saved device session, and run periodic pull while unlocked
  useEffect(() => {
    const unsubAuth = subscribeAuthChanges((user) => {
      clearCloudTimers();

      if (!user) {
        knownRemoteIdsRef.current.clear();
        lastSyncedEntrySigRef.current.clear();
        lastSyncedSettingsSigRef.current = '';
        setCloudUser(null);
        setCloudSyncStatus('signed-out');
        setCloudSyncError(null);
        return;
      }

      setCloudUser(user);
    });

    void restoreEncryptedSyncSession();

    const triggerBackgroundRefresh = () => {
      if (!isLocalHydratedRef.current) return;
      const session = getActiveSyncSession();
      if (!session || syncInFlightRef.current) return;
      if (Date.now() - lastTypeAtRef.current < 2500) return;
      if (entryTimersRef.current.size > 0 || settingsTimerRef.current !== null) return;

      void pullAndDecryptVault(session)
        .then(async (pulled) => {
          if (getActiveSyncSession()?.user.uid !== session.user.uid) return;
          await applyRemoteSnapshotLocally(pulled.entries, { updateSignatures: true });
          if (pulled.preferences) {
            const localAt = getLocalSettingsUpdatedAt();
            if (pulled.preferences.clientUpdatedAt > localAt) {
              const sig = getSettingsSignature(pulled.preferences.settings);
              if (sig !== lastSyncedSettingsSigRef.current) {
                lastSyncedSettingsSigRef.current = sig;
                recordLocalSettingsUpdatedAt(pulled.preferences.clientUpdatedAt);
                await journalStorage.saveSettings(pulled.preferences.settings).catch(() => undefined);
                callbacksRef.current.onSettingsSynchronized(pulled.preferences.settings);
              }
            }
          }
          markSyncedSuccess();
        })
        .catch(() => {
          // Non-disruptive background check
        });
    };

    const handleOnline = () => {
      if (getActiveSyncSession() && isLocalHydratedRef.current) {
        void runFullCloudSync().catch(() => undefined);
      }
      void refreshSyncBackendStatus();
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        triggerBackgroundRefresh();
      }
    };

    const pollTimer = window.setInterval(triggerBackgroundRefresh, 45_000);
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', triggerBackgroundRefresh);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.clearInterval(pollTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', triggerBackgroundRefresh);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      clearCloudTimers();
      unsubAuth();
    };
  }, [
    applyRemoteSnapshotLocally,
    clearCloudTimers,
    lastTypeAtRef,
    markSyncedSuccess,
    refreshSyncBackendStatus,
    runFullCloudSync,
  ]);

  useEffect(() => {
    if (!isLocalHydrated || !cloudUser?.uid) return;
    void runFullCloudSync().catch(() => {
      // Error captured in runFullCloudSync
    });
  }, [cloudUser?.uid, isLocalHydrated, runFullCloudSync]);

  const scheduleEntryCloudPush = useCallback(
    (entry: JournalEntry) => {
      const session = getActiveSyncSession();
      if (!session) return;
      if (!isCountableEntryRecord(entry) && !knownRemoteIdsRef.current.has(entry.id)) {
        return;
      }

      const sig = getEntrySignature(entry, false);
      if (lastSyncedEntrySigRef.current.get(entry.id) === sig) {
        return;
      }

      const existingTimer = entryTimersRef.current.get(entry.id);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }

      const timerId = window.setTimeout(() => {
        entryTimersRef.current.delete(entry.id);
        const currentSession = getActiveSyncSession();
        if (!currentSession || currentSession.user.uid !== session.user.uid) return;

        setCloudSyncStatus('syncing');
        void encryptAndPushVault(currentSession, {
          entries: [{ entry, deleted: false }],
        })
          .then(() => {
            knownRemoteIdsRef.current.add(entry.id);
            lastSyncedEntrySigRef.current.set(entry.id, sig);
            clearLocalEntryDeletion(entry.id);
            markSyncedSuccess();
          })
          .catch(handleSyncFailure);
      }, 1200);

      entryTimersRef.current.set(entry.id, timerId);
    },
    [handleSyncFailure, markSyncedSuccess]
  );

  const pushEntryDeletionToCloud = useCallback(
    (id: string, deletedAt: number, entryBeforeDelete?: JournalEntry | null) => {
      recordLocalEntryDeletion(id, deletedAt);

      const existingTimer = entryTimersRef.current.get(id);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        entryTimersRef.current.delete(id);
      }

      const session = getActiveSyncSession();
      if (!session) return;

      const base = entryBeforeDelete ?? createFreshEntry('daily');
      const tombstone: JournalEntry = {
        ...base,
        id,
        content: '',
        wordCount: 0,
        characterCount: 0,
        updatedAt: deletedAt,
      };
      delete tombstone.title;

      setCloudSyncStatus('syncing');
      void encryptAndPushVault(session, {
        entries: [{ entry: tombstone, deleted: true }],
      })
        .then(() => {
          knownRemoteIdsRef.current.add(id);
          lastSyncedEntrySigRef.current.set(id, getEntrySignature(tombstone, true));
          clearLocalEntryDeletion(id);
          markSyncedSuccess();
        })
        .catch(handleSyncFailure);
    },
    [handleSyncFailure, markSyncedSuccess]
  );

  const scheduleSettingsCloudPush = useCallback(
    (nextSettings: EditorSettings, updatedAt: number) => {
      recordLocalSettingsUpdatedAt(updatedAt);

      const session = getActiveSyncSession();
      if (!session) return;

      const sig = getSettingsSignature(nextSettings);
      if (sig === lastSyncedSettingsSigRef.current) return;

      if (settingsTimerRef.current !== null) {
        window.clearTimeout(settingsTimerRef.current);
      }

      settingsTimerRef.current = window.setTimeout(() => {
        settingsTimerRef.current = null;
        const currentSession = getActiveSyncSession();
        if (!currentSession || currentSession.user.uid !== session.user.uid) return;

        setCloudSyncStatus('syncing');
        void encryptAndPushVault(currentSession, {
          settingsUpdate: { settings: nextSettings, clientUpdatedAt: updatedAt },
        })
          .then(() => {
            lastSyncedSettingsSigRef.current = sig;
            markSyncedSuccess();
          })
          .catch(handleSyncFailure);
      }, 1000);
    },
    [handleSyncFailure, markSyncedSuccess]
  );

  const createSyncAccount = useCallback(
    async (handle: string, passphrase: string, options?: { rememberOnDevice?: boolean }) => {
      setCloudSyncError(null);
      try {
        await createEncryptedSyncAccount(handle, passphrase, options);
      } catch (err) {
        const message = formatCloudSyncError(err);
        setCloudSyncError(message);
        throw new Error(message);
      }
    },
    []
  );

  const signInSyncAccount = useCallback(
    async (handle: string, passphrase: string, options?: { rememberOnDevice?: boolean }) => {
      setCloudSyncError(null);
      try {
        await signInEncryptedSyncAccount(handle, passphrase, options);
      } catch (err) {
        const message = formatCloudSyncError(err);
        setCloudSyncError(message);
        throw new Error(message);
      }
    },
    []
  );

  const signOutSyncAccount = useCallback(async () => {
    clearCloudTimers();
    await signOutEncryptedSyncAccount();
  }, [clearCloudTimers]);

  const syncNow = useCallback(async () => {
    await runFullCloudSync();
  }, [runFullCloudSync]);

  const updateCustomSyncEndpoint = useCallback(
    async (rawUrl: string) => {
      const normalized = saveCustomSyncEndpoint(rawUrl);
      setCustomSyncEndpoint(normalized);
      return refreshSyncBackendStatus();
    },
    [refreshSyncBackendStatus]
  );

  return {
    cloudUser,
    cloudSyncStatus,
    cloudSyncError,
    lastCloudSyncedAt,
    syncBackendKind,
    customSyncEndpoint,
    createSyncAccount,
    signInSyncAccount,
    signOutSyncAccount,
    syncNow,
    updateCustomSyncEndpoint,
    refreshSyncBackendStatus,
    scheduleEntryCloudPush,
    pushEntryDeletionToCloud,
    scheduleSettingsCloudPush,
  };
}
