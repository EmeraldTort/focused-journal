import React, { useEffect, useRef, useState } from 'react';
import { HelpCircle, Smartphone, X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { BulkApplyMode, StorageUsageEstimate } from '../../storage/journalStorage';
import {
  BackupConfig,
  DEFAULT_SETTINGS,
  EditorSettings,
  JournalEntry,
  LocalBackupSnapshot,
} from '../../types/journal';
import {
  CloudSyncStatus,
  CloudSyncUser,
  SyncBackendKind,
} from '../../storage/cloudSync';
import { ExportFormat } from '../../utils/journalExport';
import { MeridianMark } from '../MeridianMark';
import { AccountSyncPanel } from './AccountSyncPanel';
import { AppearanceSettingsPanel } from './AppearanceSettingsPanel';
import { DataManagementPanel } from './DataManagementPanel';

export type SettingsTab = 'appearance' | 'data' | 'account';

interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: SettingsTab;
  settings: EditorSettings;
  entries: JournalEntry[];
  snapshots: LocalBackupSnapshot[];
  storageUsage: StorageUsageEstimate;
  onUpdateSettings: (patch: Partial<EditorSettings>) => void;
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
  onOpenWelcomeGuide?: () => void;
  cloudUser: CloudSyncUser | null;
  cloudSyncStatus: CloudSyncStatus;
  cloudSyncError: string | null;
  lastCloudSyncedAt: number | null;
  syncBackendKind: SyncBackendKind;
  customSyncEndpoint: string;
  onCreateSyncAccount: (
    handle: string,
    passphrase: string,
    options?: { rememberOnDevice?: boolean }
  ) => Promise<void>;
  onSignInSyncAccount: (
    handle: string,
    passphrase: string,
    options?: { rememberOnDevice?: boolean }
  ) => Promise<void>;
  onSignOutSyncAccount: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onSaveCustomSyncEndpoint: (
    url: string
  ) => Promise<{ backend: SyncBackendKind; error?: string }>;
  isAppInstalled?: boolean;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialTab = 'appearance',
  settings,
  entries,
  snapshots,
  storageUsage,
  onUpdateSettings,
  onExportEntries,
  onImportEntries,
  onCreateBackupNow,
  onVerifySnapshot,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onOpenWelcomeGuide,
  cloudUser,
  cloudSyncStatus,
  cloudSyncError,
  lastCloudSyncedAt,
  syncBackendKind,
  customSyncEndpoint,
  onCreateSyncAccount,
  onSignInSyncAccount,
  onSignOutSyncAccount,
  onSyncNow,
  onSaveCustomSyncEndpoint,
  isAppInstalled = false,
  canInstallApp = false,
  onInstallApp,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab);
  const [sessionSnapshot, setSessionSnapshot] = useState<EditorSettings | null>(null);
  const wasOpenRef = useRef<boolean>(false);
  const modalPanelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(isOpen, modalPanelRef);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setActiveTab(initialTab);
      setSessionSnapshot(settings);
    } else if (!isOpen) {
      setSessionSnapshot(null);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialTab, settings]);

  if (!isOpen) return null;

  const hasSessionChanges =
    sessionSnapshot !== null &&
    JSON.stringify({
      theme: settings.theme,
      cursorColor: settings.cursorColor,
      cursorWidth: settings.cursorWidth,
      baseFontSize: settings.baseFontSize,
      caretBlink: settings.caretBlink,
      dimChromeWhileTyping: settings.dimChromeWhileTyping,
      smoothMotion: settings.smoothMotion,
      typography: settings.typography,
      layout: settings.layout,
      focus: settings.focus,
    }) !==
      JSON.stringify({
        theme: sessionSnapshot.theme,
        cursorColor: sessionSnapshot.cursorColor,
        cursorWidth: sessionSnapshot.cursorWidth,
        baseFontSize: sessionSnapshot.baseFontSize,
        caretBlink: sessionSnapshot.caretBlink,
        dimChromeWhileTyping: sessionSnapshot.dimChromeWhileTyping,
        smoothMotion: sessionSnapshot.smoothMotion,
        typography: sessionSnapshot.typography,
        layout: sessionSnapshot.layout,
        focus: sessionSnapshot.focus,
      });

  const handleRevertSession = () => {
    if (!sessionSnapshot) return;
    onUpdateSettings({
      theme: sessionSnapshot.theme,
      cursorColor: sessionSnapshot.cursorColor,
      cursorWidth: sessionSnapshot.cursorWidth,
      baseFontSize: sessionSnapshot.baseFontSize,
      caretBlink: sessionSnapshot.caretBlink,
      dimChromeWhileTyping: sessionSnapshot.dimChromeWhileTyping,
      smoothMotion: sessionSnapshot.smoothMotion,
      typography: sessionSnapshot.typography,
      layout: sessionSnapshot.layout,
      focus: sessionSnapshot.focus,
    });
  };

  const handleResetAllAppearance = () => {
    onUpdateSettings({
      theme: DEFAULT_SETTINGS.theme,
      cursorColor: DEFAULT_SETTINGS.cursorColor,
      cursorWidth: DEFAULT_SETTINGS.cursorWidth,
      baseFontSize: DEFAULT_SETTINGS.baseFontSize,
      caretBlink: DEFAULT_SETTINGS.caretBlink,
      dimChromeWhileTyping: DEFAULT_SETTINGS.dimChromeWhileTyping,
      smoothMotion: DEFAULT_SETTINGS.smoothMotion,
      typography: { ...DEFAULT_SETTINGS.typography },
      layout: { ...DEFAULT_SETTINGS.layout },
      focus: { ...DEFAULT_SETTINGS.focus },
    });
  };

  const handleUpdateBackupConfig = (patch: Partial<BackupConfig>) => {
    onUpdateSettings({
      backupConfig: {
        ...settings.backupConfig,
        ...patch,
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6 meridian-modal-backdrop"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.45)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="meridian-settings-title"
    >
      <div
        ref={modalPanelRef}
        tabIndex={-1}
        className={`w-full ${
          activeTab === 'appearance' ? 'max-w-4xl' : 'max-w-xl'
        } max-h-[calc(100dvh-1.5rem)] sm:max-h-[88vh] flex flex-col rounded-lg overflow-hidden transition-[max-width] duration-150 meridian-palette-enter meridian-modal-surface`}
        style={{
          backgroundColor: 'var(--bg-elevated)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        <div
          className="px-5 sm:px-6 pt-4 sm:pt-5 pb-0 border-b shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center justify-between pb-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <MeridianMark size={18} cursorColor={settings.cursorColor} className="shrink-0" />
              <h2 id="meridian-settings-title" className="text-sm font-medium tracking-tight">
                Settings
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="inline-flex items-center justify-center min-h-10 min-w-10 -mr-2 opacity-60 hover:opacity-100 transition-opacity rounded-sm"
              style={{ color: 'var(--text-primary)' }}
            >
              <X className="w-4 h-4" strokeWidth={1.6} />
            </button>
          </div>

          <div role="tablist" aria-label="Settings sections" className="flex items-center gap-6 overflow-x-auto">
            {(
              [
                { id: 'appearance', label: 'Appearance' },
                { id: 'data', label: 'Data & backups' },
                { id: 'account', label: 'Account & sync' },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`meridian-settings-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`meridian-settings-panel-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className="pb-2.5 min-h-10 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                  style={{
                    color: selected ? 'var(--text-primary)' : 'var(--text-muted)',
                    borderBottom: selected
                      ? `1.5px solid ${settings.cursorColor}`
                      : '1.5px solid transparent',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div
          id={`meridian-settings-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`meridian-settings-tab-${activeTab}`}
          className="flex-1 overflow-y-auto meridian-scroll px-5 sm:px-6"
        >
          {activeTab === 'appearance' ? (
            <AppearanceSettingsPanel
              settings={settings}
              hasSessionChanges={hasSessionChanges}
              onUpdateSettings={onUpdateSettings}
              onRevertSession={handleRevertSession}
              onResetAll={handleResetAllAppearance}
            />
          ) : activeTab === 'data' ? (
            <DataManagementPanel
              entries={entries}
              settings={settings}
              snapshots={snapshots}
              storageUsage={storageUsage}
              cursorColor={settings.cursorColor}
              cloudUser={cloudUser}
              isAppInstalled={isAppInstalled}
              canInstallApp={canInstallApp}
              onInstallApp={onInstallApp}
              onOpenAccountSync={() => setActiveTab('account')}
              onUpdateBackupConfig={handleUpdateBackupConfig}
              onExportEntries={onExportEntries}
              onImportEntries={onImportEntries}
              onCreateBackupNow={onCreateBackupNow}
              onVerifySnapshot={onVerifySnapshot}
              onRestoreSnapshot={onRestoreSnapshot}
              onDeleteSnapshot={onDeleteSnapshot}
            />
          ) : (
            <AccountSyncPanel
              user={cloudUser}
              syncStatus={cloudSyncStatus}
              syncError={cloudSyncError}
              lastSyncedAt={lastCloudSyncedAt}
              entryCount={entries.filter((e) => e.content.length > 0 || Boolean(e.title?.trim())).length}
              cursorColor={settings.cursorColor}
              syncBackendKind={syncBackendKind}
              customSyncEndpoint={customSyncEndpoint}
              onCreateAccount={onCreateSyncAccount}
              onSignIn={onSignInSyncAccount}
              onSignOut={onSignOutSyncAccount}
              onSyncNow={onSyncNow}
              onSaveCustomEndpoint={onSaveCustomSyncEndpoint}
            />
          )}
        </div>

        <div
          className="px-5 sm:px-6 pt-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:py-3.5 flex items-center justify-between gap-4 border-t shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Changes apply live and save automatically
            </span>
            {onOpenWelcomeGuide && (
              <button
                type="button"
                onClick={onOpenWelcomeGuide}
                className="inline-flex items-center gap-1 text-xs hover:underline underline-offset-4 whitespace-nowrap"
                style={{ color: 'var(--text-secondary)' }}
              >
                <HelpCircle className="w-3.5 h-3.5" strokeWidth={1.6} />
                Writing guide
              </button>
            )}
            {canInstallApp && !isAppInstalled && onInstallApp && (
              <button
                type="button"
                onClick={onInstallApp}
                className="inline-flex items-center gap-1 text-xs hover:underline underline-offset-4 whitespace-nowrap"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Smartphone className="w-3.5 h-3.5" strokeWidth={1.6} />
                Install app
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'var(--text-primary)',
              color: 'var(--bg-canvas)',
            }}
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
