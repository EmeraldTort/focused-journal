import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Calendar, Check, Download, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { JournalEntry } from '../../types/journal';
import { formatDateHeadingLabel, formatTimeLabel, getLocalDateKey } from '../../utils/date';
import {
  buildHistoryItems,
  getEntryDisplayTitle,
  getEntrySubtitleMeta,
  HistoryFilterMode,
} from '../../utils/entryDisplay';
import { ExportFormat } from '../../utils/journalExport';
import { getEntryExcerpt } from '../../utils/textMetrics';

interface EntriesDrawerProps {
  isOpen: boolean;
  entries: JournalEntry[];
  activeEntry: JournalEntry;
  cursorColor: string;
  storageError: string | null;
  onSelectEntry: (entry: JournalEntry) => void;
  onOpenTodayDaily: () => void;
  onCreateDaily: (dateKey?: string) => void;
  onCreateIndependent: () => void;
  onRenameEntry: (id: string, nextTitle: string) => void;
  onDeleteEntry: (id: string) => void;
  onExportSingleEntry: (entry: JournalEntry, format: ExportFormat) => void;
  onRetrySave: () => void;
  onClose: () => void;
}

export const EntriesDrawer: React.FC<EntriesDrawerProps> = ({
  isOpen,
  entries,
  activeEntry,
  cursorColor,
  storageError,
  onSelectEntry,
  onOpenTodayDaily,
  onCreateDaily,
  onCreateIndependent,
  onRenameEntry,
  onDeleteEntry,
  onExportSingleEntry,
  onRetrySave,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [filter, setFilter] = useState<HistoryFilterMode>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [exportingEntryId, setExportingEntryId] = useState<string | null>(null);
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [selectedDateJump, setSelectedDateJump] = useState('');

  const drawerPanelRef = useRef<HTMLElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const prefersReducedMotion = usePrefersReducedMotion();
  const todayKey = getLocalDateKey();

  useFocusTrap(isOpen, drawerPanelRef, searchInputRef);

  useEffect(() => {
    if (!isOpen) {
      setConfirmDeleteId(null);
      setExportingEntryId(null);
      setEditingTitleId(null);
      setSelectedDateJump('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (entries.length <= 250 || !query.trim()) {
      setDebouncedQuery(query);
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 45);
    return () => window.clearTimeout(timer);
  }, [query, entries.length]);

  useEffect(() => {
    if (editingTitleId) {
      window.requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [editingTitleId]);

  const { items, availableDateKeys, totalCount, dailyCount, independentCount } = useMemo(
    () => buildHistoryItems(entries, activeEntry, filter, debouncedQuery, todayKey),
    [entries, activeEntry, filter, debouncedQuery, todayKey]
  );

  if (!isOpen) return null;

  const isOnTodayDaily = activeEntry.kind === 'daily' && activeEntry.dateKey === todayKey;

  const startRename = (entry: JournalEntry) => {
    setConfirmDeleteId(null);
    setEditingTitleId(entry.id);
    setDraftTitle(entry.title ?? '');
  };

  const commitRename = (id: string) => {
    onRenameEntry(id, draftTitle);
    setEditingTitleId(null);
  };

  const handleJumpToDate = (dateKey: string) => {
    setSelectedDateJump(dateKey);
    if (!dateKey) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-date-group="${dateKey}"]`);
    if (target) {
      target.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  };

  const renderEntryRow = (
    entry: JournalEntry,
    options: { inDateGroup: boolean; groupSize?: number }
  ) => {
    const isActive = entry.id === activeEntry.id;
    const isConfirming = confirmDeleteId === entry.id;
    const isEditingTitle = editingTitleId === entry.id;
    const displayTitle = getEntryDisplayTitle(entry, todayKey, {
      inDateGroup: options.inDateGroup,
      dailyGroupTotal: options.groupSize,
    });
    const hasCustomTitle = Boolean(entry.title?.trim());
    const metaText = options.inDateGroup
      ? [
          formatTimeLabel(entry.createdAt),
          entry.updatedAt - entry.createdAt > 60_000
            ? `Edited ${formatTimeLabel(entry.updatedAt)}`
            : null,
          `${entry.wordCount} ${entry.wordCount === 1 ? 'word' : 'words'}`,
        ]
          .filter(Boolean)
          .join(' · ')
      : `${getEntrySubtitleMeta(entry, todayKey)} · ${entry.wordCount} ${
          entry.wordCount === 1 ? 'word' : 'words'
        }`;

    const canDelete = totalCount > 1 || entry.content.trim().length > 0 || hasCustomTitle;
    const excerpt = entry.content.trim() ? getEntryExcerpt(entry.content, 118) : '';

    return (
      <li
        key={entry.id}
        className="py-3.5 group transition-colors"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            {isEditingTitle ? (
              <div className="flex items-center gap-2">
                <input
                  ref={renameInputRef}
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitRename(entry.id);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setEditingTitleId(null);
                    }
                  }}
                  onBlur={() => commitRename(entry.id)}
                  placeholder="Optional title…"
                  aria-label="Entry title"
                  className="w-full px-2 py-1 text-base sm:text-sm rounded-sm outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => commitRename(entry.id)}
                  aria-label="Save title"
                  className="inline-flex items-center justify-center min-w-9 min-h-9 shrink-0 opacity-80 hover:opacity-100 rounded-sm"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <Check className="w-3.5 h-3.5" strokeWidth={1.8} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteId(null);
                  onSelectEntry(entry);
                  onClose();
                }}
                className="w-full text-left rounded-sm"
              >
                <div className="flex items-center gap-2">
                  {isActive && (
                    <span
                      className="inline-block w-0.5 h-3.5 shrink-0"
                      style={{ backgroundColor: cursorColor }}
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className={`text-sm truncate ${
                      isActive || hasCustomTitle ? 'font-medium' : 'font-normal'
                    }`}
                    style={{
                      color: isActive ? 'var(--text-primary)' : 'var(--text-primary)',
                    }}
                  >
                    {displayTitle}
                  </span>
                </div>

                {excerpt ? (
                  <p
                    className="mt-1 text-xs leading-relaxed line-clamp-2"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {excerpt}
                  </p>
                ) : (
                  <p className="mt-1 text-xs italic" style={{ color: 'var(--text-muted)' }}>
                    Empty page
                  </p>
                )}

                <div
                  className="mt-1.5 text-xs tabular-nums truncate"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {metaText}
                </div>
              </button>
            )}
          </div>

          {!isEditingTitle && (
            <div className="shrink-0 flex items-center gap-0.5 pt-0.5">
              {isConfirming ? (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      onDeleteEntry(entry.id);
                    }}
                    className="px-2 py-1 text-xs font-medium text-red-500 hover:underline whitespace-nowrap"
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="px-1.5 py-1 text-xs whitespace-nowrap"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setExportingEntryId((prev) => (prev === entry.id ? null : entry.id));
                    }}
                    aria-label={`Export ${displayTitle}`}
                    title="Export entry"
                    className="meridian-touch-visible inline-flex items-center justify-center min-w-10 min-h-10 opacity-0 group-hover:opacity-65 focus-visible:opacity-100 hover:!opacity-100 transition-opacity rounded-sm"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.6} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportingEntryId(null);
                      startRename(entry);
                    }}
                    aria-label={`Rename ${displayTitle}`}
                    title="Rename entry"
                    className="meridian-touch-visible inline-flex items-center justify-center min-w-10 min-h-10 opacity-0 group-hover:opacity-65 focus-visible:opacity-100 hover:!opacity-100 transition-opacity rounded-sm"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <Pencil className="w-3.5 h-3.5" strokeWidth={1.6} />
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        setExportingEntryId(null);
                        setConfirmDeleteId(entry.id);
                      }}
                      aria-label={`Delete ${displayTitle}`}
                      title="Delete entry"
                      className="meridian-touch-visible inline-flex items-center justify-center min-w-10 min-h-10 opacity-0 group-hover:opacity-65 focus-visible:opacity-100 hover:!opacity-100 transition-opacity rounded-sm"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {exportingEntryId === entry.id && (
          <div className="mt-2 pt-2 flex items-center justify-between gap-2 text-xs border-t" style={{ borderColor: 'var(--border-hairline)' }}>
            <span style={{ color: 'var(--text-muted)' }}>Export as</span>
            <div className="flex items-center gap-2.5">
              {(
                [
                  { id: 'markdown', label: 'Markdown' },
                  { id: 'text', label: 'Text' },
                  { id: 'html', label: 'HTML' },
                  { id: 'json', label: 'JSON' },
                ] as const
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => {
                    onExportSingleEntry(entry, fmt.id);
                    setExportingEntryId(null);
                  }}
                  className="hover:underline underline-offset-4"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {fmt.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setExportingEntryId(null)}
                style={{ color: 'var(--text-muted)' }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </li>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start meridian-modal-backdrop"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.42)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          setConfirmDeleteId(null);
          setEditingTitleId(null);
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="meridian-drawer-title"
    >
      <aside
        ref={drawerPanelRef}
        tabIndex={-1}
        onTouchStart={(e) => {
          if (e.touches.length !== 1) return;
          swipeStartRef.current = {
            x: e.touches[0].clientX,
            y: e.touches[0].clientY,
            active: true,
          };
        }}
        onTouchMove={(e) => {
          const swipe = swipeStartRef.current;
          if (!swipe || !swipe.active || e.touches.length !== 1) return;
          const dx = e.touches[0].clientX - swipe.x;
          const dy = e.touches[0].clientY - swipe.y;
          if (dx < -72 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            swipe.active = false;
            setConfirmDeleteId(null);
            setEditingTitleId(null);
            onClose();
          }
        }}
        onTouchEnd={() => {
          swipeStartRef.current = null;
        }}
        className="w-full max-w-md h-full flex flex-col meridian-modal-surface"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          borderRight: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-4 border-b shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-baseline gap-2.5">
            <h2 id="meridian-drawer-title" className="text-sm font-medium tracking-tight">
              Journal
            </h2>
            <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
              {totalCount} {totalCount === 1 ? 'entry' : 'entries'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmDeleteId(null);
              setEditingTitleId(null);
              onClose();
            }}
            aria-label="Close journal history"
            className="inline-flex items-center justify-center min-h-10 min-w-10 -mr-2 opacity-60 hover:opacity-100 transition-opacity rounded-sm"
            style={{ color: 'var(--text-primary)' }}
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        {/* Storage Error Notice (if any) */}
        {storageError && (
          <div
            className="px-6 py-2.5 flex items-center justify-between gap-3 border-b text-xs shrink-0"
            style={{
              borderColor: 'var(--border-hairline)',
              backgroundColor: 'var(--bg-surface)',
              color: '#EF4444',
            }}
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.7} />
              <span className="truncate">Could not save locally. Draft preserved in recovery.</span>
            </span>
            <button
              type="button"
              onClick={onRetrySave}
              className="font-medium underline underline-offset-2 shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* Quick Creation & Search Controls */}
        <div
          className="px-6 py-4 space-y-3 border-b shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center gap-2">
            {!isOnTodayDaily && (
              <button
                type="button"
                onClick={() => {
                  onOpenTodayDaily();
                  onClose();
                }}
                className="px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
                title="Return to today's daily entry"
              >
                Today
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onCreateDaily(todayKey);
                onClose();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap transition-colors"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.7} />
              New daily
            </button>

            <button
              type="button"
              onClick={() => {
                onCreateIndependent();
                onClose();
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--text-primary)',
                color: 'var(--bg-canvas)',
              }}
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              New note
            </button>
          </div>

          <div
            className="flex items-center gap-2 px-3 py-2 rounded-md"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-hairline)',
            }}
          >
            <Search className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search titles, entries, or dates…"
              aria-label="Search entries"
              className="w-full bg-transparent text-base sm:text-xs outline-none placeholder:opacity-60"
              style={{ color: 'var(--text-primary)' }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="inline-flex items-center justify-center min-w-9 min-h-9 -mr-1.5 opacity-60 hover:opacity-100 rounded-sm"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {/* Filter & Date Jump Row */}
          <div className="flex items-center justify-between gap-3 pt-0.5 flex-wrap">
            <div role="tablist" aria-label="Filter journal entries" className="flex items-center gap-3 text-xs">
              {(
                [
                  { id: 'all', label: `All` },
                  { id: 'daily', label: `Daily (${dailyCount})` },
                  { id: 'independent', label: `Independent (${independentCount})` },
                ] as const
              ).map((tab) => {
                const selected = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setFilter(tab.id)}
                    className="py-1.5 whitespace-nowrap shrink-0 transition-colors tabular-nums"
                    style={{
                      color: selected ? 'var(--text-primary)' : 'var(--text-muted)',
                      borderBottom: selected
                        ? '1px solid var(--text-primary)'
                        : '1px solid transparent',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {filter !== 'independent' && availableDateKeys.length > 1 && (
              <div className="flex items-center gap-1 min-w-0">
                <Calendar className="w-3 h-3 shrink-0" style={{ color: 'var(--text-muted)' }} />
                <select
                  aria-label="Jump to date"
                  value={selectedDateJump}
                  onChange={(e) => handleJumpToDate(e.target.value)}
                  className="bg-transparent text-xs outline-none truncate max-w-[132px] cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <option value="">Jump to date</option>
                  {availableDateKeys.map((dk) => (
                    <option key={dk} value={dk}>
                      {formatDateHeadingLabel(dk, todayKey)}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Chronological History List */}
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto meridian-scroll px-5 sm:px-6 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        >
          {items.length === 0 ? (
            <div className="py-12 px-4 text-center text-xs space-y-2.5" style={{ color: 'var(--text-muted)' }}>
              {query.trim() ? (
                <>
                  <p>No entries match &ldquo;{query.trim()}&rdquo;.</p>
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="hover:underline underline-offset-4"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Clear search
                  </button>
                </>
              ) : filter === 'independent' ? (
                <>
                  <p>No independent notes yet.</p>
                  <button
                    type="button"
                    onClick={() => {
                      onCreateIndependent();
                      onClose();
                    }}
                    className="hover:underline underline-offset-4"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Create your first note
                  </button>
                </>
              ) : (
                <p>No entries recorded yet.</p>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {items.map((item) => {
                if (item.type === 'daily-group') {
                  return (
                    <section key={`date-${item.dateKey}`} data-date-group={item.dateKey}>
                      <div
                        className="flex items-center justify-between gap-2 pb-2 border-b"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <h3
                          className="text-xs font-medium tracking-tight truncate"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {item.heading}
                        </h3>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.entries.length > 1 && (
                            <span
                              className="text-xs tabular-nums"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {item.entries.length}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onCreateDaily(item.dateKey);
                              onClose();
                            }}
                            title={`Add another entry for ${item.heading}`}
                            aria-label={`Add another entry for ${item.heading}`}
                            className="inline-flex items-center justify-center min-w-9 min-h-9 opacity-60 hover:opacity-100 transition-opacity rounded-sm"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <Plus className="w-3.5 h-3.5" strokeWidth={1.7} />
                          </button>
                        </div>
                      </div>

                      <ul className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                        {item.entries.map((entry) =>
                          renderEntryRow(entry, {
                            inDateGroup: true,
                            groupSize: item.entries.length,
                          })
                        )}
                      </ul>
                    </section>
                  );
                }

                return (
                  <section key={`note-${item.entry.id}`}>
                    <ul className="border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                      {renderEntryRow(item.entry, { inDateGroup: false })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
