import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, Download, RotateCcw, Smartphone, Trash2, Upload } from 'lucide-react';
import { CloudSyncUser } from '../../storage/cloudSync';
import { BulkApplyMode, StorageUsageEstimate } from '../../storage/journalStorage';
import {
  BackupConfig,
  EditorSettings,
  JournalEntry,
  LocalBackupSnapshot,
} from '../../types/journal';
import { formatDateHeadingLabel, formatShortTimestamp, getLocalDateKey, getPreviousDateKey } from '../../utils/date';
import { getEntryDisplayTitle } from '../../utils/entryDisplay';
import {
  ExportFormat,
  ExportScope,
  filterEntriesForExport,
} from '../../utils/journalExport';
import { ImportValidationResult, parseAndValidateImportJson } from '../../utils/journalImport';

interface DataManagementPanelProps {
  entries: JournalEntry[];
  settings: EditorSettings;
  snapshots: LocalBackupSnapshot[];
  storageUsage: StorageUsageEstimate;
  cursorColor: string;
  cloudUser?: CloudSyncUser | null;
  isAppInstalled?: boolean;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  onOpenAccountSync?: () => void;
  onUpdateBackupConfig: (patch: Partial<BackupConfig>) => void;
  onExportEntries: (entriesToExport: JournalEntry[], format: ExportFormat) => Promise<void>;
  onImportEntries: (
    incomingEntries: JournalEntry[],
    mode: BulkApplyMode,
    importedSettings: EditorSettings | null
  ) => Promise<void>;
  onCreateBackupNow: () => Promise<void>;
  onVerifySnapshot: (
    snapshot: LocalBackupSnapshot
  ) => Promise<{ valid: boolean; reason?: string }>;
  onRestoreSnapshot: (
    snapshot: LocalBackupSnapshot,
    mode: 'replace' | 'merge-keep-newer'
  ) => Promise<void>;
  onDeleteSnapshot: (id: string) => Promise<void>;
}

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return 'Unavailable';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const DataManagementPanel: React.FC<DataManagementPanelProps> = ({
  entries,
  settings,
  snapshots,
  storageUsage,
  cursorColor,
  cloudUser = null,
  isAppInstalled = false,
  canInstallApp = false,
  onInstallApp,
  onOpenAccountSync,
  onUpdateBackupConfig,
  onExportEntries,
  onImportEntries,
  onCreateBackupNow,
  onVerifySnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
}) => {
  const todayKey = getLocalDateKey();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Export state
  const [exportScope, setExportScope] = useState<Exclude<ExportScope, 'single'>>('all');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('json');
  const [rangeStart, setRangeStart] = useState<string>(() => getPreviousDateKey(todayKey, 30));
  const [rangeEnd, setRangeEnd] = useState<string>(todayKey);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  // Import state
  const [importPreview, setImportPreview] = useState<ImportValidationResult | null>(null);
  const [importFileName, setImportFileName] = useState<string>('');
  const [importMode, setImportMode] = useState<BulkApplyMode>('merge-keep-newer');
  const [applyImportedSettings, setApplyImportedSettings] = useState<boolean>(false);
  const [confirmReplaceImport, setConfirmReplaceImport] = useState<boolean>(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  // Backup state
  const [isCreatingBackup, setIsCreatingBackup] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [backupNoticeIsError, setBackupNoticeIsError] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<{
    snapshot: LocalBackupSnapshot;
    newerCurrentCount: number;
  } | null>(null);
  const [confirmDeleteBackupId, setConfirmDeleteBackupId] = useState<string | null>(null);

  const countableEntries = useMemo(
    () => filterEntriesForExport(entries, 'all'),
    [entries]
  );

  const entriesToExport = useMemo(
    () =>
      filterEntriesForExport(entries, exportScope, {
        selectedIds,
        startDateKey: rangeStart,
        endDateKey: rangeEnd,
      }),
    [entries, exportScope, selectedIds, rangeStart, rangeEnd]
  );

  const handleToggleSelectEntry = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleRunExport = async () => {
    if (entriesToExport.length === 0 || isExporting) return;
    setIsExporting(true);
    setExportMessage(null);
    try {
      await onExportEntries(entriesToExport, exportFormat);
      setExportMessage(
        `Exported ${entriesToExport.length} ${
          entriesToExport.length === 1 ? 'entry' : 'entries'
        }.`
      );
    } catch (err) {
      setExportMessage(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handlePickImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportNotice(null);
    setConfirmReplaceImport(false);
    setImportMode('merge-keep-newer');
    setApplyImportedSettings(false);
    setImportFileName(file.name);

    try {
      const text = await file.text();
      const validation = await parseAndValidateImportJson(text, countableEntries);
      setImportPreview(validation);
    } catch {
      setImportPreview({
        ok: false,
        error: 'Could not read the selected file. Existing journal data is untouched.',
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || !importPreview.ok || isImporting) return;
    if (importMode === 'replace' && !confirmReplaceImport) {
      setConfirmReplaceImport(true);
      return;
    }

    setIsImporting(true);
    setImportNotice(null);
    try {
      await onImportEntries(
        importPreview.validEntries,
        importMode,
        applyImportedSettings ? importPreview.importedSettings : null
      );
      setImportNotice(
        importMode === 'replace'
          ? `Replaced journal with ${importPreview.validEntries.length} imported entries.`
          : `Imported ${importPreview.validEntries.length} entries (${importPreview.newEntriesCount} new).`
      );
      setImportPreview(null);
      setConfirmReplaceImport(false);
    } catch (err) {
      setImportNotice(
        err instanceof Error ? err.message : 'Import failed. Existing journal data is untouched.'
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleInitiateRestore = async (snapshot: LocalBackupSnapshot) => {
    setBackupNotice(null);
    setBackupNoticeIsError(false);
    try {
      const check = await onVerifySnapshot(snapshot);
      if (!check.valid) {
        setBackupNoticeIsError(true);
        setBackupNotice(check.reason ?? 'Backup integrity check failed.');
        return;
      }

      const snapMap = new Map(snapshot.entries.map((e) => [e.id, e]));
      let newerCurrentCount = 0;
      for (const current of countableEntries) {
        const inSnap = snapMap.get(current.id);
        if (!inSnap || current.updatedAt > inSnap.updatedAt) {
          newerCurrentCount += 1;
        }
      }

      setConfirmDeleteBackupId(null);
      setRestoreCandidate({ snapshot, newerCurrentCount });
    } catch (err) {
      setBackupNoticeIsError(true);
      setBackupNotice(
        err instanceof Error ? err.message : 'Could not verify the selected backup snapshot.'
      );
    }
  };

  const latestBackup = snapshots[0];

  const reasonLabel = (reason: LocalBackupSnapshot['reason']) => {
    if (reason === 'auto') return 'Auto';
    if (reason === 'manual') return 'Manual';
    if (reason === 'pre-restore') return 'Before restore';
    return 'Before import';
  };

  return (
    <div className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
      {/* Storage & Local Backup Overview */}
      <section className="py-5 space-y-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="flex items-baseline justify-between gap-4 flex-wrap">
          <h3 className="text-sm font-medium">Local storage & backups</h3>
          {storageUsage.supported && (
            <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {formatBytes(storageUsage.usageBytes)} used
              {storageUsage.quotaBytes ? ` of ${formatBytes(storageUsage.quotaBytes)}` : ''}
            </span>
          )}
        </div>

        <div className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>
          {latestBackup
            ? `Most recent local backup: ${formatShortTimestamp(latestBackup.createdAt, todayKey)} · ${latestBackup.entryCount} entries`
            : 'No local backups created yet.'}
        </div>

        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          {cloudUser ? (
            <>
              Entries are stored locally in this browser and synced with your encrypted vault ({cloudUser.email || cloudUser.displayName}).{' '}
              {onOpenAccountSync && (
                <button
                  type="button"
                  onClick={onOpenAccountSync}
                  className="underline underline-offset-4"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Manage sync
                </button>
              )}
            </>
          ) : (
            <>
              Journal entries and local backups stay in this browser on your device.{' '}
              {onOpenAccountSync && (
                <>
                  <button
                    type="button"
                    onClick={onOpenAccountSync}
                    className="underline underline-offset-4"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Connect encrypted cloud sync
                  </button>{' '}
                  to sync entries and settings across devices, or export a JSON backup regularly.
                </>
              )}
            </>
          )}
        </p>

        {(isAppInstalled || (canInstallApp && onInstallApp)) && (
          <div className="pt-1 flex items-center justify-between gap-3 flex-wrap">
            {isAppInstalled ? (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Installed as an offline-ready app on this device.
              </span>
            ) : (
              <>
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Add Meridian to your home screen for offline mobile access.
                </span>
                <button
                  type="button"
                  onClick={onInstallApp}
                  className="inline-flex items-center gap-1.5 min-h-10 px-3 py-1.5 text-xs rounded-md whitespace-nowrap transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  <Smartphone className="w-3.5 h-3.5" strokeWidth={1.6} />
                  Install app
                </button>
              </>
            )}
          </div>
        )}
      </section>

      {/* Export Journal */}
      <section className="py-5 space-y-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <div>
          <h3 className="text-sm font-medium">Export journal</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Multiple entries in Markdown, text, or HTML are packaged cleanly into a ZIP archive.
          </p>
        </div>

        <div className="space-y-3">
          {/* Scope */}
          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { id: 'all', label: 'Entire journal' },
                { id: 'date-range', label: 'Date range' },
                { id: 'selected', label: 'Select entries' },
              ] as const
            ).map((opt) => {
              const active = exportScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setExportScope(opt.id);
                    setExportMessage(null);
                  }}
                  className="px-2.5 py-1.5 text-xs rounded-sm whitespace-nowrap transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                    border: active
                      ? '1px solid var(--border-strong)'
                      : '1px solid var(--border-hairline)',
                    color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {exportScope === 'date-range' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="text-xs space-y-1 block">
                <span style={{ color: 'var(--text-muted)' }}>From</span>
                <input
                  type="date"
                  value={rangeStart}
                  onChange={(e) => setRangeStart(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-sm tabular-nums outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
              <label className="text-xs space-y-1 block">
                <span style={{ color: 'var(--text-muted)' }}>To</span>
                <input
                  type="date"
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-sm tabular-nums outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                />
              </label>
            </div>
          )}

          {exportScope === 'selected' && (
            <div
              className="rounded-md border overflow-hidden"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              <div
                className="px-3 py-2 flex items-center justify-between text-xs border-b"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <span style={{ color: 'var(--text-secondary)' }}>
                  {selectedIds.size} of {countableEntries.length} selected
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set(countableEntries.map((e) => e.id)))}
                    className="hover:underline"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="hover:underline"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="max-h-40 overflow-y-auto meridian-scroll divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                {countableEntries.length === 0 ? (
                  <p className="px-3 py-4 text-xs text-center" style={{ color: 'var(--text-muted)' }}>
                    No saved entries available to export.
                  </p>
                ) : (
                  countableEntries.map((entry) => {
                    const checked = selectedIds.has(entry.id);
                    return (
                      <label
                        key={entry.id}
                        className="px-3 py-2 flex items-center justify-between gap-3 text-xs cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleSelectEntry(entry.id)}
                            style={{ accentColor: cursorColor }}
                          />
                          <span className="truncate">
                            {getEntryDisplayTitle(entry, todayKey)}
                          </span>
                        </span>
                        <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                          {entry.kind === 'daily' ? 'Daily' : 'Note'} · {entry.wordCount}w
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Format selector */}
          <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'json', label: 'JSON backup' },
                  { id: 'markdown', label: 'Markdown' },
                  { id: 'text', label: 'Plain text' },
                  { id: 'html', label: 'HTML' },
                ] as const
              ).map((fmt) => {
                const active = exportFormat === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setExportFormat(fmt.id)}
                    className="px-2.5 py-1.5 text-xs rounded-sm whitespace-nowrap transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                      border: active
                        ? '1px solid var(--border-strong)'
                        : '1px solid var(--border-hairline)',
                      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {fmt.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={entriesToExport.length === 0 || isExporting}
              onClick={() => void handleRunExport()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap disabled:opacity-40 transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--text-primary)',
                color: 'var(--bg-canvas)',
              }}
            >
              <Download className="w-3.5 h-3.5" strokeWidth={1.7} />
              {isExporting
                ? 'Preparing export…'
                : `Export ${entriesToExport.length} ${
                    entriesToExport.length === 1 ? 'entry' : 'entries'
                  }`}
            </button>
          </div>

          {exportMessage && (
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {exportMessage}
            </p>
          )}
          {countableEntries.length === 0 && (
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Write and save at least one entry to enable exporting.
            </p>
          )}
        </div>
      </section>

      {/* Import JSON Backup */}
      <section className="py-5 space-y-3" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h3 className="text-sm font-medium">Import backup</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Restore or merge from a previously exported JSON backup.
            </p>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handlePickImportFile(e)}
            className="sr-only"
            aria-label="Choose JSON backup file"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md whitespace-nowrap transition-colors"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <Upload className="w-3.5 h-3.5" strokeWidth={1.6} />
            Choose JSON file
          </button>
        </div>

        {importPreview && !importPreview.ok && (
          <div
            className="p-3 rounded-md text-xs space-y-2"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#EF4444',
            }}
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" strokeWidth={1.7} />
              <p>{importPreview.error}</p>
            </div>
            <button
              type="button"
              onClick={() => setImportPreview(null)}
              className="underline text-xs"
              style={{ color: 'var(--text-secondary)' }}
            >
              Dismiss
            </button>
          </div>
        )}

        {importPreview && importPreview.ok && (
          <div
            className="p-4 rounded-md space-y-3 text-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium truncate">{importFileName}</span>
              <span style={{ color: 'var(--text-muted)' }}>
                {importPreview.checksumVerified === 'verified'
                  ? 'Checksum verified'
                  : 'Valid structure'}
              </span>
            </div>

            <div className="space-y-1 tabular-nums" style={{ color: 'var(--text-secondary)' }}>
              <div>
                {importPreview.validEntries.length} entries ({importPreview.dailyCount} daily ·{' '}
                {importPreview.independentCount} independent) ·{' '}
                {importPreview.totalWords.toLocaleString()} words
              </div>
              <div>
                {importPreview.newEntriesCount} new · {importPreview.duplicateIdsCount} matching IDs
                {importPreview.duplicateIdsCount > 0 &&
                  ` (${importPreview.incomingNewerCount} newer in file, ${importPreview.existingNewerCount} newer locally, ${importPreview.identicalCount} identical)`}
              </div>
              {importPreview.internalDuplicatesCount > 0 && (
                <div style={{ color: 'var(--text-muted)' }}>
                  {importPreview.internalDuplicatesCount} duplicate IDs inside file deduplicated safely.
                </div>
              )}
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="import-mode"
                  checked={importMode === 'merge-keep-newer'}
                  onChange={() => {
                    setImportMode('merge-keep-newer');
                    setConfirmReplaceImport(false);
                  }}
                  className="mt-0.5"
                  style={{ accentColor: cursorColor }}
                />
                <span>
                  <span className="font-medium block">Merge and keep newer edits</span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    Adds new entries and updates duplicates only if the imported version is newer.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="import-mode"
                  checked={importMode === 'merge-skip-existing'}
                  onChange={() => {
                    setImportMode('merge-skip-existing');
                    setConfirmReplaceImport(false);
                  }}
                  className="mt-0.5"
                  style={{ accentColor: cursorColor }}
                />
                <span>
                  <span className="font-medium block">Add new entries only</span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    Skips every entry ID that already exists in your journal.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="import-mode"
                  checked={importMode === 'replace'}
                  onChange={() => {
                    setImportMode('replace');
                    setConfirmReplaceImport(false);
                  }}
                  className="mt-0.5"
                  style={{ accentColor: cursorColor }}
                />
                <span>
                  <span className="font-medium block">Replace current journal</span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    Saves an automatic safety snapshot first, then replaces all entries with this file.
                  </span>
                </span>
              </label>
            </div>

            {importPreview.importedSettings && (
              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyImportedSettings}
                  onChange={(e) => setApplyImportedSettings(e.target.checked)}
                  style={{ accentColor: cursorColor }}
                />
                <span style={{ color: 'var(--text-secondary)' }}>
                  Also restore appearance & goal settings from backup
                </span>
              </label>
            )}

            {confirmReplaceImport && importMode === 'replace' && (
              <p className="text-red-500">
                Confirm replacing all {countableEntries.length} current entries with this backup?
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setImportPreview(null);
                  setConfirmReplaceImport(false);
                }}
                className="px-2 py-1.5"
                style={{ color: 'var(--text-muted)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isImporting}
                onClick={() => void handleConfirmImport()}
                className="px-3.5 py-1.5 rounded-md font-medium whitespace-nowrap"
                style={{
                  backgroundColor:
                    importMode === 'replace' && confirmReplaceImport
                      ? '#EF4444'
                      : 'var(--text-primary)',
                  color:
                    importMode === 'replace' && confirmReplaceImport
                      ? '#FFFFFF'
                      : 'var(--bg-canvas)',
                }}
              >
                {isImporting
                  ? 'Importing…'
                  : importMode === 'replace'
                    ? confirmReplaceImport
                      ? 'Confirm replace journal'
                      : 'Replace journal…'
                    : 'Import entries'}
              </button>
            </div>
          </div>
        )}

        {importNotice && (
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {importNotice}
          </p>
        )}
      </section>

      {/* Automatic Local Backups & Snapshot History */}
      <section className="py-5 space-y-4" style={{ borderColor: 'var(--border-hairline)' }}>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h3 className="text-sm font-medium">Automatic local backups</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Stored in a separate local backup store without interrupting writing.
            </p>
          </div>

          <button
            type="button"
            disabled={isCreatingBackup}
            onClick={async () => {
              setIsCreatingBackup(true);
              setBackupNotice(null);
              setBackupNoticeIsError(false);
              try {
                await onCreateBackupNow();
                setBackupNotice('Local backup snapshot saved.');
              } catch (err) {
                setBackupNoticeIsError(true);
                setBackupNotice(
                  err instanceof Error ? err.message : 'Unable to create local backup.'
                );
              } finally {
                setIsCreatingBackup(false);
              }
            }}
            className="px-3 py-1.5 text-xs rounded-md whitespace-nowrap transition-colors"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {isCreatingBackup ? 'Saving backup…' : 'Create backup now'}
          </button>
        </div>

        <div className="space-y-3 text-xs">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <span>Enable automatic periodic snapshots</span>
            <input
              type="checkbox"
              checked={settings.backupConfig.autoBackupEnabled}
              onChange={(e) =>
                onUpdateBackupConfig({ autoBackupEnabled: e.target.checked })
              }
              className="w-4 h-4 cursor-pointer"
              style={{ accentColor: cursorColor }}
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span style={{ color: 'var(--text-muted)' }}>Frequency</span>
              <select
                value={settings.backupConfig.intervalMinutes}
                disabled={!settings.backupConfig.autoBackupEnabled}
                onChange={(e) =>
                  onUpdateBackupConfig({ intervalMinutes: Number(e.target.value) })
                }
                className="w-full px-2.5 py-1.5 rounded-sm outline-none disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value={15}>Every 15 minutes</option>
                <option value={30}>Every 30 minutes</option>
                <option value={60}>Every hour</option>
                <option value={180}>Every 3 hours</option>
              </select>
            </label>

            <label className="space-y-1 block">
              <span style={{ color: 'var(--text-muted)' }}>Backup history limit</span>
              <select
                value={settings.backupConfig.maxSnapshots}
                onChange={(e) =>
                  onUpdateBackupConfig({ maxSnapshots: Number(e.target.value) })
                }
                className="w-full px-2.5 py-1.5 rounded-sm outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value={5}>Keep last 5</option>
                <option value={10}>Keep last 10</option>
                <option value={20}>Keep last 20</option>
              </select>
            </label>
          </div>
        </div>

        {backupNotice && (
          <div
            className="flex items-start gap-2 text-xs"
            style={{ color: backupNoticeIsError ? '#EF4444' : 'var(--text-secondary)' }}
          >
            {backupNoticeIsError && (
              <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" strokeWidth={1.7} />
            )}
            <p>{backupNotice}</p>
          </div>
        )}

        {restoreCandidate && (
          <div
            className="p-3.5 rounded-md space-y-2.5 text-xs"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
            }}
          >
            <div className="font-medium">
              Restore snapshot from {formatShortTimestamp(restoreCandidate.snapshot.createdAt, todayKey)}?
            </div>
            <p style={{ color: 'var(--text-secondary)' }}>
              {restoreCandidate.snapshot.entryCount} entries ·{' '}
              {restoreCandidate.snapshot.totalWords.toLocaleString()} words (checksum verified).
              {restoreCandidate.newerCurrentCount > 0 &&
                ` ${restoreCandidate.newerCurrentCount} ${
                  restoreCandidate.newerCurrentCount === 1 ? 'entry has' : 'entries have'
                } newer edits in your current journal.`}
            </p>
            <div className="flex items-center gap-2 flex-wrap pt-1">
              <button
                type="button"
                disabled={isRestoring}
                onClick={async () => {
                  const target = restoreCandidate.snapshot;
                  setIsRestoring(true);
                  setBackupNotice(null);
                  setBackupNoticeIsError(false);
                  try {
                    await onRestoreSnapshot(target, 'replace');
                    setRestoreCandidate(null);
                    setBackupNotice('Backup restored cleanly (safety snapshot created first).');
                  } catch (err) {
                    setBackupNoticeIsError(true);
                    setBackupNotice(
                      err instanceof Error
                        ? err.message
                        : 'Could not restore backup. Existing journal data is untouched.'
                    );
                  } finally {
                    setIsRestoring(false);
                  }
                }}
                className="px-3 py-1.5 rounded-md font-medium whitespace-nowrap disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--text-primary)',
                  color: 'var(--bg-canvas)',
                }}
              >
                {isRestoring ? 'Restoring…' : 'Restore snapshot'}
              </button>

              {restoreCandidate.newerCurrentCount > 0 && (
                <button
                  type="button"
                  disabled={isRestoring}
                  onClick={async () => {
                    const target = restoreCandidate.snapshot;
                    setIsRestoring(true);
                    setBackupNotice(null);
                    setBackupNoticeIsError(false);
                    try {
                      await onRestoreSnapshot(target, 'merge-keep-newer');
                      setRestoreCandidate(null);
                      setBackupNotice('Restored missing entries while keeping newer edits.');
                    } catch (err) {
                      setBackupNoticeIsError(true);
                      setBackupNotice(
                        err instanceof Error
                          ? err.message
                          : 'Could not restore backup. Existing journal data is untouched.'
                      );
                    } finally {
                      setIsRestoring(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-md whitespace-nowrap disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--text-primary)',
                  }}
                >
                  Restore missing & older only
                </button>
              )}

              <button
                type="button"
                disabled={isRestoring}
                onClick={() => setRestoreCandidate(null)}
                className="px-2 py-1.5 disabled:opacity-40"
                style={{ color: 'var(--text-muted)' }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Snapshot list */}
        <div className="space-y-1.5">
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Available snapshots ({snapshots.length})
          </div>
          {snapshots.length === 0 ? (
            <p className="text-xs py-2" style={{ color: 'var(--text-muted)' }}>
              No snapshots stored yet. Use “Create backup now” or keep writing with auto-backups enabled.
            </p>
          ) : (
            <ul
              className="divide-y border rounded-md max-h-48 overflow-y-auto meridian-scroll"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {snapshots.map((snap) => {
                const confirmingDelete = confirmDeleteBackupId === snap.id;
                return (
                  <li
                    key={snap.id}
                    className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate tabular-nums">
                        {formatDateHeadingLabel(
                          getLocalDateKey(new Date(snap.createdAt)),
                          todayKey
                        )}{' '}
                        · {formatShortTimestamp(snap.createdAt, todayKey).split(', ').pop()}
                      </div>
                      <div className="tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {reasonLabel(snap.reason)} · {snap.entryCount}{' '}
                        {snap.entryCount === 1 ? 'entry' : 'entries'} ·{' '}
                        {snap.totalWords.toLocaleString()} words
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {confirmingDelete ? (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              setConfirmDeleteBackupId(null);
                              setBackupNotice(null);
                              setBackupNoticeIsError(false);
                              try {
                                await onDeleteSnapshot(snap.id);
                              } catch (err) {
                                setBackupNoticeIsError(true);
                                setBackupNotice(
                                  err instanceof Error
                                    ? err.message
                                    : 'Unable to delete local backup snapshot.'
                                );
                              }
                            }}
                            className="px-2 py-1 text-red-500 font-medium hover:underline"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBackupId(null)}
                            className="px-1.5 py-1"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleInitiateRestore(snap)}
                            title="Verify and restore this backup"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm hover:underline"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <RotateCcw className="w-3 h-3" strokeWidth={1.6} />
                            Restore
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBackupId(snap.id)}
                            aria-label="Delete backup snapshot"
                            title="Delete backup"
                            className="inline-flex items-center justify-center min-w-9 min-h-9 rounded-sm opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/5 transition-all"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                          </button>
                        </>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};
