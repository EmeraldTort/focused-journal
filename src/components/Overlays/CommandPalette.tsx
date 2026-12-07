import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Calendar, Search, X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { JournalEntry } from '../../types/journal';
import { formatDateHeadingLabel, formatTimeLabel, getLocalDateKey, getPreviousDateKey } from '../../utils/date';
import { getEntryDailyDateKey, getEntryDisplayTitle } from '../../utils/entryDisplay';
import {
  JournalSearchIndex,
  JournalSearchResult,
  parseSearchDateQuery,
  SearchExcerptSegment,
} from '../../utils/journalSearch';
import { getEntryExcerpt } from '../../utils/textMetrics';

export interface PaletteCommandAction {
  id: string;
  label: string;
  keywords?: string;
  hint?: string;
  shortcut?: string;
  opensDatePicker?: boolean;
  perform: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  entries: JournalEntry[];
  activeEntryId: string;
  cursorColor: string;
  actions: PaletteCommandAction[];
  onSelectSearchResult: (
    entry: JournalEntry,
    query: string,
    matchStart: number,
    matchEnd: number
  ) => void;
  onOpenEntry: (entry: JournalEntry) => void;
  onCreateDailyForDate: (dateKey: string) => void;
  onClose: () => void;
}

type PaletteMode = 'search' | 'date';

type PaletteRow =
  | {
      key: string;
      section: string;
      kind: 'command';
      action: PaletteCommandAction;
    }
  | {
      key: string;
      section: string;
      kind: 'search-result';
      result: JournalSearchResult;
      queryUsed: string;
    }
  | {
      key: string;
      section: string;
      kind: 'entry';
      entry: JournalEntry;
      subtitle: string;
    }
  | {
      key: string;
      section: string;
      kind: 'create-date';
      dateKey: string;
      label: string;
      hint: string;
    };

function HighlightedTitle({
  title,
  query,
  cursorColor,
}: {
  title: string;
  query: string;
  cursorColor: string;
}) {
  const q = query.trim();
  if (!q) return <>{title}</>;
  const idx = title.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return <>{title}</>;
  return (
    <>
      {title.slice(0, idx)}
      <span
        className="underline decoration-1 underline-offset-2 font-medium"
        style={{ textDecorationColor: cursorColor }}
      >
        {title.slice(idx, idx + q.length)}
      </span>
      {title.slice(idx + q.length)}
    </>
  );
}

function ExcerptLine({
  segments,
  cursorColor,
}: {
  segments: SearchExcerptSegment[];
  cursorColor: string;
}) {
  return (
    <span>
      {segments.map((seg, idx) =>
        seg.isMatch ? (
          <mark
            key={idx}
            className="bg-transparent font-medium underline decoration-1 underline-offset-2"
            style={{
              color: 'var(--text-primary)',
              textDecorationColor: cursorColor,
            }}
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        )
      )}
    </span>
  );
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  entries,
  activeEntryId,
  cursorColor,
  actions,
  onSelectSearchResult,
  onOpenEntry,
  onCreateDailyForDate,
  onClose,
}) => {
  const [mode, setMode] = useState<PaletteMode>('search');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [selectedDate, setSelectedDate] = useState(() => getLocalDateKey());

  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const searchIndexRef = useRef<JournalSearchIndex>(new JournalSearchIndex());

  useFocusTrap(isOpen, panelRef, mode === 'date' ? dateInputRef : inputRef);

  const todayKey = getLocalDateKey();

  // Reset state cleanly on open
  useEffect(() => {
    if (isOpen) {
      setMode('search');
      setQuery('');
      setDebouncedQuery('');
      setSelectedIndex(0);
      setSelectedDate(getLocalDateKey());
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  // Focus appropriate input when switching between search and date modes
  useEffect(() => {
    if (!isOpen) return;
    if (mode === 'date') {
      window.requestAnimationFrame(() => dateInputRef.current?.focus());
    } else {
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen, mode]);

  // Fast instant search for typical journals, tiny 50ms debounce for large archives
  useEffect(() => {
    if (entries.length <= 250 || !query.trim()) {
      setDebouncedQuery(query);
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 50);
    return () => window.clearTimeout(timer);
  }, [query, entries.length]);

  const parsedInlineDate = useMemo(
    () => parseSearchDateQuery(debouncedQuery, todayKey),
    [debouncedQuery, todayKey]
  );

  const searchResults = useMemo(() => {
    if (!isOpen || !debouncedQuery.trim()) return [];
    searchIndexRef.current.sync(entries, todayKey);
    return searchIndexRef.current.search(debouncedQuery, { todayKey, limit: 28 });
  }, [isOpen, debouncedQuery, todayKey, entries]);

  const matchingCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter((action) => {
      const hay = `${action.label} ${action.hint ?? ''} ${action.keywords ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [actions, query]);

  const rows: PaletteRow[] = useMemo(() => {
    if (mode === 'date') {
      const targetDate = selectedDate || todayKey;
      const dateEntries = entries
        .filter((e) => e.kind === 'daily' && getEntryDailyDateKey(e) === targetDate)
        .sort((a, b) => b.createdAt - a.createdAt);

      const heading = formatDateHeadingLabel(targetDate, todayKey);
      const list: PaletteRow[] = dateEntries.map((entry) => ({
        key: `date-entry-${entry.id}`,
        section: heading,
        kind: 'entry',
        entry,
        subtitle: `${formatTimeLabel(entry.createdAt)} · ${entry.wordCount} ${
          entry.wordCount === 1 ? 'word' : 'words'
        }`,
      }));

      list.push({
        key: `date-create-${targetDate}`,
        section: dateEntries.length > 0 ? heading : heading,
        kind: 'create-date',
        dateKey: targetDate,
        label:
          dateEntries.length > 0
            ? `New daily entry for ${formatDateHeadingLabel(targetDate, todayKey)}`
            : `Create daily entry for ${formatDateHeadingLabel(targetDate, todayKey)}`,
        hint: dateEntries.length > 0 ? 'Add another entry' : 'No entries on this date',
      });

      return list;
    }

    const list: PaletteRow[] = [];
    const qTrimmed = debouncedQuery.trim();

    if (!qTrimmed) {
      for (const action of matchingCommands) {
        list.push({
          key: `cmd-${action.id}`,
          section: 'Commands',
          kind: 'command',
          action,
        });
      }

      const recent = entries
        .filter((e) => e.id !== activeEntryId)
        .slice(0, 5);
      for (const entry of recent) {
        list.push({
          key: `recent-${entry.id}`,
          section: 'Recent',
          kind: 'entry',
          entry,
          subtitle: `${
            entry.kind === 'daily'
              ? formatDateHeadingLabel(getEntryDailyDateKey(entry), todayKey)
              : 'Independent'
          } · ${entry.wordCount} ${entry.wordCount === 1 ? 'word' : 'words'}`,
        });
      }
      return list;
    }

    // 1. Smart date resolution row(s)
    if (parsedInlineDate) {
      const dateEntries = entries
        .filter((e) => e.kind === 'daily' && getEntryDailyDateKey(e) === parsedInlineDate)
        .sort((a, b) => b.createdAt - a.createdAt);
      const dateHeading = `Date · ${formatDateHeadingLabel(parsedInlineDate, todayKey)}`;

      for (const entry of dateEntries) {
        list.push({
          key: `inline-date-entry-${entry.id}`,
          section: dateHeading,
          kind: 'entry',
          entry,
          subtitle: `${formatTimeLabel(entry.createdAt)} · ${entry.wordCount} ${
            entry.wordCount === 1 ? 'word' : 'words'
          }`,
        });
      }

      list.push({
        key: `inline-date-create-${parsedInlineDate}`,
        section: dateHeading,
        kind: 'create-date',
        dateKey: parsedInlineDate,
        label:
          dateEntries.length > 0
            ? `New daily entry for ${formatDateHeadingLabel(parsedInlineDate, todayKey)}`
            : `Create daily entry for ${formatDateHeadingLabel(parsedInlineDate, todayKey)}`,
        hint: dateEntries.length > 0 ? 'Add another entry' : 'No entry on this date',
      });
    }

    // 2. Matching application commands
    for (const action of matchingCommands) {
      list.push({
        key: `cmd-${action.id}`,
        section: 'Commands',
        kind: 'command',
        action,
      });
    }

    // 3. Matching journal entries (titles, content, daily & independent)
    for (const result of searchResults) {
      list.push({
        key: `sr-${result.entry.id}`,
        section: 'Entries',
        kind: 'search-result',
        result,
        queryUsed: qTrimmed,
      });
    }

    return list;
  }, [
    mode,
    selectedDate,
    todayKey,
    entries,
    debouncedQuery,
    matchingCommands,
    activeEntryId,
    parsedInlineDate,
    searchResults,
  ]);

  useEffect(() => {
    setSelectedIndex((prev) => Math.max(0, Math.min(prev, Math.max(0, rows.length - 1))));
  }, [rows.length]);

  // Reset cursor to top result when query changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [debouncedQuery, mode, selectedDate]);

  // Keep selected row visible while navigating with arrow keys
  useEffect(() => {
    const container = listRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(`[data-row-index="${selectedIndex}"]`);
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  const recentDatesWithEntries = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      if (e.kind === 'daily' && e.dateKey) {
        set.add(e.dateKey);
      }
    }
    return Array.from(set)
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 4);
  }, [entries]);

  if (!isOpen) return null;

  const executeRow = (row: PaletteRow) => {
    if (row.kind === 'command') {
      if (row.action.opensDatePicker) {
        setMode('date');
        return;
      }
      onClose();
      row.action.perform();
      return;
    }

    if (row.kind === 'create-date') {
      onClose();
      onCreateDailyForDate(row.dateKey);
      return;
    }

    if (row.kind === 'entry') {
      onClose();
      onOpenEntry(row.entry);
      return;
    }

    if (row.kind === 'search-result') {
      const { entry, matches, matchedQuery } = row.result;
      const firstMatch = matches[0];
      onClose();
      if (firstMatch) {
        onSelectSearchResult(entry, matchedQuery, firstMatch.start, firstMatch.end);
      } else {
        onOpenEntry(entry);
      }
    }
  };

  const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (rows.length ? (prev + 1) % rows.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (rows.length ? (prev - 1 + rows.length) % rows.length : 0));
    } else if (e.key === 'Enter') {
      const activeTag = (e.target as HTMLElement | null)?.tagName;
      if (activeTag === 'BUTTON') {
        return;
      }
      e.preventDefault();
      const target = rows[selectedIndex];
      if (target) {
        executeRow(target);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  const activeDescendantId =
    rows.length > 0 && selectedIndex >= 0 && selectedIndex < rows.length
      ? `meridian-palette-option-${selectedIndex}`
      : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-[13vh] px-3 sm:px-4 meridian-modal-backdrop"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.44)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette and search"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        onKeyDown={handlePanelKeyDown}
        className="w-full max-w-lg max-h-[calc(100dvh-1.5rem)] flex flex-col rounded-lg overflow-hidden meridian-palette-enter meridian-modal-surface"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        {mode === 'search' ? (
          <div
            className="flex items-center gap-2.5 px-4 py-3 border-b"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded={true}
              aria-controls="meridian-palette-listbox"
              aria-activedescendant={activeDescendantId}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search journal or type a command…"
              aria-label="Search journal or type a command"
              className="w-full bg-transparent text-base sm:text-sm outline-none placeholder:opacity-50"
              style={{ color: 'var(--text-primary)' }}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                className="text-xs px-2 py-1 opacity-60 hover:opacity-100 whitespace-nowrap"
                style={{ color: 'var(--text-muted)' }}
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close search and commands"
              className="sm:hidden inline-flex items-center justify-center min-w-9 min-h-9 -mr-1.5 opacity-60 hover:opacity-100"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" strokeWidth={1.6} />
            </button>
          </div>
        ) : (
          <div
            className="px-4 py-3 space-y-2.5 border-b"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setMode('search')}
                className="inline-flex items-center gap-1.5 text-xs opacity-75 hover:opacity-100 transition-opacity"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.7} />
                Back
              </button>
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Navigate by date
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <Calendar className="w-4 h-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
              <input
                ref={dateInputRef}
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                aria-label="Choose date"
                className="flex-1 bg-transparent text-base sm:text-sm outline-none tabular-nums"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>

            <div className="flex items-center gap-3 flex-wrap text-xs pt-0.5">
              <button
                type="button"
                onClick={() => setSelectedDate(todayKey)}
                className="hover:underline underline-offset-4"
                style={{
                  color:
                    selectedDate === todayKey ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(getPreviousDateKey(todayKey, 1))}
                className="hover:underline underline-offset-4"
                style={{
                  color:
                    selectedDate === getPreviousDateKey(todayKey, 1)
                      ? 'var(--text-primary)'
                      : 'var(--text-muted)',
                }}
              >
                Yesterday
              </button>
              {recentDatesWithEntries
                .filter((dk) => dk !== todayKey && dk !== getPreviousDateKey(todayKey, 1))
                .map((dk) => (
                  <button
                    key={dk}
                    type="button"
                    onClick={() => setSelectedDate(dk)}
                    className="hover:underline underline-offset-4 tabular-nums"
                    style={{
                      color: selectedDate === dk ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {dk}
                  </button>
                ))}
            </div>
          </div>
        )}

        <ul
          ref={listRef}
          id="meridian-palette-listbox"
          role="listbox"
          aria-label="Results and commands"
          className="flex-1 min-h-0 max-h-[min(46dvh,380px)] sm:max-h-[min(56dvh,420px)] overflow-y-auto meridian-scroll py-1.5"
        >
          {rows.length === 0 ? (
            <li className="px-4 py-8 text-center text-xs space-y-2.5" style={{ color: 'var(--text-muted)' }}>
              <p>No matching entries or commands.</p>
              {query.trim() && (
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      inputRef.current?.focus();
                    }}
                    className="hover:underline underline-offset-4"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Clear search
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => setMode('date')}
                    className="hover:underline underline-offset-4"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Jump to a date
                  </button>
                </div>
              )}
            </li>
          ) : (
            rows.map((row, index) => {
              const prevSection = index > 0 ? rows[index - 1].section : null;
              const showSection = row.section !== prevSection;
              const isSelected = index === selectedIndex;

              return (
                <React.Fragment key={row.key}>
                  {showSection && (
                    <li
                      role="presentation"
                      aria-hidden="true"
                      className={`px-4 pt-2.5 pb-1 text-[11px] font-medium tracking-wide ${
                        index > 0 ? 'mt-1 border-t' : ''
                      }`}
                      style={{
                        color: 'var(--text-muted)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      {row.section}
                    </li>
                  )}

                  <li
                    id={`meridian-palette-option-${index}`}
                    role="option"
                    aria-selected={isSelected}
                    data-row-index={index}
                  >
                    <button
                      type="button"
                      onMouseEnter={() => setSelectedIndex(index)}
                      onClick={() => executeRow(row)}
                      className="w-full px-4 py-2.5 text-left transition-colors"
                      style={{
                        backgroundColor: isSelected ? 'var(--bg-surface)' : 'transparent',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {row.kind === 'command' && (
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-sm truncate">
                            {row.action.label}
                            {row.action.hint && (
                              <span
                                className="ml-2 text-xs"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {row.action.hint}
                              </span>
                            )}
                          </span>
                          {row.action.shortcut && (
                            <span
                              className="text-xs shrink-0"
                              style={{
                                color: 'var(--text-muted)',
                                fontFamily: 'var(--font-mono)',
                              }}
                            >
                              {row.action.shortcut}
                            </span>
                          )}
                        </div>
                      )}

                      {row.kind === 'create-date' && (
                        <div className="flex items-center justify-between gap-4">
                          <span className="text-sm truncate">{row.label}</span>
                          <span
                            className="text-xs shrink-0"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {row.hint}
                          </span>
                        </div>
                      )}

                      {row.kind === 'entry' && (
                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-sm font-medium truncate">
                              {getEntryDisplayTitle(row.entry, todayKey)}
                            </span>
                            <span
                              className="text-xs shrink-0 tabular-nums"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {row.subtitle}
                            </span>
                          </div>
                          {row.entry.content.trim() && (
                            <p
                              className="text-xs truncate"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {getEntryExcerpt(row.entry.content, 92)}
                            </p>
                          )}
                        </div>
                      )}

                      {row.kind === 'search-result' && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-sm font-medium truncate">
                              <HighlightedTitle
                                title={row.result.displayTitle}
                                query={row.queryUsed}
                                cursorColor={cursorColor}
                              />
                            </span>
                            <span
                              className="text-xs shrink-0 tabular-nums"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {row.result.kindLabel} · {row.result.dateLabel}
                              {row.result.matches.length > 1
                                ? ` · ${row.result.matches.length} matches`
                                : ''}
                            </span>
                          </div>
                          <p
                            className="text-xs truncate"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <ExcerptLine
                              segments={row.result.excerptSegments}
                              cursorColor={cursorColor}
                            />
                          </p>
                        </div>
                      )}
                    </button>
                  </li>
                </React.Fragment>
              );
            })
          )}
        </ul>

        <div
          className="px-4 py-2 border-t flex items-center justify-between text-[11px]"
          style={{
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          <span className="hidden sm:inline">↑↓ Navigate · Enter Open · Esc Close</span>
          <span className="sm:hidden">Tap an item to open</span>
          <span className="hidden sm:inline" style={{ fontFamily: 'var(--font-mono)' }}>⌘K</span>
        </div>
      </div>
    </div>
  );
};
