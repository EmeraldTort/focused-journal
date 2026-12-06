import React from 'react';
import {
  journalStorage,
  readAllRecoverySnapshots,
} from '../storage/journalStorage';
import { DEFAULT_SETTINGS, JournalEntry } from '../types/journal';
import { generateExportArtifact, triggerBrowserDownload } from '../utils/journalExport';
import { MeridianMark } from './MeridianMark';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
  exportState: string | null;
  isExporting: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
    exportState: null,
    isExporting: false,
  };

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'An unexpected interface error occurred.';
    return {
      hasError: true,
      errorMessage: message,
    };
  }

  private handleEmergencyExport = async () => {
    if (this.state.isExporting) return;
    this.setState({ isExporting: true, exportState: null });

    try {
      const merged = new Map<string, JournalEntry>();
      let settings = DEFAULT_SETTINGS;

      try {
        const [storedEntries, storedSettings] = await Promise.all([
          journalStorage.getAllEntries(),
          journalStorage.loadSettings(),
        ]);
        settings = storedSettings;
        for (const entry of storedEntries) {
          merged.set(entry.id, entry);
        }
      } catch {
        // Continue with synchronous recovery snapshots if IndexedDB is unreachable
      }

      const recoverySnaps = readAllRecoverySnapshots();
      for (const snap of recoverySnaps) {
        const existing = merged.get(snap.entry.id);
        if (!existing || snap.entry.updatedAt >= existing.updatedAt) {
          merged.set(snap.entry.id, snap.entry);
        }
      }

      const entries = Array.from(merged.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      if (entries.length === 0) {
        this.setState({
          isExporting: false,
          exportState: 'No saved journal entries or local recovery drafts were found.',
        });
        return;
      }

      const artifact = await generateExportArtifact({
        entries,
        settings,
        format: 'json',
        filenamePrefix: 'meridian-recovery',
      });
      triggerBrowserDownload(artifact.blob, artifact.filename);
      this.setState({
        isExporting: false,
        exportState: `Exported ${entries.length} ${
          entries.length === 1 ? 'entry' : 'entries'
        } as ${artifact.filename}.`,
      });
    } catch {
      this.setState({
        isExporting: false,
        exportState: 'Could not compile recovery file automatically. Reloading will preserve stored entries.',
      });
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        className="fixed inset-0 flex items-center justify-center p-6"
        style={{
          backgroundColor: 'var(--bg-canvas, #090909)',
          color: 'var(--text-primary, #f5f5f4)',
        }}
        role="alertdialog"
        aria-labelledby="meridian-recovery-title"
      >
        <div
          className="w-full max-w-md p-6 sm:p-8 rounded-lg space-y-5"
          style={{
            backgroundColor: 'var(--bg-elevated, #161618)',
            border: '1px solid var(--border-hairline, rgba(255,255,255,0.1))',
          }}
        >
          <div className="flex items-center gap-3">
            <MeridianMark size={28} cursorColor="#ff3939" />
            <div>
              <h1 id="meridian-recovery-title" className="text-base font-medium tracking-tight">
                Meridian encountered an error
              </h1>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted, #686870)' }}>
                Your journal entries remain stored locally in this browser.
              </p>
            </div>
          </div>

          {this.state.errorMessage && (
            <p
              className="text-xs px-3 py-2 rounded-md break-words"
              style={{
                backgroundColor: 'var(--bg-surface, #121214)',
                border: '1px solid var(--border-hairline, rgba(255,255,255,0.08))',
                color: 'var(--text-secondary, #a1a1aa)',
                fontFamily: 'var(--font-mono)',
              }}
            >
              {this.state.errorMessage}
            </p>
          )}

          {this.state.exportState && (
            <p className="text-xs" style={{ color: 'var(--text-secondary, #a1a1aa)' }}>
              {this.state.exportState}
            </p>
          )}

          <div className="flex items-center gap-2.5 flex-wrap pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-medium rounded-md whitespace-nowrap transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--text-primary, #f5f5f4)',
                color: 'var(--bg-canvas, #090909)',
              }}
            >
              Reload Meridian
            </button>
            <button
              type="button"
              disabled={this.state.isExporting}
              onClick={() => void this.handleEmergencyExport()}
              className="px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-surface, #121214)',
                border: '1px solid var(--border-hairline, rgba(255,255,255,0.08))',
                color: 'var(--text-primary, #f5f5f4)',
              }}
            >
              {this.state.isExporting ? 'Exporting…' : 'Export recovery JSON'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
