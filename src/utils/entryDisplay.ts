import { EntryKind, JournalEntry } from '../types/journal';
import {
  formatDateHeadingLabel,
  formatEntryDateLabel,
  formatShortTimestamp,
  formatTimeLabel,
  getLocalDateKey,
} from './date';
import { countWords, createEntryId } from './textMetrics';

export type HistoryFilterMode = 'all' | 'daily' | 'independent';

export type HistoryItem =
  | {
      type: 'daily-group';
      dateKey: string;
      heading: string;
      entries: JournalEntry[];
      sortKey: number;
    }
  | {
      type: 'independent';
      entry: JournalEntry;
      sortKey: number;
    };

export function createFreshEntry(
  kind: EntryKind,
  dateKey: string = getLocalDateKey(),
  title?: string
): JournalEntry {
  const now = Date.now();
  const normalizedTitle = title?.trim() ? title.trim() : undefined;
  return {
    id: createEntryId(),
    kind,
    ...(normalizedTitle ? { title: normalizedTitle } : {}),
    dateKey: kind === 'daily' ? dateKey : null,
    content: '',
    wordCount: 0,
    characterCount: 0,
    createdAt: now,
    updatedAt: now,
    syncVersion: 1,
  };
}

export function normalizeJournalEntry(raw: Partial<JournalEntry> & { id: string }): JournalEntry {
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
    ? raw.createdAt
    : Date.now();
  const updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt)
    ? Math.max(createdAt, raw.updatedAt)
    : createdAt;
  const kind: EntryKind = raw.kind === 'independent' ? 'independent' : 'daily';
  const content = typeof raw.content === 'string' ? raw.content : '';
  const dateKey =
    kind === 'daily'
      ? typeof raw.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dateKey)
        ? raw.dateKey
        : getLocalDateKey(new Date(createdAt))
      : null;
  const trimmedTitle = typeof raw.title === 'string' ? raw.title.trim() : '';

  return {
    id: raw.id,
    kind,
    ...(trimmedTitle ? { title: trimmedTitle } : {}),
    dateKey,
    content,
    wordCount: typeof raw.wordCount === 'number' ? raw.wordCount : countWords(content),
    characterCount:
      typeof raw.characterCount === 'number' ? raw.characterCount : content.length,
    createdAt,
    updatedAt,
    ...(Array.isArray(raw.tags) ? { tags: raw.tags } : {}),
    syncVersion: typeof raw.syncVersion === 'number' ? raw.syncVersion : 1,
  };
}

export function getEntryDailyDateKey(entry: JournalEntry): string {
  return entry.dateKey ?? getLocalDateKey(new Date(entry.createdAt));
}

export function getEntryDisplayTitle(
  entry: JournalEntry,
  todayKey: string = getLocalDateKey(),
  options: { inDateGroup?: boolean; dailyIndexInGroup?: number; dailyGroupTotal?: number } = {}
): string {
  const customTitle = entry.title?.trim();
  if (customTitle) return customTitle;

  if (entry.kind === 'daily') {
    const dKey = getEntryDailyDateKey(entry);
    if (options.inDateGroup) {
      if ((options.dailyGroupTotal ?? 1) > 1) {
        return `Daily entry · ${formatTimeLabel(entry.createdAt)}`;
      }
      return dKey === todayKey ? 'Daily entry' : formatEntryDateLabel(dKey, todayKey);
    }
    return dKey === todayKey ? 'Today' : formatEntryDateLabel(dKey, todayKey);
  }

  return 'Untitled note';
}

export function getEntrySubtitleMeta(
  entry: JournalEntry,
  todayKey: string = getLocalDateKey()
): string {
  const parts: string[] = [];
  if (entry.kind === 'daily') {
    const dKey = getEntryDailyDateKey(entry);
    parts.push(dKey === todayKey ? 'Today' : formatEntryDateLabel(dKey, todayKey));
    parts.push('Daily');
  } else {
    parts.push('Independent');
    parts.push(formatShortTimestamp(entry.createdAt, todayKey));
  }

  if (entry.updatedAt - entry.createdAt > 60_000) {
    parts.push(`Edited ${formatShortTimestamp(entry.updatedAt, todayKey)}`);
  }

  return parts.join(' · ');
}

export function entryMatchesSearch(
  entry: JournalEntry,
  rawQuery: string,
  todayKey: string = getLocalDateKey()
): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;

  const title = entry.title?.toLowerCase() ?? '';
  const content = entry.content.toLowerCase();
  const kindLabel = entry.kind === 'daily' ? 'daily journal' : 'independent note';
  const dateLabel =
    entry.kind === 'daily'
      ? formatEntryDateLabel(getEntryDailyDateKey(entry), todayKey).toLowerCase()
      : formatShortTimestamp(entry.createdAt, todayKey).toLowerCase();
  const rawDateKey = entry.dateKey ?? '';

  return (
    title.includes(q) ||
    content.includes(q) ||
    kindLabel.includes(q) ||
    dateLabel.includes(q) ||
    rawDateKey.includes(q)
  );
}

/**
 * Merges persisted entries with the active buffer, filters by kind & search query,
 * and produces a newest-first chronological list where daily entries are grouped
 * cleanly by their calendar date and independent entries remain visually distinct.
 */
export function buildHistoryItems(
  persistedEntries: JournalEntry[],
  activeEntry: JournalEntry,
  filter: HistoryFilterMode,
  query: string,
  todayKey: string = getLocalDateKey()
): {
  items: HistoryItem[];
  availableDateKeys: string[];
  totalCount: number;
  dailyCount: number;
  independentCount: number;
} {
  const mergedMap = new Map<string, JournalEntry>();
  for (const e of persistedEntries) {
    mergedMap.set(e.id, e);
  }
  mergedMap.set(activeEntry.id, activeEntry);

  const allEntries = Array.from(mergedMap.values());
  let dailyCount = 0;
  let independentCount = 0;
  for (const e of allEntries) {
    if (e.kind === 'daily') dailyCount++;
    else independentCount++;
  }

  const filtered = allEntries.filter((entry) => {
    if (filter !== 'all' && entry.kind !== filter) return false;
    return entryMatchesSearch(entry, query, todayKey);
  });

  const dailyGroupsMap = new Map<string, JournalEntry[]>();
  const independentEntries: JournalEntry[] = [];

  for (const entry of filtered) {
    if (entry.kind === 'daily') {
      const dKey = getEntryDailyDateKey(entry);
      const list = dailyGroupsMap.get(dKey);
      if (list) list.push(entry);
      else dailyGroupsMap.set(dKey, [entry]);
    } else {
      independentEntries.push(entry);
    }
  }

  const availableDateKeys = Array.from(dailyGroupsMap.keys()).sort((a, b) =>
    b.localeCompare(a)
  );

  const items: HistoryItem[] = [];

  for (const dateKey of availableDateKeys) {
    const groupEntries = (dailyGroupsMap.get(dateKey) ?? []).sort(
      (a, b) => b.createdAt - a.createdAt
    );
    // Anchor daily groups by the latest creation time on that calendar date (or noon of dateKey)
    // so editing an older daily entry preserves its chronological date position.
    const [y, m, d] = dateKey.split('-').map(Number);
    const endOfCalendarDay = new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999).getTime();
    const latestCreatedInGroup = groupEntries.reduce(
      (max, item) => Math.max(max, item.createdAt),
      0
    );
    const sortKey = Math.min(endOfCalendarDay, latestCreatedInGroup);

    items.push({
      type: 'daily-group',
      dateKey,
      heading: formatDateHeadingLabel(dateKey, todayKey),
      entries: groupEntries,
      sortKey,
    });
  }

  for (const entry of independentEntries) {
    items.push({
      type: 'independent',
      entry,
      sortKey: entry.updatedAt,
    });
  }

  items.sort((a, b) => {
    if (b.sortKey !== a.sortKey) return b.sortKey - a.sortKey;
    if (a.type === 'daily-group' && b.type === 'daily-group') {
      return b.dateKey.localeCompare(a.dateKey);
    }
    return 0;
  });

  return {
    items,
    availableDateKeys,
    totalCount: allEntries.length,
    dailyCount,
    independentCount,
  };
}
