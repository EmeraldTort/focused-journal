import { AlertCircle, ChevronDown, ChevronUp, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CaretJumpRequest,
  CentredEditor,
  CentredEditorHandle,
} from './components/CentredEditor/CentredEditor';
import { EditorChrome } from './components/Chrome/EditorChrome';
import { OfflineIndicator } from './components/Chrome/OfflineIndicator';
import { CommandPalette, PaletteCommandAction } from './components/Overlays/CommandPalette';
import { EntriesDrawer } from './components/Overlays/EntriesDrawer';
import {
  InsightsModal,
  InsightsTab,
  ReflectionPeriod,
} from './components/Overlays/InsightsModal';
import { PWAInstallModal } from './components/Overlays/PWAInstallModal';
import { SettingsModal, SettingsTab } from './components/Overlays/SettingsModal';
import { WelcomeGuideModal } from './components/Overlays/WelcomeGuideModal';
import { useCloudSync } from './hooks/useCloudSync';
import { useCommandRegistry } from './hooks/useCommandRegistry';
import { useDebouncedSave } from './hooks/useDebouncedSave';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { useViewportSize } from './hooks/useViewportSize';
import { backupStorage } from './storage/backupStorage';
import { clearLocalEntryDeletion } from './storage/cloudSync';
import {
  BulkApplyMode,
  clearRecoverySnapshot,
  estimateStorageUsage,
  getLastActiveEntryId,
  hasSeenOnboarding,
  journalStorage,
  markOnboardingSeen,
  readAllRecoverySnapshots,
  readRecoverySnapshot,
  saveLastActiveEntryId,
  StorageUsageEstimate,
  writeRecoverySnapshot,
} from './storage/journalStorage';
import {
  DEFAULT_SETTINGS,
  EditorSettings,
  EntryKind,
  JournalEntry,
  JournallingGoal,
  LocalBackupSnapshot,
} from './types/journal';
import { formatEntryDateLabel, getLocalDateKey } from './utils/date';
import {
  applyAppearanceToDocument,
  isDarkTheme,
  THEME_LIST,
} from './utils/editorAppearance';
import { createFreshEntry, getEntryDisplayTitle } from './utils/entryDisplay';
import {
  ExportFormat,
  generateExportArtifact,
  triggerBrowserDownload,
} from './utils/journalExport';
import { isCountableEntry } from './utils/journalInsights';
import { findAllCaseInsensitiveMatches } from './utils/journalSearch';
import { countWords } from './utils/textMetrics';
import { WritingPromptItem } from './utils/writingPrompts';

type ActiveOverlay = 'entries' | 'settings' | 'command' | 'insights' | 'welcome' | 'install' | null;

interface SearchSessionState {
  entryId: string;
  query: string;
  matchIndex: number;
}

export default function App() {
  const editorRef = useRef<CentredEditorHandle | null>(null);
  const hasTypedBeforeHydrationRef = useRef<boolean>(false);
  const dimTimerRef = useRef<number | null>(null);
  const viewport = useViewportSize();
  const pwa = usePWAInstall();
  const isOnline = useOnlineStatus();

  const [settings, setSettings] = useState<EditorSettings>(() => ({ ...DEFAULT_SETTINGS }));
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [activeEntry, setActiveEntry] = useState<JournalEntry>(() => {
    const todayKey = getLocalDateKey();
    const recovery = readRecoverySnapshot();
    if (
      recovery?.entry &&
      (recovery.entry.dateKey === todayKey || recovery.entry.kind === 'independent')
    ) {
      return recovery.entry;
    }
    return createFreshEntry('daily', todayKey);
  });

  const [activeOverlay, setActiveOverlay] = useState<ActiveOverlay>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('appearance');
  const [insightsTab, setInsightsTab] = useState<InsightsTab>('overview');
  const [insightsReflectionPeriod, setInsightsReflectionPeriod] =
    useState<ReflectionPeriod>('weekly');
  const [activePrompt, setActivePrompt] = useState<WritingPromptItem | null>(null);
  const [isTypingDimmed, setIsTypingDimmed] = useState<boolean>(false);
  const [isZenFocus, setIsZenFocus] = useState<boolean>(false);
  const [renameSignal, setRenameSignal] = useState<number>(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);
  const [searchSession, setSearchSession] = useState<SearchSessionState | null>(null);
  const [caretJumpRequest, setCaretJumpRequest] = useState<CaretJumpRequest | null>(null);
  const [backupSnapshots, setBackupSnapshots] = useState<LocalBackupSnapshot[]>([]);
  const [storageUsage, setStorageUsage] = useState<StorageUsageEstimate>({
    supported: false,
    usageBytes: null,
    quotaBytes: null,
  });
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');
  const [isLocalHydrated, setIsLocalHydrated] = useState<boolean>(false);
  const feedbackTimerRef = useRef<number | null>(null);

  const jumpNonceRef = useRef<number>(0);
  const lastTypeAtRef = useRef<number>(0);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const activeEntryRef = useRef(activeEntry);
  activeEntryRef.current = activeEntry;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const backupSnapshotsRef = useRef(backupSnapshots);
  backupSnapshotsRef.current = backupSnapshots;
  const scheduleEntryCloudPushRef = useRef<(entry: JournalEntry) => void>(() => {});
  const pushEntryDeletionToCloudRef = useRef<
    (id: string, deletedAt: number, entryBeforeDelete?: JournalEntry | null) => void
  >(() => {});
  const scheduleSettingsCloudPushRef = useRef<
    (nextSettings: EditorSettings, updatedAt: number) => void
  >(() => {});
  const syncNowRef = useRef<() => Promise<void>>(async () => {});

  const handleEntryPersisted = useCallback((saved: JournalEntry) => {
    setActionError(null);
    clearLocalEntryDeletion(saved.id);
    setEntries((prev) => {
      const exists = prev.some((item) => item.id === saved.id);
      const next = exists
        ? prev.map((item) => (item.id === saved.id ? saved : item))
        : [saved, ...prev];
      return next.sort((a, b) => b.updatedAt - a.updatedAt);
    });
    scheduleEntryCloudPushRef.current(saved);
  }, []);

  const announce = useCallback((message: string) => {
    setLiveAnnouncement('');
    window.requestAnimationFrame(() => {
      setLiveAnnouncement(message);
    });
  }, []);

  const showFeedback = useCallback(
    (message: string, durationMs: number = 2600) => {
      setFeedbackNotice(message);
      announce(message);
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      feedbackTimerRef.current = window.setTimeout(() => {
        setFeedbackNotice(null);
        feedbackTimerRef.current = null;
      }, durationMs);
    },
    [announce]
  );

  const handleInstallAppClick = useCallback(() => {
    if (pwa.isInstallable) {
      void pwa.install().then((outcome) => {
        if (outcome === 'accepted') {
          showFeedback('Meridian installed on this device');
        } else if (outcome === 'unavailable') {
          setActiveOverlay('install');
        }
      });
      return;
    }
    setActiveOverlay('install');
  }, [pwa, showFeedback]);

  const {
    saveStatus,
    saveError,
    scheduleSave,
    flushPendingSave,
    retryPendingSave,
    cancelPendingSave,
    resetStatus,
  } = useDebouncedSave({
    delayMs: 420,
    onPersisted: handleEntryPersisted,
  });

  const handleEntriesSynchronized = useCallback(
    (nextEntries: JournalEntry[], updatedActiveEntry: JournalEntry | null) => {
      setEntries(nextEntries);
      if (updatedActiveEntry) {
        cancelPendingSave(updatedActiveEntry.id);
        setActiveEntry(updatedActiveEntry);
        saveLastActiveEntryId(updatedActiveEntry.id);
        resetStatus(
          updatedActiveEntry.content.length > 0 || updatedActiveEntry.title ? 'saved' : 'idle'
        );
      }
    },
    [cancelPendingSave, resetStatus]
  );

  const handleSettingsSynchronized = useCallback((nextSettings: EditorSettings) => {
    setSettings(nextSettings);
  }, []);

  const {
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
    scheduleEntryCloudPush,
    pushEntryDeletionToCloud,
    scheduleSettingsCloudPush,
  } = useCloudSync({
    entriesRef,
    activeEntryRef,
    settingsRef,
    lastTypeAtRef,
    isLocalHydrated,
    onEntriesSynchronized: handleEntriesSynchronized,
    onSettingsSynchronized: handleSettingsSynchronized,
  });

  scheduleEntryCloudPushRef.current = scheduleEntryCloudPush;
  pushEntryDeletionToCloudRef.current = pushEntryDeletionToCloud;
  scheduleSettingsCloudPushRef.current = scheduleSettingsCloudPush;
  syncNowRef.current = syncNow;

  // Apply active theme palette, cursor colour, and font tokens synchronously
  useEffect(() => {
    applyAppearanceToDocument(settings);
  }, [settings]);

  // Hydrate settings, entries, and any un-flushed recovery drafts from IndexedDB on launch
  useEffect(() => {
    let mounted = true;

    async function hydrate() {
      try {
        const [loadedSettings, loadedEntries, loadedSnapshots, usage] = await Promise.all([
          journalStorage.loadSettings(),
          journalStorage.getAllEntries(),
          backupStorage.listSnapshots().catch(() => [] as LocalBackupSnapshot[]),
          estimateStorageUsage(),
        ]);

        if (!mounted) return;
        setSettings(loadedSettings);
        setBackupSnapshots(loadedSnapshots);
        setStorageUsage(usage);

        const recoverySnapshots = readAllRecoverySnapshots();
        let mergedEntries = [...loadedEntries];

        for (const snap of recoverySnapshots) {
          const existing = mergedEntries.find((e) => e.id === snap.entry.id);
          if (!existing || snap.entry.updatedAt >= existing.updatedAt) {
            try {
              await journalStorage.saveEntry(snap.entry);
              mergedEntries = [
                snap.entry,
                ...mergedEntries.filter((e) => e.id !== snap.entry.id),
              ];
              clearRecoverySnapshot(snap.entry.id);
            } catch {
              // Keep recovery snapshot intact if IndexedDB write fails
              setActionError('Unable to flush recovered draft to IndexedDB.');
            }
          } else {
            clearRecoverySnapshot(snap.entry.id);
          }
        }

        mergedEntries.sort((a, b) => b.updatedAt - a.updatedAt);

        if (!mounted) return;
        setEntries(mergedEntries);

        // If user already started typing in the initial milliseconds, keep their live buffer
        if (hasTypedBeforeHydrationRef.current) {
          return;
        }

        const todayKey = getLocalDateKey();
        const lastId = getLastActiveEntryId();
        const lastEntry = lastId ? mergedEntries.find((e) => e.id === lastId) : undefined;
        const todayDaily = mergedEntries
          .filter((e) => e.kind === 'daily' && e.dateKey === todayKey)
          .sort((a, b) => b.updatedAt - a.updatedAt)[0];

        let initialEntry: JournalEntry | undefined;

        if (lastEntry) {
          if (lastEntry.kind === 'independent' || lastEntry.dateKey === todayKey) {
            initialEntry = lastEntry;
          }
        }

        if (!initialEntry) {
          initialEntry = todayDaily ?? createFreshEntry('daily', todayKey);
        }

        setActiveEntry(initialEntry);
        saveLastActiveEntryId(initialEntry.id);
        if (initialEntry.content.length > 0 || initialEntry.title) {
          resetStatus('saved');
        } else if (
          mergedEntries.length === 0 &&
          !hasSeenOnboarding() &&
          !hasTypedBeforeHydrationRef.current
        ) {
          markOnboardingSeen();
          setActiveOverlay('welcome');
        }
      } catch (err) {
        if (!mounted) return;
        const msg =
          err instanceof Error ? err.message : 'Unable to access local journal storage.';
        setActionError(msg);
      } finally {
        if (mounted) {
          setIsLocalHydrated(true);
        }
      }
    }

    void hydrate();

    return () => {
      mounted = false;
    };
  }, [resetStatus]);

  useEffect(() => {
    return () => {
      if (dimTimerRef.current !== null) {
        window.clearTimeout(dimTimerRef.current);
      }
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<EditorSettings>) => {
    const now = Date.now();
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      void journalStorage.saveSettings(next).catch(() => {
        setActionError('Unable to save appearance preferences locally.');
      });
      scheduleSettingsCloudPushRef.current(next, now);
      return next;
    });
  }, []);

  const handleUserActivity = useCallback(() => {
    if (!settings.dimChromeWhileTyping) {
      setIsTypingDimmed(false);
      return;
    }
    setIsTypingDimmed(true);
    if (dimTimerRef.current !== null) {
      window.clearTimeout(dimTimerRef.current);
    }
    dimTimerRef.current = window.setTimeout(() => {
      setIsTypingDimmed(false);
      dimTimerRef.current = null;
    }, 1400);
  }, [settings.dimChromeWhileTyping]);

  const handleEditorChange = useCallback(
    (nextContent: string) => {
      hasTypedBeforeHydrationRef.current = true;
      lastTypeAtRef.current = Date.now();
      const now = Date.now();
      setActiveEntry((prev) => {
        const updated: JournalEntry = {
          ...prev,
          content: nextContent,
          wordCount: countWords(nextContent),
          characterCount: nextContent.length,
          updatedAt: now,
        };
        saveLastActiveEntryId(updated.id);
        scheduleSave(updated);
        return updated;
      });
    },
    [scheduleSave]
  );

  const persistEntryImmediately = useCallback(
    async (entry: JournalEntry): Promise<boolean> => {
      writeRecoverySnapshot(entry);
      try {
        await journalStorage.saveEntry(entry);
        clearRecoverySnapshot(entry.id);
        handleEntryPersisted(entry);
        return true;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to save entry to local storage.';
        setActionError(msg);
        return false;
      }
    },
    [handleEntryPersisted]
  );

  const switchToEntry = useCallback(
    async (target: JournalEntry) => {
      if (target.id === activeEntryRef.current.id) {
        return;
      }
      const flushed = await flushPendingSave();
      const latestTarget =
        entriesRef.current.find((item) => item.id === target.id) ?? target;
      setActiveEntry(latestTarget);
      saveLastActiveEntryId(latestTarget.id);
      if (flushed) {
        resetStatus(
          latestTarget.content.length > 0 || latestTarget.title ? 'saved' : 'idle'
        );
      }
      announce(`Opened ${getEntryDisplayTitle(latestTarget, getLocalDateKey())}`);
    },
    [announce, flushPendingSave, resetStatus]
  );

  const handleOpenTodayDaily = useCallback(async () => {
    const flushed = await flushPendingSave();
    const todayKey = getLocalDateKey();
    const current = activeEntryRef.current;

    if (current.kind === 'daily' && current.dateKey === todayKey) {
      return;
    }

    const existingToday = entriesRef.current
      .filter((e) => e.kind === 'daily' && e.dateKey === todayKey)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];

    if (existingToday) {
      setActiveEntry(existingToday);
      saveLastActiveEntryId(existingToday.id);
      if (flushed) {
        resetStatus(
          existingToday.content.length > 0 || existingToday.title ? 'saved' : 'idle'
        );
      }
      announce("Opened today's daily entry");
      return;
    }

    const freshDaily = createFreshEntry('daily', todayKey);
    const saved = await persistEntryImmediately(freshDaily);
    setActiveEntry(freshDaily);
    saveLastActiveEntryId(freshDaily.id);
    if (saved && flushed) {
      resetStatus('idle');
    }
    announce("Created today's daily entry");
  }, [announce, flushPendingSave, persistEntryImmediately, resetStatus]);

  const handleCreateDailyEntry = useCallback(
    async (targetDateKey?: string) => {
      const flushed = await flushPendingSave();
      const dateKey = targetDateKey ?? getLocalDateKey();
      const freshDaily = createFreshEntry('daily', dateKey);
      const saved = await persistEntryImmediately(freshDaily);
      setActiveEntry(freshDaily);
      saveLastActiveEntryId(freshDaily.id);
      if (saved && flushed) {
        resetStatus('idle');
      }
      announce(`Created daily entry for ${formatEntryDateLabel(dateKey, getLocalDateKey())}`);
      window.requestAnimationFrame(() => editorRef.current?.focus());
    },
    [announce, flushPendingSave, persistEntryImmediately, resetStatus]
  );

  const handleCreateIndependentEntry = useCallback(async () => {
    const flushed = await flushPendingSave();
    const freshNote = createFreshEntry('independent');
    const saved = await persistEntryImmediately(freshNote);
    setActiveEntry(freshNote);
    saveLastActiveEntryId(freshNote.id);
    if (saved && flushed) {
      resetStatus('idle');
    }
    announce('Created new independent note');
    window.requestAnimationFrame(() => editorRef.current?.focus());
  }, [announce, flushPendingSave, persistEntryImmediately, resetStatus]);

  const handleRenameEntry = useCallback(
    async (id: string, nextTitle: string) => {
      const trimmed = nextTitle.trim();
      const now = Date.now();
      const isCurrent = activeEntryRef.current.id === id;

      const sourceEntry = isCurrent
        ? activeEntryRef.current
        : entriesRef.current.find((item) => item.id === id);

      if (!sourceEntry) return;

      const prevTitle = sourceEntry.title ?? '';
      if (prevTitle === trimmed) return;

      const updated: JournalEntry = {
        ...sourceEntry,
        title: trimmed.length > 0 ? trimmed : undefined,
        updatedAt: now,
      };
      if (!updated.title) {
        delete updated.title;
      }

      if (isCurrent) {
        cancelPendingSave(id);
        setActiveEntry(updated);
      }

      const saved = await persistEntryImmediately(updated);
      if (isCurrent && saved) {
        resetStatus('saved');
      }
    },
    [cancelPendingSave, persistEntryImmediately, resetStatus]
  );

  const handleDeleteEntry = useCallback(
    async (id: string) => {
      cancelPendingSave(id);
      const entryBeforeDelete =
        activeEntryRef.current.id === id
          ? activeEntryRef.current
          : entriesRef.current.find((item) => item.id === id) ?? null;

      try {
        await journalStorage.deleteEntry(id);
        clearRecoverySnapshot(id);
        setActionError(null);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to delete entry from local storage.';
        setActionError(msg);
        return;
      }

      pushEntryDeletionToCloudRef.current(id, Date.now(), entryBeforeDelete);

      const remaining = entriesRef.current.filter((item) => item.id !== id);
      setEntries(remaining);

      if (activeEntryRef.current.id === id) {
        const todayKey = getLocalDateKey();
        const fallback =
          remaining
            .filter((e) => e.kind === 'daily' && e.dateKey === todayKey)
            .sort((a, b) => b.updatedAt - a.updatedAt)[0] ??
          remaining[0] ??
          createFreshEntry('daily', todayKey);

        setActiveEntry(fallback);
        saveLastActiveEntryId(fallback.id);
        resetStatus(
          fallback.content.length > 0 || fallback.title ? 'saved' : 'idle'
        );
      }
      showFeedback('Entry deleted');
    },
    [cancelPendingSave, resetStatus, showFeedback]
  );

  const handleOpenEntriesDrawer = useCallback(() => {
    void flushPendingSave();
    setActiveOverlay('entries');
  }, [flushPendingSave]);

  const handleRetrySave = useCallback(() => {
    void retryPendingSave(activeEntryRef.current).then((ok) => {
      if (ok) {
        setActionError(null);
        showFeedback('Entry saved locally');
      }
    });
  }, [retryPendingSave, showFeedback]);

  const skipNextRefocusRef = useRef<boolean>(false);

  const closeOverlaysAndRefocus = useCallback(() => {
    setActiveOverlay((prev) => {
      if (prev === 'welcome') {
        markOnboardingSeen();
      }
      return null;
    });
  }, []);

  // Live matches inside the active entry when temporary search highlighting is active
  const activeSearchMatches = useMemo(() => {
    if (!searchSession || searchSession.entryId !== activeEntry.id) return [];
    return findAllCaseInsensitiveMatches(activeEntry.content, searchSession.query);
  }, [searchSession, activeEntry.id, activeEntry.content]);

  const activeMatchIndex =
    activeSearchMatches.length > 0 && searchSession
      ? ((searchSession.matchIndex % activeSearchMatches.length) +
          activeSearchMatches.length) %
        activeSearchMatches.length
      : -1;

  const editorSearchHighlight = useMemo(() => {
    if (!searchSession || searchSession.entryId !== activeEntry.id || activeSearchMatches.length === 0) {
      return null;
    }
    return {
      ranges: activeSearchMatches,
      activeIndex: activeMatchIndex,
    };
  }, [searchSession, activeEntry.id, activeSearchMatches, activeMatchIndex]);

  // Clear temporary search session only if user switches to a different entry
  useEffect(() => {
    if (searchSession && searchSession.entryId !== activeEntry.id) {
      setSearchSession(null);
    }
  }, [activeEntry.id, searchSession]);

  const dismissSearchHighlight = useCallback(() => {
    setSearchSession(null);
    window.requestAnimationFrame(() => editorRef.current?.focus());
  }, []);

  const stepSearchMatch = useCallback(
    (delta: 1 | -1) => {
      if (!searchSession || activeSearchMatches.length === 0) return;
      const nextIdx =
        (activeMatchIndex + delta + activeSearchMatches.length) % activeSearchMatches.length;
      const targetMatch = activeSearchMatches[nextIdx];
      setSearchSession((prev) => (prev ? { ...prev, matchIndex: nextIdx } : null));
      jumpNonceRef.current += 1;
      setCaretJumpRequest({
        entryId: activeEntry.id,
        offset: targetMatch.end,
        nonce: jumpNonceRef.current,
      });
      announce(`Match ${nextIdx + 1} of ${activeSearchMatches.length}`);
    },
    [searchSession, activeSearchMatches, activeMatchIndex, activeEntry.id, announce]
  );

  const handleSelectSearchResult = useCallback(
    async (entry: JournalEntry, query: string, matchStart: number, matchEnd: number) => {
      await switchToEntry(entry);

      const latestTarget =
        activeEntryRef.current.id === entry.id
          ? activeEntryRef.current
          : entriesRef.current.find((item) => item.id === entry.id) ?? entry;

      const matches = findAllCaseInsensitiveMatches(latestTarget.content, query);
      const foundIndex = matches.findIndex((m) => m.start === matchStart && m.end === matchEnd);
      const matchIndex = foundIndex >= 0 ? foundIndex : 0;

      jumpNonceRef.current += 1;
      setCaretJumpRequest({
        entryId: latestTarget.id,
        offset: matchEnd,
        nonce: jumpNonceRef.current,
      });
      setSearchSession({
        entryId: latestTarget.id,
        query,
        matchIndex,
      });
    },
    [switchToEntry]
  );

  const openInsights = useCallback(
    (tab: InsightsTab = 'overview', reflectionPeriod: ReflectionPeriod = 'weekly') => {
      void flushPendingSave();
      setInsightsTab(tab);
      setInsightsReflectionPeriod(reflectionPeriod);
      setActiveOverlay('insights');
    },
    [flushPendingSave]
  );

  const handleUpdateGoal = useCallback(
    (nextGoal: JournallingGoal) => {
      handleUpdateSettings({ goal: nextGoal });
    },
    [handleUpdateSettings]
  );

  const handleStartWritingFromPrompt = useCallback(
    async (prompt: WritingPromptItem, kind: EntryKind) => {
      const todayKey = getLocalDateKey();
      const current = activeEntryRef.current;
      const isBlankMatchingEntry =
        current.kind === kind &&
        (kind === 'independent' || current.dateKey === todayKey) &&
        current.content.trim().length === 0 &&
        !current.title?.trim();

      setActivePrompt(prompt);

      if (isBlankMatchingEntry) {
        window.requestAnimationFrame(() => editorRef.current?.focus());
        return;
      }

      if (kind === 'daily') {
        await handleCreateDailyEntry(todayKey);
      } else {
        await handleCreateIndependentEntry();
      }
    },
    [handleCreateDailyEntry, handleCreateIndependentEntry]
  );

  const refreshBackupMetadata = useCallback(async () => {
    const [snaps, usage] = await Promise.all([
      backupStorage.listSnapshots().catch(() => backupSnapshotsRef.current),
      estimateStorageUsage(),
    ]);
    setBackupSnapshots(snaps);
    setStorageUsage(usage);
  }, []);

  const openSettings = useCallback(
    (tab: SettingsTab = 'appearance') => {
      setSettingsTab(tab);
      setActiveOverlay('settings');
      void refreshBackupMetadata();
    },
    [refreshBackupMetadata]
  );

  const getMergedCountableEntries = useCallback((): JournalEntry[] => {
    const map = new Map<string, JournalEntry>();
    for (const e of entriesRef.current) {
      map.set(e.id, e);
    }
    const cur = activeEntryRef.current;
    map.set(cur.id, cur);
    return Array.from(map.values())
      .filter(isCountableEntry)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, []);

  const handleExportEntries = useCallback(
    async (entriesToExport: JournalEntry[], format: ExportFormat) => {
      await flushPendingSave();
      const artifact = await generateExportArtifact({
        entries: entriesToExport,
        settings: settingsRef.current,
        format,
      });
      triggerBrowserDownload(artifact.blob, artifact.filename);
    },
    [flushPendingSave]
  );

  const handleExportSingleEntry = useCallback(
    async (entry: JournalEntry, format: ExportFormat) => {
      try {
        await flushPendingSave();
        const latest =
          activeEntryRef.current.id === entry.id
            ? activeEntryRef.current
            : entriesRef.current.find((e) => e.id === entry.id) ?? entry;
        const artifact = await generateExportArtifact({
          entries: [latest],
          settings: settingsRef.current,
          format,
        });
        triggerBrowserDownload(artifact.blob, artifact.filename);
        const label =
          format === 'markdown'
            ? 'Markdown'
            : format === 'text'
              ? 'Plain text'
              : format === 'html'
                ? 'HTML'
                : 'JSON';
        showFeedback(`Exported ${label}`);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Unable to export entry.');
      }
    },
    [flushPendingSave, showFeedback]
  );

  const handleCreateBackupNow = useCallback(async () => {
    await flushPendingSave();
    const countable = getMergedCountableEntries();
    await backupStorage.createSnapshot(
      countable,
      settingsRef.current,
      'manual',
      settingsRef.current.backupConfig.maxSnapshots
    );
    await refreshBackupMetadata();
    showFeedback('Local backup snapshot saved');
  }, [flushPendingSave, getMergedCountableEntries, refreshBackupMetadata, showFeedback]);

  const handleVerifySnapshot = useCallback((snapshot: LocalBackupSnapshot) => {
    return backupStorage.verifySnapshotIntegrity(snapshot);
  }, []);

  const syncAfterBulkJournalChange = useCallback(
    (updatedEntries: JournalEntry[]) => {
      setEntries(updatedEntries);
      const currentId = activeEntryRef.current.id;
      const updatedCurrent = updatedEntries.find((e) => e.id === currentId);
      const todayKey = getLocalDateKey();
      const nextActive =
        updatedCurrent ??
        updatedEntries
          .filter((e) => e.kind === 'daily' && e.dateKey === todayKey)
          .sort((a, b) => b.updatedAt - a.updatedAt)[0] ??
        updatedEntries[0] ??
        createFreshEntry('daily', todayKey);

      cancelPendingSave();
      clearRecoverySnapshot();
      setActiveEntry(nextActive);
      saveLastActiveEntryId(nextActive.id);
      resetStatus(
        nextActive.content.length > 0 || nextActive.title ? 'saved' : 'idle'
      );
    },
    [cancelPendingSave, resetStatus]
  );

  const handleImportEntries = useCallback(
    async (
      incomingEntries: JournalEntry[],
      mode: BulkApplyMode,
      importedSettings: EditorSettings | null
    ) => {
      await flushPendingSave();
      if (mode === 'replace') {
        const currentCountable = getMergedCountableEntries();
        if (currentCountable.length > 0) {
          await backupStorage.createSnapshot(
            currentCountable,
            settingsRef.current,
            'pre-import',
            settingsRef.current.backupConfig.maxSnapshots
          );
        }
      }

      const nextEntries = await journalStorage.bulkApplyEntries(incomingEntries, mode);
      syncAfterBulkJournalChange(nextEntries);

      if (importedSettings) {
        setSettings(importedSettings);
        await journalStorage.saveSettings(importedSettings).catch(() => undefined);
        scheduleSettingsCloudPushRef.current(importedSettings, Date.now());
      }

      await refreshBackupMetadata();
      void syncNowRef.current().catch(() => undefined);
    },
    [
      flushPendingSave,
      getMergedCountableEntries,
      refreshBackupMetadata,
      syncAfterBulkJournalChange,
    ]
  );

  const handleRestoreSnapshot = useCallback(
    async (snapshot: LocalBackupSnapshot, mode: 'replace' | 'merge-keep-newer') => {
      const check = await backupStorage.verifySnapshotIntegrity(snapshot);
      if (!check.valid) {
        throw new Error(check.reason ?? 'Backup integrity verification failed.');
      }

      await flushPendingSave();
      if (mode === 'replace') {
        const currentCountable = getMergedCountableEntries();
        if (currentCountable.length > 0) {
          await backupStorage.createSnapshot(
            currentCountable,
            settingsRef.current,
            'pre-restore',
            settingsRef.current.backupConfig.maxSnapshots
          );
        }
      }

      const nextEntries = await journalStorage.bulkApplyEntries(snapshot.entries, mode);
      syncAfterBulkJournalChange(nextEntries);
      await refreshBackupMetadata();
      void syncNowRef.current().catch(() => undefined);
    },
    [
      flushPendingSave,
      getMergedCountableEntries,
      refreshBackupMetadata,
      syncAfterBulkJournalChange,
    ]
  );

  const handleDeleteSnapshot = useCallback(
    async (id: string) => {
      await backupStorage.deleteSnapshot(id);
      await refreshBackupMetadata();
    },
    [refreshBackupMetadata]
  );

  // Periodic automatic local backups (never interrupts active typing)
  useEffect(() => {
    const checkAndRunAutoBackup = () => {
      const cfg = settingsRef.current.backupConfig;
      if (!cfg.autoBackupEnabled) return;
      if (Date.now() - lastTypeAtRef.current < 3000) return;

      const latestCreatedAt = backupSnapshotsRef.current[0]?.createdAt ?? 0;
      const elapsedMs = Date.now() - latestCreatedAt;
      if (elapsedMs < cfg.intervalMinutes * 60_000) return;

      const countable = getMergedCountableEntries();
      if (countable.length === 0) return;

      const execute = () => {
        void backupStorage
          .createSnapshot(countable, settingsRef.current, 'auto', cfg.maxSnapshots)
          .then((res) => {
            if (res.created) {
              return refreshBackupMetadata();
            }
          })
          .catch(() => {
            // Auto-backup failures remain non-intrusive to active writing
          });
      };

      const w = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (typeof w.requestIdleCallback === 'function') {
        w.requestIdleCallback(execute, { timeout: 2500 });
      } else {
        window.setTimeout(execute, 0);
      }
    };

    const timer = window.setInterval(checkAndRunAutoBackup, 60_000);
    return () => window.clearInterval(timer);
  }, [getMergedCountableEntries, refreshBackupMetadata]);

  const toggleZenFocus = useCallback(() => {
    setActiveOverlay((prevOverlay) => {
      if (prevOverlay !== null) {
        markOnboardingSeen();
      }
      return null;
    });
    setIsZenFocus((prev) => {
      const next = !prev;
      showFeedback(
        next ? 'Pure focus · Ctrl+F or Esc to show controls' : 'Controls restored',
        next ? 1800 : 2200
      );
      return next;
    });
  }, [showFeedback]);

  useCommandRegistry({
    isOverlayOpen: activeOverlay !== null,
    isZenFocus,
    hasActiveSearch: editorSearchHighlight !== null,
    onToggleCommandPalette: () => {
      setIsZenFocus(false);
      setActiveOverlay((prev) => (prev === 'command' ? null : 'command'));
    },
    onToggleSettings: () => {
      setIsZenFocus(false);
      if (activeOverlay === 'settings') {
        setActiveOverlay(null);
      } else {
        openSettings('appearance');
      }
    },
    onToggleEntries: () => {
      setIsZenFocus(false);
      setActiveOverlay((prev) => {
        if (prev === 'entries') return null;
        void flushPendingSave();
        return 'entries';
      });
    },
    onToggleInsights: () => {
      setIsZenFocus(false);
      setActiveOverlay((prev) => {
        if (prev === 'insights') return null;
        void flushPendingSave();
        setInsightsTab('overview');
        return 'insights';
      });
    },
    onToggleZenFocus: toggleZenFocus,
    onExitZenFocus: () => {
      setIsZenFocus(false);
      showFeedback('Controls restored', 1800);
    },
    onEscape: closeOverlaysAndRefocus,
    onDismissSearch: dismissSearchHighlight,
    onNextMatch: () => stepSearchMatch(1),
    onPrevMatch: () => stepSearchMatch(-1),
  });

  // Restore editor focus whenever all overlays close (unless transitioning to inline title rename)
  const prevOverlayRef = useRef<ActiveOverlay>(null);
  useEffect(() => {
    if (prevOverlayRef.current !== null && activeOverlay === null) {
      if (skipNextRefocusRef.current) {
        skipNextRefocusRef.current = false;
      } else {
        window.requestAnimationFrame(() => editorRef.current?.focus());
      }
    }
    prevOverlayRef.current = activeOverlay;
  }, [activeOverlay]);

  const allMergedEntries = useMemo(() => {
    const map = new Map<string, JournalEntry>();
    for (const e of entries) {
      map.set(e.id, e);
    }
    map.set(activeEntry.id, activeEntry);
    return Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [entries, activeEntry]);

  const commandActions: PaletteCommandAction[] = useMemo(() => {
    const todayKey = getLocalDateKey();
    return [
      {
        id: 'today-daily',
        label: "Open today's daily entry",
        keywords: 'today daily journal current entry',
        hint: formatEntryDateLabel(todayKey, todayKey),
        perform: () => {
          void handleOpenTodayDaily();
        },
      },
      {
        id: 'new-daily',
        label: 'New daily entry',
        keywords: 'new create add daily journal entry today',
        hint: formatEntryDateLabel(todayKey, todayKey),
        perform: () => {
          void handleCreateDailyEntry(todayKey);
        },
      },
      {
        id: 'new-independent',
        label: 'New independent note',
        keywords: 'new create add independent note blank thought',
        hint: 'Not tied to a date',
        perform: () => {
          void handleCreateIndependentEntry();
        },
      },
      {
        id: 'navigate-date',
        label: 'Navigate to a date…',
        keywords: 'date calendar day jump go history past',
        hint: 'Pick or type any date',
        opensDatePicker: true,
        perform: () => {},
      },
      {
        id: 'browse-entries',
        label: 'Open journal history',
        keywords: 'history entries archive list browse all',
        shortcut: 'Ctrl+J',
        perform: handleOpenEntriesDrawer,
      },
      {
        id: 'rename-current',
        label: 'Rename current entry',
        keywords: 'rename title edit name label',
        hint: getEntryDisplayTitle(activeEntry, todayKey),
        perform: () => {
          skipNextRefocusRef.current = true;
          setRenameSignal((s) => s + 1);
        },
      },
      {
        id: 'open-insights',
        label: 'Open insights',
        keywords: 'insights stats statistics calendar heatmap streaks goal activity',
        shortcut: 'Ctrl+I',
        perform: () => openInsights('overview'),
      },
      {
        id: 'weekly-reflection',
        label: 'View weekly reflection',
        keywords: 'weekly reflection summary week review stats',
        perform: () => openInsights('reflections', 'weekly'),
      },
      {
        id: 'monthly-reflection',
        label: 'View monthly reflection',
        keywords: 'monthly reflection summary month review stats',
        perform: () => openInsights('reflections', 'monthly'),
      },
      {
        id: 'writing-prompts',
        label: 'Open writing prompts',
        keywords: 'writing prompts inspiration questions reflection ideas',
        perform: () => openInsights('prompts'),
      },
      {
        id: 'export-current',
        label: 'Export current entry (Markdown)',
        keywords: 'export download save markdown current entry file',
        hint: getEntryDisplayTitle(activeEntry, todayKey),
        perform: () => {
          void handleExportSingleEntry(activeEntry, 'markdown');
        },
      },
      {
        id: 'create-backup',
        label: 'Create local backup now',
        keywords: 'backup snapshot save local protect',
        perform: () => {
          void handleCreateBackupNow().catch((err) => {
            setActionError(err instanceof Error ? err.message : 'Unable to create local backup.');
          });
        },
      },
      {
        id: 'data-backups',
        label: 'Data & backups (Export / Import)',
        keywords: 'export import backup restore json markdown html zip storage',
        perform: () => openSettings('data'),
      },
      {
        id: 'toggle-theme',
        label: isDarkTheme(settings.theme) ? 'Switch to light theme' : 'Switch to dark theme',
        keywords: 'theme dark light mode appearance color paper black charcoal',
        perform: () =>
          handleUpdateSettings({
            theme: isDarkTheme(settings.theme) ? 'soft-paper' : 'pure-black',
          }),
      },
      ...THEME_LIST.map((themeDef) => ({
        id: `theme-${themeDef.id}`,
        label: `Theme: ${themeDef.label}`,
        keywords: `theme appearance ${themeDef.label.toLowerCase()} ${themeDef.isDark ? 'dark' : 'light'}`,
        hint: settings.theme === themeDef.id ? 'Active' : themeDef.note,
        perform: () => handleUpdateSettings({ theme: themeDef.id }),
      })),
      {
        id: 'open-settings',
        label: 'Open settings',
        keywords: 'settings preferences font cursor blink motion theme typography layout focus',
        shortcut: 'Ctrl+,',
        perform: () => openSettings('appearance'),
      },
      {
        id: 'writing-guide',
        label: 'Open writing guide',
        keywords: 'guide help onboarding intro tutorial shortcuts welcome',
        perform: () => {
          markOnboardingSeen();
          setActiveOverlay('welcome');
        },
      },
      {
        id: 'pure-focus-mode',
        label: isZenFocus ? 'Exit pure focus mode' : 'Enter pure focus mode',
        keywords: 'focus zen pure distraction free hide buttons chrome clean minimal',
        shortcut: 'Ctrl+F',
        perform: toggleZenFocus,
      },
      {
        id: 'toggle-cursor-center-lock',
        label: settings.layout.lockCursorToCenter
          ? 'Release cursor from centre lock'
          : 'Lock cursor at horizontal centre',
        keywords: 'cursor center centre lock typewriter glide page width wrap',
        hint: settings.layout.lockCursorToCenter ? 'Active' : undefined,
        perform: () => {
          const nextVal = !settings.layout.lockCursorToCenter;
          handleUpdateSettings({
            layout: {
              ...settings.layout,
              lockCursorToCenter: nextVal,
            },
          });
          showFeedback(
            nextVal
              ? 'Cursor locked at centre · lines still wrap to page width'
              : 'Standard column cursor movement restored'
          );
        },
      },
      ...(cloudUser
        ? [
            {
              id: 'cloud-sync-now',
              label: 'Sync encrypted journal now',
              keywords: 'sync cloud backup upload download refresh encrypted vault cloudflare',
              hint: cloudUser.email || cloudUser.displayName,
              perform: () => {
                void syncNow()
                  .then(() => showFeedback('Encrypted journal synced'))
                  .catch((err) =>
                    setActionError(err instanceof Error ? err.message : 'Cloud sync failed.')
                  );
              },
            },
            {
              id: 'account-sync-settings',
              label: 'Account & sync settings',
              keywords: 'account sync lock sign out cloud settings vault cloudflare',
              perform: () => openSettings('account'),
            },
          ]
        : [
            {
              id: 'connect-cloud-sync',
              label: 'Connect encrypted cloud sync',
              keywords: 'sync sign in create vault login account cloud backup save cloudflare',
              perform: () => openSettings('account'),
            },
          ]),
      ...(pwa.isInstallSupported && !pwa.isInstalled
        ? [
            {
              id: 'install-app',
              label: 'Install Meridian on this device',
              keywords: 'install app pwa mobile homescreen home screen offline ios android',
              hint: pwa.isIOS ? 'Home screen' : 'App',
              perform: handleInstallAppClick,
            },
          ]
        : []),
    ];
  }, [
    activeEntry,
    cloudUser,
    handleCreateBackupNow,
    handleCreateDailyEntry,
    handleCreateIndependentEntry,
    handleExportSingleEntry,
    handleInstallAppClick,
    handleOpenEntriesDrawer,
    handleOpenTodayDaily,
    handleUpdateSettings,
    isZenFocus,
    openInsights,
    openSettings,
    pwa.isIOS,
    pwa.isInstallSupported,
    pwa.isInstalled,
    settings.layout,
    settings.theme,
    showFeedback,
    syncNow,
    toggleZenFocus,
  ]);

  const combinedStorageError = saveError ?? actionError;
  const visualKeyboardGap =
    typeof window !== 'undefined' && viewport.isKeyboardOpen
      ? Math.max(12, window.innerHeight - (viewport.offsetTop + viewport.height) + 12)
      : 0;
  const floatingBottomValue = viewport.isKeyboardOpen
    ? `${visualKeyboardGap}px`
    : 'max(0.75rem, env(safe-area-inset-bottom))';
  const promptTopValue =
    viewport.offsetTop > 0
      ? `${viewport.offsetTop + 56}px`
      : 'calc(3.5rem + env(safe-area-inset-top))';

  return (
    <main className="relative w-full h-full overflow-hidden">
      <CentredEditor
        ref={editorRef}
        entryId={activeEntry.id}
        value={activeEntry.content}
        onChange={handleEditorChange}
        onUserActivity={handleUserActivity}
        theme={settings.theme}
        baseFontSize={settings.baseFontSize}
        cursorColor={settings.cursorColor}
        cursorWidth={settings.cursorWidth}
        caretBlink={settings.caretBlink}
        smoothMotion={settings.smoothMotion}
        typography={settings.typography}
        layout={settings.layout}
        focus={settings.focus}
        isOverlayOpen={activeOverlay !== null}
        isZenFocus={isZenFocus}
        searchHighlight={editorSearchHighlight}
        caretJumpRequest={caretJumpRequest}
      />

      {!isZenFocus && (
        <EditorChrome
          entryId={activeEntry.id}
          entryTitle={activeEntry.title}
          dateKey={activeEntry.dateKey}
          entryKind={activeEntry.kind}
          wordCount={activeEntry.wordCount}
          saveStatus={saveStatus}
          saveError={saveError}
          isTypingDimmed={isTypingDimmed && activeOverlay === null}
          renameSignal={renameSignal}
          showInstallApp={pwa.isInstallSupported && !pwa.isInstalled}
          onInstallApp={handleInstallAppClick}
          onOpenEntries={handleOpenEntriesDrawer}
          onOpenTodayDaily={() => void handleOpenTodayDaily()}
          onNewDailyEntry={() => void handleCreateDailyEntry()}
          onNewIndependentEntry={() => void handleCreateIndependentEntry()}
          onRenameCurrentEntry={(nextTitle) => void handleRenameEntry(activeEntry.id, nextTitle)}
          onRetrySave={handleRetrySave}
          onOpenInsights={() => openInsights('overview')}
          onOpenSettings={() => openSettings('appearance')}
          onOpenCommandPalette={() => setActiveOverlay('command')}
          onRefocusEditor={() => window.requestAnimationFrame(() => editorRef.current?.focus())}
        />
      )}

      {isZenFocus && activeOverlay === null && (
        <button
          type="button"
          onClick={toggleZenFocus}
          aria-label="Exit pure focus mode"
          className="meridian-touch-only fixed z-30 items-center px-3 py-2 text-xs rounded-md opacity-35 active:opacity-95 transition-opacity"
          style={{
            top:
              viewport.offsetTop > 0
                ? `${viewport.offsetTop + 10}px`
                : 'max(0.625rem, env(safe-area-inset-top))',
            right: 'max(0.75rem, env(safe-area-inset-right))',
            color: 'var(--text-secondary)',
          }}
        >
          Exit focus
        </button>
      )}

      {/* Optional writing prompt reference whisper (never alters saved content) */}
      {!isZenFocus && activePrompt && activeOverlay === null && !viewport.isKeyboardOpen && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 z-20 max-w-lg w-[calc(100%-2.5rem)] pointer-events-none transition-opacity duration-300 ${
            isTypingDimmed ? 'opacity-20 hover:opacity-100' : 'opacity-80 hover:opacity-100'
          }`}
          style={{ top: promptTopValue }}
        >
          <div
            className="pointer-events-auto flex items-start justify-between gap-3 px-4 py-2.5 rounded-md text-xs"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            <div className="min-w-0">
              <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {activePrompt.category}
              </span>
              <p className="mt-0.5 leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                {activePrompt.text}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setActivePrompt(null);
                window.requestAnimationFrame(() => editorRef.current?.focus());
              }}
              aria-label="Dismiss prompt"
              title="Dismiss prompt"
              className="inline-flex items-center justify-center min-w-8 min-h-8 -mr-1.5 -mt-1 shrink-0 opacity-60 hover:opacity-100 transition-opacity rounded-sm"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.7} />
            </button>
          </div>
        </div>
      )}

      {/* Temporary unobtrusive search match navigator */}
      {!isZenFocus && editorSearchHighlight && activeOverlay === null && (
        <div
          className={`fixed left-3 sm:left-8 z-30 inline-flex items-center gap-1.5 sm:gap-2 px-3 py-1 rounded-md text-xs transition-opacity duration-200 ${
            viewport.isKeyboardOpen ? 'max-w-[calc(100vw-1.5rem)]' : 'max-w-[calc(100vw-7rem)]'
          }`}
          style={{
            bottom: floatingBottomValue,
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--text-secondary)',
          }}
        >
          <span className="tabular-nums whitespace-nowrap">
            {activeMatchIndex + 1} of {activeSearchMatches.length}
          </span>
          <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
            ·
          </span>
          <span
            className="truncate max-w-[84px] sm:max-w-[110px]"
            style={{ color: 'var(--text-primary)' }}
          >
            &ldquo;{searchSession?.query}&rdquo;
          </span>

          {activeSearchMatches.length > 1 && (
            <div className="inline-flex items-center gap-0.5 ml-0.5">
              <button
                type="button"
                onClick={() => stepSearchMatch(-1)}
                title="Previous match (Shift+F3)"
                aria-label="Previous match"
                className="inline-flex items-center justify-center min-w-8 min-h-8 opacity-75 hover:opacity-100 transition-opacity rounded-sm"
              >
                <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.7} />
              </button>
              <button
                type="button"
                onClick={() => stepSearchMatch(1)}
                title="Next match (F3)"
                aria-label="Next match"
                className="inline-flex items-center justify-center min-w-8 min-h-8 opacity-75 hover:opacity-100 transition-opacity rounded-sm"
              >
                <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.7} />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={dismissSearchHighlight}
            title="Clear highlights (Esc)"
            aria-label="Clear search highlights"
            className="inline-flex items-center justify-center min-w-8 min-h-8 -mr-1.5 opacity-60 hover:opacity-100 transition-opacity rounded-sm"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {/* Quiet transient feedback or dismissible action error */}
      {!isZenFocus && actionError && activeOverlay === null && (
        <div
          role="alert"
          className="fixed left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs max-w-[calc(100vw-2rem)]"
          style={{
            bottom: floatingBottomValue,
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#EF4444',
          }}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.7} />
          <span className="truncate">{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Dismiss error notice"
            className="inline-flex items-center justify-center min-w-7 min-h-7 -mr-1 opacity-75 hover:opacity-100 rounded-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {!actionError && feedbackNotice && activeOverlay === null && !editorSearchHighlight && (
        <div
          className={`fixed z-20 pointer-events-none text-xs transition-opacity duration-200 ${
            isZenFocus ? 'left-1/2 -translate-x-1/2 text-center' : 'left-4 sm:left-8'
          }`}
          style={{
            bottom: viewport.isKeyboardOpen
              ? `${visualKeyboardGap + 4}px`
              : 'max(1rem, env(safe-area-inset-bottom))',
            color: 'var(--text-muted)',
          }}
        >
          {feedbackNotice}
        </div>
      )}

      {!isOnline &&
        !isZenFocus &&
        activeOverlay === null &&
        !editorSearchHighlight &&
        !actionError &&
        !feedbackNotice &&
        !viewport.isKeyboardOpen && <OfflineIndicator bottomValue={floatingBottomValue} />}

      <div role="status" aria-live="polite" className="sr-only">
        {combinedStorageError ?? liveAnnouncement}
      </div>

      <EntriesDrawer
        isOpen={activeOverlay === 'entries'}
        entries={entries}
        activeEntry={activeEntry}
        cursorColor={settings.cursorColor}
        storageError={saveError}
        onSelectEntry={(entry) => void switchToEntry(entry)}
        onOpenTodayDaily={() => void handleOpenTodayDaily()}
        onCreateDaily={(dateKey) => void handleCreateDailyEntry(dateKey)}
        onCreateIndependent={() => void handleCreateIndependentEntry()}
        onRenameEntry={(id, nextTitle) => void handleRenameEntry(id, nextTitle)}
        onDeleteEntry={(id) => void handleDeleteEntry(id)}
        onExportSingleEntry={(entry, format) => void handleExportSingleEntry(entry, format)}
        onRetrySave={handleRetrySave}
        onClose={closeOverlaysAndRefocus}
      />

      <SettingsModal
        isOpen={activeOverlay === 'settings'}
        initialTab={settingsTab}
        settings={settings}
        entries={allMergedEntries}
        snapshots={backupSnapshots}
        storageUsage={storageUsage}
        onUpdateSettings={handleUpdateSettings}
        onExportEntries={handleExportEntries}
        onImportEntries={handleImportEntries}
        onCreateBackupNow={handleCreateBackupNow}
        onVerifySnapshot={handleVerifySnapshot}
        onRestoreSnapshot={handleRestoreSnapshot}
        onDeleteSnapshot={handleDeleteSnapshot}
        onOpenWelcomeGuide={() => {
          markOnboardingSeen();
          setActiveOverlay('welcome');
        }}
        cloudUser={cloudUser}
        cloudSyncStatus={cloudSyncStatus}
        cloudSyncError={cloudSyncError}
        lastCloudSyncedAt={lastCloudSyncedAt}
        syncBackendKind={syncBackendKind}
        customSyncEndpoint={customSyncEndpoint}
        onCreateSyncAccount={createSyncAccount}
        onSignInSyncAccount={signInSyncAccount}
        onSignOutSyncAccount={signOutSyncAccount}
        onSyncNow={syncNow}
        onSaveCustomSyncEndpoint={updateCustomSyncEndpoint}
        isAppInstalled={pwa.isInstalled}
        canInstallApp={pwa.isInstallSupported}
        onInstallApp={handleInstallAppClick}
        onClose={closeOverlaysAndRefocus}
      />

      <WelcomeGuideModal
        isOpen={activeOverlay === 'welcome'}
        cursorColor={settings.cursorColor}
        onStartWriting={() => {
          markOnboardingSeen();
          setActiveOverlay(null);
        }}
        onOpenAppearance={() => {
          markOnboardingSeen();
          openSettings('appearance');
        }}
        onOpenDataSettings={() => {
          markOnboardingSeen();
          openSettings('data');
        }}
      />

      <CommandPalette
        isOpen={activeOverlay === 'command'}
        entries={allMergedEntries}
        activeEntryId={activeEntry.id}
        cursorColor={settings.cursorColor}
        actions={commandActions}
        onSelectSearchResult={(entry, query, matchStart, matchEnd) =>
          void handleSelectSearchResult(entry, query, matchStart, matchEnd)
        }
        onOpenEntry={(entry) => void switchToEntry(entry)}
        onCreateDailyForDate={(dateKey) => void handleCreateDailyEntry(dateKey)}
        onClose={closeOverlaysAndRefocus}
      />

      <InsightsModal
        isOpen={activeOverlay === 'insights'}
        initialTab={insightsTab}
        initialReflectionPeriod={insightsReflectionPeriod}
        entries={allMergedEntries}
        goal={settings.goal}
        cursorColor={settings.cursorColor}
        theme={settings.theme}
        onUpdateGoal={handleUpdateGoal}
        onOpenEntry={(entry) => void switchToEntry(entry)}
        onCreateDailyForDate={(dateKey) => void handleCreateDailyEntry(dateKey)}
        onStartWritingFromPrompt={(prompt, kind) =>
          void handleStartWritingFromPrompt(prompt, kind)
        }
        onClose={closeOverlaysAndRefocus}
      />

      <PWAInstallModal
        isOpen={activeOverlay === 'install'}
        cursorColor={settings.cursorColor}
        isInstallable={pwa.isInstallable}
        isIOS={pwa.isIOS}
        onTriggerNativeInstall={pwa.install}
        onClose={closeOverlaysAndRefocus}
      />
    </main>
  );
}
