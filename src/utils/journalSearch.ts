import { JournalEntry } from '../types/journal';
import {
  formatEntryDateLabel,
  formatShortTimestamp,
  getLocalDateKey,
  getPreviousDateKey,
} from './date';
import { getEntryDailyDateKey, getEntryDisplayTitle } from './entryDisplay';

export interface TextRange {
  start: number;
  end: number;
}

export interface SearchExcerptSegment {
  text: string;
  isMatch: boolean;
}

export interface JournalSearchResult {
  entry: JournalEntry;
  displayTitle: string;
  dateLabel: string;
  kindLabel: string;
  score: number;
  matches: TextRange[];
  matchedQuery: string;
  excerptSegments: SearchExcerptSegment[];
  titleMatched: boolean;
}

interface IndexedEntryRecord {
  entry: JournalEntry;
  updatedAt: number;
  titleText: string;
  titleLower: string;
  contentLower: string;
  dateKeyLower: string;
  dateLabelLower: string;
  kindLower: string;
}

/**
 * Finds all case-insensitive non-overlapping occurrences of `needleLower` in `haystackLower`.
 */
export function findAllCaseInsensitiveMatches(
  text: string,
  query: string,
  maxMatches: number = 250
): TextRange[] {
  const trimmed = query.trim();
  if (!trimmed || !text) return [];

  const haystack = text.toLowerCase();
  const needle = trimmed.toLowerCase();
  const ranges: TextRange[] = [];
  let cursor = 0;

  while (cursor <= haystack.length - needle.length && ranges.length < maxMatches) {
    const idx = haystack.indexOf(needle, cursor);
    if (idx === -1) break;
    ranges.push({ start: idx, end: idx + needle.length });
    cursor = idx + Math.max(1, needle.length);
  }

  return ranges;
}

/**
 * Builds highlighted excerpt segments around the primary match in `content`,
 * or falls back to the opening text if the match occurred only in the title.
 */
export function buildHighlightedExcerpt(
  content: string,
  matches: TextRange[],
  maxLength: number = 116
): SearchExcerptSegment[] {
  if (!content.trim()) {
    return [{ text: 'Empty page', isMatch: false }];
  }

  if (matches.length === 0) {
    const clean = content.replace(/\s+/g, ' ').trim();
    const truncated =
      clean.length <= maxLength ? clean : `${clean.slice(0, maxLength - 1).trimEnd()}…`;
    return [{ text: truncated, isMatch: false }];
  }

  const first = matches[0];
  const matchLen = first.end - first.start;
  const contextBefore = Math.max(20, Math.floor((maxLength - matchLen) * 0.42));
  const rawStart = Math.max(0, first.start - contextBefore);
  const rawEnd = Math.min(content.length, rawStart + maxLength);
  const adjustedStart =
    rawEnd === content.length ? Math.max(0, rawEnd - maxLength) : rawStart;

  // Snap window start cleanly to word boundary when trimmed on the left
  let windowStart = adjustedStart;
  if (windowStart > 0) {
    const prevSpace = content.lastIndexOf(' ', windowStart + 10);
    if (prevSpace > windowStart - 8 && prevSpace < first.start) {
      windowStart = prevSpace + 1;
    }
  }

  const windowEnd = Math.min(content.length, windowStart + maxLength);
  const segments: SearchExcerptSegment[] = [];

  const sanitize = (slice: string) => slice.replace(/[\r\n]+/g, ' ');

  if (windowStart > 0) {
    segments.push({ text: '…', isMatch: false });
  }

  let cursor = windowStart;
  for (const m of matches) {
    if (m.end <= windowStart) continue;
    if (m.start >= windowEnd) break;

    const clampedStart = Math.max(windowStart, m.start);
    const clampedEnd = Math.min(windowEnd, m.end);

    if (clampedStart > cursor) {
      segments.push({ text: sanitize(content.slice(cursor, clampedStart)), isMatch: false });
    }
    if (clampedEnd > clampedStart) {
      segments.push({
        text: sanitize(content.slice(clampedStart, clampedEnd)),
        isMatch: true,
      });
    }
    cursor = clampedEnd;
  }

  if (cursor < windowEnd) {
    segments.push({ text: sanitize(content.slice(cursor, windowEnd)), isMatch: false });
  }

  if (windowEnd < content.length) {
    segments.push({ text: '…', isMatch: false });
  }

  return segments;
}

/**
 * Attempts to parse natural user date queries (YYYY-MM-DD, today, yesterday,
 * "6 dec", "dec 6", "december 5 2026", "12/05/2026") into a local YYYY-MM-DD key.
 */
export function parseSearchDateQuery(
  rawQuery: string,
  todayKey: string = getLocalDateKey()
): string | null {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return null;

  if (q === 'today') return todayKey;
  if (q === 'yesterday') return getPreviousDateKey(todayKey, 1);

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(q);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) {
      return getLocalDateKey(dt);
    }
    return null;
  }

  // Month name patterns like "6 dec", "dec 6", "december 6 2026"
  const monthNames = [
    'jan',
    'feb',
    'mar',
    'apr',
    'may',
    'jun',
    'jul',
    'aug',
    'sep',
    'oct',
    'nov',
    'dec',
  ];
  const currentYear = Number(todayKey.slice(0, 4));

  const dayFirst = /^(\d{1,2})\s+([a-z]{3,9})(?:\s+(\d{4}))?$/.exec(q);
  if (dayFirst) {
    const day = Number(dayFirst[1]);
    const mIdx = monthNames.findIndex((m) => dayFirst[2].startsWith(m));
    const year = dayFirst[3] ? Number(dayFirst[3]) : currentYear;
    if (mIdx !== -1 && day >= 1 && day <= 31) {
      const dt = new Date(year, mIdx, day);
      if (dt.getFullYear() === year && dt.getMonth() === mIdx && dt.getDate() === day) {
        return getLocalDateKey(dt);
      }
    }
  }

  const monthFirst = /^([a-z]{3,9})\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(q);
  if (monthFirst) {
    const mIdx = monthNames.findIndex((m) => monthFirst[1].startsWith(m));
    const day = Number(monthFirst[2]);
    const year = monthFirst[3] ? Number(monthFirst[3]) : currentYear;
    if (mIdx !== -1 && day >= 1 && day <= 31) {
      const dt = new Date(year, mIdx, day);
      if (dt.getFullYear() === year && dt.getMonth() === mIdx && dt.getDate() === day) {
        return getLocalDateKey(dt);
      }
    }
  }

  return null;
}

/**
 * Incremental local full-text search index over journal entries.
 * Re-indexes only entries whose `updatedAt` or object reference changed.
 */
export class JournalSearchIndex {
  private records = new Map<string, IndexedEntryRecord>();
  private lastTodayKey = '';

  sync(entries: JournalEntry[], todayKey: string = getLocalDateKey()): void {
    const todayChanged = this.lastTodayKey !== todayKey;
    this.lastTodayKey = todayKey;

    const seenIds = new Set<string>();
    for (const entry of entries) {
      seenIds.add(entry.id);
      const existing = this.records.get(entry.id);
      if (
        !todayChanged &&
        existing &&
        existing.entry === entry &&
        existing.updatedAt === entry.updatedAt
      ) {
        continue;
      }

      const displayTitle = getEntryDisplayTitle(entry, todayKey);
      const customTitle = entry.title?.trim() ?? '';
      const dateLabel =
        entry.kind === 'daily'
          ? formatEntryDateLabel(getEntryDailyDateKey(entry), todayKey)
          : formatShortTimestamp(entry.createdAt, todayKey);

      this.records.set(entry.id, {
        entry,
        updatedAt: entry.updatedAt,
        titleText: customTitle || displayTitle,
        titleLower: customTitle.toLowerCase(),
        contentLower: entry.content.toLowerCase(),
        dateKeyLower: (entry.dateKey ?? '').toLowerCase(),
        dateLabelLower: dateLabel.toLowerCase(),
        kindLower: entry.kind === 'daily' ? 'daily' : 'independent note',
      });
    }

    for (const id of this.records.keys()) {
      if (!seenIds.has(id)) {
        this.records.delete(id);
      }
    }
  }

  search(
    rawQuery: string,
    options: { todayKey?: string; limit?: number } = {}
  ): JournalSearchResult[] {
    const todayKey = options.todayKey ?? getLocalDateKey();
    const limit = options.limit ?? 30;
    const trimmed = rawQuery.trim();
    if (!trimmed) return [];

    const qLower = trimmed.toLowerCase();
    const tokens = qLower.split(/\s+/).filter(Boolean);
    const results: JournalSearchResult[] = [];

    for (const rec of this.records.values()) {
      const { entry, titleLower, contentLower, dateKeyLower, dateLabelLower, kindLower } = rec;

      const titleMatchIdx = titleLower.indexOf(qLower);
      const contentMatchIdx = contentLower.indexOf(qLower);
      const dateMatched =
        dateKeyLower.includes(qLower) || dateLabelLower.includes(qLower);

      let tokenMatchFallback = false;
      let primaryToken = trimmed;

      if (titleMatchIdx === -1 && contentMatchIdx === -1 && !dateMatched) {
        if (tokens.length <= 1) continue;
        const allTokensPresent = tokens.every(
          (tok) =>
            titleLower.includes(tok) ||
            contentLower.includes(tok) ||
            dateLabelLower.includes(tok) ||
            kindLower.includes(tok)
        );
        if (!allTokensPresent) continue;
        tokenMatchFallback = true;
        // Pick longest token found in content for match highlighting/navigation
        const contentTok = [...tokens]
          .sort((a, b) => b.length - a.length)
          .find((tok) => contentLower.includes(tok));
        primaryToken = contentTok ?? tokens[0];
      }

      const matchedQuery = tokenMatchFallback ? primaryToken : trimmed;
      const matches = findAllCaseInsensitiveMatches(
        entry.content,
        matchedQuery
      );

      let score = 0;
      if (titleMatchIdx === 0) score += 140;
      else if (titleMatchIdx > 0) score += 95;

      if (contentMatchIdx === 0) score += 75;
      else if (contentMatchIdx > 0) score += 55;

      if (matches.length > 0) {
        score += Math.min(25, matches.length * 4);
      }
      if (dateMatched) score += 30;
      if (tokenMatchFallback) score += 20;

      // Subtle recency tie-breaker (normalized to ~0..10)
      score += Math.min(10, entry.updatedAt / 1e12);

      const displayTitle = getEntryDisplayTitle(entry, todayKey);
      const dateLabel =
        entry.kind === 'daily'
          ? formatEntryDateLabel(getEntryDailyDateKey(entry), todayKey)
          : formatShortTimestamp(entry.createdAt, todayKey);

      results.push({
        entry,
        displayTitle,
        dateLabel,
        kindLabel: entry.kind === 'daily' ? 'Daily' : 'Independent',
        score,
        matches,
        matchedQuery,
        excerptSegments: buildHighlightedExcerpt(entry.content, matches),
        titleMatched: titleMatchIdx !== -1,
      });
    }

    results.sort((a, b) => {
      if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
      return b.entry.updatedAt - a.entry.updatedAt;
    });

    return results.slice(0, limit);
  }
}
