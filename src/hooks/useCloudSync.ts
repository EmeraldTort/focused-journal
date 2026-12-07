import { Timestamp } from 'firebase/firestore';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CloudSyncStatus,
  CloudSyncUser,
  RemoteJournalDoc,
  RemotePreferencesDoc,
  clearLocalEntryDeletion,
  ensureCloudUserProfile,
  fetchAllCloudEntries,
  fetchCloudPreferences,
  formatCloudSyncError,
  getEntrySignature,
  getLastCloudSyncAt,
  getLocalSettingsUpdatedAt,
  getSettingsSignature,
  isOfflineFirebaseError,
  pushEntryToCloud,
  pushSettingsToCloud,
  readLocalTombstones,
  recordLastCloudSyncAt,
  recordLocalEntryDeletion,
  recordLocalSettingsUpdatedAt,
  remoteDocToJournalEntry,
  signInWithGoogleAccount,
  signOutFromGoogleAccount,
  subscribeAuthChanges,
  subscribeToCloudEntries,
  subscribeToCloudPreferences,
} from '../storage/cloudSync';
import { journalStorage } from '../storage/journalStorage';
import { EditorSettings, JournalEntry } from '../types/journal';
import { createFreshEntry } from '../utils/entryDisplay';

interface UseCloudSyncOptions {
  entriesRef: { current: JournalEntry[] };
  activeEntryRef: { current: JournalEntry };
  settingsRef: { current: EditorSettings };
  lastTypeAtRef: { current: number };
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
  onEntriesSynchronized,
  onSettingsSynchronized,
}: UseCloudSyncOptions) {
  const [cloudUser, setCloudUser] = useState<CloudSyncUser | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>('signed-out');
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [lastCloudSyncedAt, setLastCloudSyncedAt] = useState<number | null>(() =>
    getLastCloudSyncAt()
  );

  const cloudUserRef = useRef<CloudSyncUser | null>(null);
  cloudUserRef.current = cloudUser;

  const knownEntryCreatedAtRef = useRef<Map<string, Timestamp>>(new Map());
  const lastSyncedEntrySigRef = useRef<Map<string, string>>(new Map());
  const knownPrefsCreatedAtRef = useRef<Timestamp | null | undefined>(undefined);
  const lastSyncedSettingsSigRef = useRef<string>('');
  const entryTimersRef = useRef<Map<string, number>>(new Map());
  const settingsTimerRef = useRef<number | null>(null);
  const isInitialSyncCompleteRef = useRef<boolean>(false);
  const syncInFlightRef = useRef<Promise<void> | null>(null);

  const callbacksRef = useRef({ onEntriesSynchronized, onSettingsSynchronized });
  callbacksRef.current = { onEntriesSynchronized, onSettingsSynchronized };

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
    if (isOfflineFirebaseError(err)) {
      setCloudSyncStatus('offline');
      setCloudSyncError(formatCloudSyncError(err));
    } else {
      setCloudSyncStatus('error');
      setCloudSyncError(formatCloudSyncError(err));
    }
  }, []);

  const runFullCloudSync = useCallback(
    async (targetUser?: CloudSyncUser | null) => {
      const user = targetUser ?? cloudUserRef.current;
      if (!user) return;
      if (syncInFlightRef.current) {
        return syncInFlightRef.current;
      }

      const task = (async () => {
        setCloudSyncStatus('syncing');
        setCloudSyncError(null);

        try {
          await ensureCloudUserProfile(user);

          const [cloudEntriesRes, remotePrefs] = await Promise.all([
            fetchAllCloudEntries(user.uid),
            fetchCloudPreferences(user.uid),
          ]);

          if (cloudUserRef.current?.uid !== user.uid) return;

          // Update createdAt cache from authoritative server response
          knownEntryCreatedAtRef.current = new Map(cloudEntriesRes.createdAtMap);

          const remoteMap = new Map<string, RemoteJournalDoc>();
          for (const doc of cloudEntriesRes.entries) {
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

          // Apply local IndexedDB updates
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

          // Upload newer local entries and tombstones
          for (const item of toUpload) {
            if (cloudUserRef.current?.uid !== user.uid) return;
            const createdAtTs = await pushEntryToCloud(user.uid, item.entry, {
              deleted: item.deleted,
              knownCreatedAt: knownEntryCreatedAtRef.current.get(item.entry.id),
            });
            if (createdAtTs) {
              knownEntryCreatedAtRef.current.set(item.entry.id, createdAtTs);
            }
            lastSyncedEntrySigRef.current.set(
              item.entry.id,
              getEntrySignature(item.entry, item.deleted)
            );
            if (item.deleted) {
              clearLocalEntryDeletion(item.entry.id);
            }
          }

          // Sync settings
          if (remotePrefs?.createdAt) {
            knownPrefsCreatedAtRef.current = remotePrefs.createdAt;
          } else {
            knownPrefsCreatedAtRef.current = remotePrefs ? null : undefined;
          }

          const localSettingsUpdatedAt = getLocalSettingsUpdatedAt();
          const currentLocalSettings = settingsRef.current;

          if (!remotePrefs) {
            const writeAt = localSettingsUpdatedAt || Date.now();
            const createdAtTs = await pushSettingsToCloud(
              user.uid,
              currentLocalSettings,
              writeAt,
              undefined
            );
            if (createdAtTs) knownPrefsCreatedAtRef.current = createdAtTs;
            recordLocalSettingsUpdatedAt(writeAt);
            lastSyncedSettingsSigRef.current = getSettingsSignature(currentLocalSettings);
          } else if (remotePrefs.clientUpdatedAt > localSettingsUpdatedAt) {
            lastSyncedSettingsSigRef.current = getSettingsSignature(remotePrefs.settings);
            recordLocalSettingsUpdatedAt(remotePrefs.clientUpdatedAt);
            await journalStorage.saveSettings(remotePrefs.settings).catch(() => undefined);
            callbacksRef.current.onSettingsSynchronized(remotePrefs.settings);
          } else if (
            localSettingsUpdatedAt > remotePrefs.clientUpdatedAt &&
            getSettingsSignature(currentLocalSettings) !==
              getSettingsSignature(remotePrefs.settings)
          ) {
            const createdAtTs = await pushSettingsToCloud(
              user.uid,
              currentLocalSettings,
              localSettingsUpdatedAt,
              knownPrefsCreatedAtRef.current
            );
            if (createdAtTs) knownPrefsCreatedAtRef.current = createdAtTs;
            lastSyncedSettingsSigRef.current = getSettingsSignature(currentLocalSettings);
          } else {
            lastSyncedSettingsSigRef.current = getSettingsSignature(remotePrefs.settings);
          }

          isInitialSyncCompleteRef.current = true;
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
    },
    [
      activeEntryRef,
      handleSyncFailure,
      lastTypeAtRef,
      markSyncedSuccess,
      settingsRef,
    ]
  );

  // Subscribe to auth state changes & real-time Firestore listeners
  useEffect(() => {
    let unsubEntries: (() => void) | null = null;
    let unsubPrefs: (() => void) | null = null;

    const cleanupListeners = () => {
      unsubEntries?.();
      unsubEntries = null;
      unsubPrefs?.();
      unsubPrefs = null;
    };

    const unsubAuth = subscribeAuthChanges((user) => {
      cleanupListeners();
      clearCloudTimers();
      isInitialSyncCompleteRef.current = false;

      if (!user) {
        knownEntryCreatedAtRef.current.clear();
        lastSyncedEntrySigRef.current.clear();
        knownPrefsCreatedAtRef.current = undefined;
        lastSyncedSettingsSigRef.current = '';
        setCloudUser(null);
        setCloudSyncStatus('signed-out');
        setCloudSyncError(null);
        return;
      }

      setCloudUser(user);
      void runFullCloudSync(user).catch(() => {
        // Error state already captured in runFullCloudSync
      });

      unsubEntries = subscribeToCloudEntries(
        user.uid,
        (remoteDocs, createdAtMap) => {
          if (!isInitialSyncCompleteRef.current || syncInFlightRef.current) return;
          for (const [id, ts] of createdAtMap.entries()) {
            knownEntryCreatedAtRef.current.set(id, ts);
          }

          void (async () => {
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
                  lastSyncedEntrySigRef.current.set(
                    remote.id,
                    getEntrySignature(remoteDocToJournalEntry(remote), true)
                  );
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
              if (lastSyncedEntrySigRef.current.get(incoming.id) === incomingSig) {
                continue;
              }
              if (!local || incoming.updatedAt > local.updatedAt) {
                lastSyncedEntrySigRef.current.set(incoming.id, incomingSig);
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
              }
            }

            if (changed) {
              const sorted = Array.from(currentLocalMap.values()).sort(
                (a, b) => b.updatedAt - a.updatedAt
              );
              callbacksRef.current.onEntriesSynchronized(sorted, nextActive);
              markSyncedSuccess();
            }
          })();
        },
        handleSyncFailure
      );

      unsubPrefs = subscribeToCloudPreferences(
        user.uid,
        (remotePrefs: RemotePreferencesDoc) => {
          if (!isInitialSyncCompleteRef.current || syncInFlightRef.current) return;
          if (remotePrefs.createdAt) {
            knownPrefsCreatedAtRef.current = remotePrefs.createdAt;
          }
          const localAt = getLocalSettingsUpdatedAt();
          if (remotePrefs.clientUpdatedAt > localAt) {
            const sig = getSettingsSignature(remotePrefs.settings);
            if (sig !== lastSyncedSettingsSigRef.current) {
              lastSyncedSettingsSigRef.current = sig;
              recordLocalSettingsUpdatedAt(remotePrefs.clientUpdatedAt);
              void journalStorage.saveSettings(remotePrefs.settings).catch(() => undefined);
              callbacksRef.current.onSettingsSynchronized(remotePrefs.settings);
              markSyncedSuccess();
            }
          }
        },
        handleSyncFailure
      );
    });

    const handleOnline = () => {
      if (cloudUserRef.current) {
        void runFullCloudSync(cloudUserRef.current).catch(() => undefined);
      }
    };
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('online', handleOnline);
      cleanupListeners();
      clearCloudTimers();
      unsubAuth();
    };
  }, [
    activeEntryRef,
    clearCloudTimers,
    entriesRef,
    handleSyncFailure,
    lastTypeAtRef,
    markSyncedSuccess,
    runFullCloudSync,
  ]);

  const scheduleEntryCloudPush = useCallback(
    (entry: JournalEntry) => {
      const user = cloudUserRef.current;
      if (!user) return;
      if (!isCountableEntryRecord(entry) && !knownEntryCreatedAtRef.current.has(entry.id)) {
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
        const activeUser = cloudUserRef.current;
        if (!activeUser || activeUser.uid !== user.uid) return;

        setCloudSyncStatus('syncing');
        void pushEntryToCloud(activeUser.uid, entry, {
          deleted: false,
          knownCreatedAt: knownEntryCreatedAtRef.current.get(entry.id),
        })
          .then((createdAtTs) => {
            if (createdAtTs) {
              knownEntryCreatedAtRef.current.set(entry.id, createdAtTs);
            }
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

      const user = cloudUserRef.current;
      if (!user) return;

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
      void pushEntryToCloud(user.uid, tombstone, {
        deleted: true,
        knownCreatedAt: knownEntryCreatedAtRef.current.get(id),
      })
        .then((createdAtTs) => {
          if (createdAtTs) {
            knownEntryCreatedAtRef.current.set(id, createdAtTs);
          }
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

      const user = cloudUserRef.current;
      if (!user) return;

      const sig = getSettingsSignature(nextSettings);
      if (sig === lastSyncedSettingsSigRef.current) return;

      if (settingsTimerRef.current !== null) {
        window.clearTimeout(settingsTimerRef.current);
      }

      settingsTimerRef.current = window.setTimeout(() => {
        settingsTimerRef.current = null;
        const activeUser = cloudUserRef.current;
        if (!activeUser || activeUser.uid !== user.uid) return;

        setCloudSyncStatus('syncing');
        void pushSettingsToCloud(
          activeUser.uid,
          nextSettings,
          updatedAt,
          knownPrefsCreatedAtRef.current
        )
          .then((createdAtTs) => {
            if (createdAtTs) {
              knownPrefsCreatedAtRef.current = createdAtTs;
            }
            lastSyncedSettingsSigRef.current = sig;
            markSyncedSuccess();
          })
          .catch(handleSyncFailure);
      }, 1000);
    },
    [handleSyncFailure, markSyncedSuccess]
  );

  const signInGoogle = useCallback(async () => {
    setCloudSyncError(null);
    try {
      await signInWithGoogleAccount();
    } catch (err) {
      const message = formatCloudSyncError(err);
      setCloudSyncError(message);
      throw new Error(message);
    }
  }, []);

  const signOutGoogle = useCallback(async () => {
    clearCloudTimers();
    await signOutFromGoogleAccount();
  }, [clearCloudTimers]);

  const syncNow = useCallback(async () => {
    await runFullCloudSync(cloudUserRef.current);
  }, [runFullCloudSync]);

  return {
    cloudUser,
    cloudSyncStatus,
    cloudSyncError,
    lastCloudSyncedAt,
    signInGoogle,
    signOutGoogle,
    syncNow,
    scheduleEntryCloudPush,
    pushEntryDeletionToCloud,
    scheduleSettingsCloudPush,
  };
}
