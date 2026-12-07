import React, { useEffect, useRef, useState } from 'react';
import { BarChart2, Pencil, Plus, Search, SlidersHorizontal, Smartphone } from 'lucide-react';
import { useViewportSize } from '../../hooks/useViewportSize';
import { EntryKind, SaveStatus } from '../../types/journal';
import { formatEntryDateLabel, getLocalDateKey } from '../../utils/date';

interface EditorChromeProps {
  entryId: string;
  entryTitle?: string;
  dateKey: string | null;
  entryKind: EntryKind;
  wordCount: number;
  saveStatus: SaveStatus;
  saveError: string | null;
  isTypingDimmed: boolean;
  renameSignal: number;
  showInstallApp?: boolean;
  onInstallApp?: () => void;
  onOpenEntries: () => void;
  onOpenTodayDaily: () => void;
  onNewDailyEntry: () => void;
  onNewIndependentEntry: () => void;
  onRenameCurrentEntry: (nextTitle: string) => void;
  onRetrySave: () => void;
  onOpenInsights: () => void;
  onOpenSettings: () => void;
  onOpenCommandPalette: () => void;
  onRefocusEditor: () => void;
}

export const EditorChrome: React.FC<EditorChromeProps> = ({
  entryId,
  entryTitle,
  dateKey,
  entryKind,
  wordCount,
  saveStatus,
  saveError,
  isTypingDimmed,
  renameSignal,
  showInstallApp = false,
  onInstallApp,
  onOpenEntries,
  onOpenTodayDaily,
  onNewDailyEntry,
  onNewIndependentEntry,
  onRenameCurrentEntry,
  onRetrySave,
  onOpenInsights,
  onOpenSettings,
  onOpenCommandPalette,
  onRefocusEditor,
}) => {
  const [isRenaming, setIsRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(entryTitle ?? '');
  const [isNewMenuOpen, setIsNewMenuOpen] = useState(false);

  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const newMenuRef = useRef<HTMLDivElement | null>(null);
  const viewport = useViewportSize();

  const todayKey = getLocalDateKey();
  const isOnTodayDaily = entryKind === 'daily' && dateKey === todayKey;

  const primaryLabel = entryTitle?.trim()
    ? entryTitle.trim()
    : entryKind === 'daily'
      ? formatEntryDateLabel(dateKey ?? todayKey, todayKey)
      : 'Untitled note';

  const kindLabel = entryKind === 'daily' ? 'Daily' : 'Independent';

  useEffect(() => {
    setIsRenaming(false);
    setDraftTitle(entryTitle ?? '');
  }, [entryId, entryTitle]);

  useEffect(() => {
    if (renameSignal > 0) {
      setDraftTitle(entryTitle ?? '');
      setIsRenaming(true);
    }
  }, [renameSignal, entryTitle]);

  useEffect(() => {
    if (isRenaming) {
      window.requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [isRenaming]);

  useEffect(() => {
    if (!isNewMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (newMenuRef.current && !newMenuRef.current.contains(e.target as Node)) {
        setIsNewMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsNewMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape, true);
    };
  }, [isNewMenuOpen]);

  const commitTitle = () => {
    onRenameCurrentEntry(draftTitle);
    setIsRenaming(false);
    onRefocusEditor();
  };

  const cancelTitle = () => {
    setDraftTitle(entryTitle ?? '');
    setIsRenaming(false);
    onRefocusEditor();
  };

  const statusText =
    saveStatus === 'saving'
      ? 'Saving…'
      : saveStatus === 'saved'
        ? 'Saved'
        : saveStatus === 'error'
          ? 'Save failed'
          : '';

  const chromeOpacityClass =
    isTypingDimmed && !isRenaming && !isNewMenuOpen
      ? 'opacity-20 hover:opacity-100 focus-within:opacity-100'
      : 'opacity-75 hover:opacity-100 focus-within:opacity-100';

  return (
    <>
      <header
        className={`group/header fixed z-30 flex items-center justify-between gap-2 sm:gap-4 px-3 sm:px-8 py-2.5 sm:py-4 pointer-events-none transition-opacity duration-300 ${chromeOpacityClass}`}
        style={{
          top: `${viewport.offsetTop}px`,
          left: `${viewport.offsetLeft}px`,
          width: `${viewport.width}px`,
          paddingTop: 'max(0.625rem, env(safe-area-inset-top))',
          paddingLeft: 'max(0.75rem, env(safe-area-inset-left))',
          paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
        }}
      >
        <div className="flex items-center gap-1 min-w-0 pointer-events-auto">
          {isRenaming ? (
            <input
              ref={renameInputRef}
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitTitle();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelTitle();
                }
              }}
              onBlur={commitTitle}
              placeholder="Title (optional)…"
              aria-label="Entry title"
              className="w-44 sm:w-64 px-2 py-1.5 text-base sm:text-xs rounded-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
          ) : (
            <>
              <button
                type="button"
                onClick={onOpenEntries}
                title="Open journal history (Ctrl+J)"
                className="group inline-flex items-center gap-1.5 sm:gap-2 min-h-10 px-2 sm:px-2.5 -ml-2 sm:-ml-2.5 text-xs tracking-normal min-w-0 transition-colors rounded-md hover:bg-black/[0.04] dark:hover:bg-white/[0.06]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <span className="truncate max-w-[112px] sm:max-w-[280px] group-hover:underline underline-offset-4">
                  {primaryLabel}
                </span>
                <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
                  ·
                </span>
                <span className="whitespace-nowrap shrink-0" style={{ color: 'var(--text-muted)' }}>
                  {kindLabel}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDraftTitle(entryTitle ?? '');
                  setIsRenaming(true);
                }}
                title="Rename entry"
                aria-label="Rename entry"
                className="hidden sm:inline-flex items-center justify-center min-w-10 min-h-10 -ml-1 opacity-0 group-hover/header:opacity-65 focus-visible:opacity-100 hover:!opacity-100 transition-opacity shrink-0 rounded-sm"
                style={{ color: 'var(--text-muted)' }}
              >
                <Pencil className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-0.5 sm:gap-3.5 shrink-0 pointer-events-auto">
          {statusText &&
            (saveStatus === 'error' ? (
              <button
                type="button"
                onClick={onRetrySave}
                title={saveError ?? 'Retry saving locally'}
                className="min-h-10 px-1.5 text-xs whitespace-nowrap shrink-0 text-red-500 hover:underline rounded-sm"
              >
                Save failed · Retry
              </button>
            ) : (
              <span
                className="hidden sm:inline text-xs tabular-nums whitespace-nowrap shrink-0"
                style={{ color: 'var(--text-muted)' }}
              >
                {statusText}
              </span>
            ))}

          {!isOnTodayDaily && (
            <button
              type="button"
              onClick={onOpenTodayDaily}
              title="Return to today's daily entry"
              className="inline-flex items-center min-h-10 px-2 text-xs whitespace-nowrap shrink-0 opacity-80 hover:opacity-100 hover:underline underline-offset-4 transition-opacity rounded-sm"
              style={{ color: 'var(--text-secondary)' }}
            >
              Today
            </button>
          )}

          <div ref={newMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsNewMenuOpen((prev) => !prev)}
              title="New entry"
              aria-label="New entry"
              aria-expanded={isNewMenuOpen}
              className="inline-flex items-center justify-center min-h-10 min-w-10 px-2 text-xs whitespace-nowrap shrink-0 transition-opacity opacity-80 hover:opacity-100 rounded-sm"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Plus className="w-4 h-4" strokeWidth={1.6} />
            </button>

            {isNewMenuOpen && (
              <div
                role="menu"
                aria-label="Create new entry"
                className="meridian-palette-enter meridian-modal-surface absolute right-0 mt-1.5 w-48 py-1 rounded-md"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsNewMenuOpen(false);
                    onNewDailyEntry();
                  }}
                  className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  New daily entry
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsNewMenuOpen(false);
                    onNewIndependentEntry();
                  }}
                  className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-black/5 dark:hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  New independent note
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenInsights}
            title="Insights & reflection (Ctrl+I)"
            aria-label="Insights and reflection"
            className="inline-flex items-center justify-center min-h-10 min-w-10 px-2 text-xs whitespace-nowrap shrink-0 transition-opacity opacity-75 hover:opacity-100 rounded-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            <BarChart2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="Search & commands (Ctrl+K)"
            aria-label="Search journal and commands"
            className="sm:hidden inline-flex items-center justify-center min-h-10 min-w-10 px-2 text-xs whitespace-nowrap shrink-0 transition-opacity opacity-75 hover:opacity-100 rounded-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Search className="w-4 h-4" strokeWidth={1.6} />
          </button>

          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="Command palette (Ctrl+K)"
            className="hidden sm:inline-flex items-center min-h-10 px-1.5 text-xs whitespace-nowrap shrink-0 transition-opacity opacity-70 hover:opacity-100 rounded-sm"
            style={{
              color: 'var(--text-muted)',
              fontFamily: 'var(--font-mono)',
            }}
          >
            ⌘K
          </button>

          {showInstallApp && onInstallApp && (
            <button
              type="button"
              onClick={onInstallApp}
              title="Install Meridian on this device"
              aria-label="Install Meridian app"
              className="inline-flex items-center justify-center min-h-10 min-w-10 px-2 text-xs whitespace-nowrap shrink-0 transition-opacity opacity-75 hover:opacity-100 rounded-sm"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Smartphone className="w-4 h-4 sm:w-3.5 sm:h-3.5" strokeWidth={1.6} />
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSettings}
            title="Appearance & settings (Ctrl+,)"
            aria-label="Settings"
            className="inline-flex items-center justify-center min-h-10 min-w-10 px-2 -mr-2 text-xs whitespace-nowrap shrink-0 transition-opacity opacity-80 hover:opacity-100 rounded-sm"
            style={{ color: 'var(--text-secondary)' }}
          >
            <SlidersHorizontal className="w-4 h-4 sm:w-3.5 sm:h-3.5" strokeWidth={1.6} />
          </button>
        </div>
      </header>

      {wordCount > 0 && !viewport.isKeyboardOpen && (
        <div
          className={`fixed z-30 pointer-events-none transition-opacity duration-300 ${chromeOpacityClass}`}
          style={{
            bottom: 'max(1.1rem, env(safe-area-inset-bottom))',
            right: 'max(1rem, env(safe-area-inset-right))',
          }}
        >
          <span
            className="text-xs tabular-nums whitespace-nowrap"
            style={{ color: 'var(--text-muted)' }}
          >
            {wordCount} {wordCount === 1 ? 'word' : 'words'}
          </span>
        </div>
      )}
    </>
  );
};
