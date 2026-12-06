import { JournalEntry, JournallingGoal } from '../types/journal';
import { getLocalDateKey, getPreviousDateKey, parseDateKey } from './date';
import { getEntryDailyDateKey } from './entryDisplay';

export interface WeekdayActivity {
  dayIndex: number; // 0 = Mon .. 6 = Sun
  shortLabel: string;
  label: string;
  entries: number;
  words: number;
  isMostActive: boolean;
}

export interface WindowActivitySummary {
  entries: number;
  dailyEntries: number;
  independentEntries: number;
  words: number;
  activeDays: number;
}

export interface MonthlyBarPoint {
  year: number;
  monthIndex: number;
  monthKey: string;
  shortLabel: string;
  label: string;
  entries: number;
  dailyEntries: number;
  independentEntries: number;
  words: number;
}

export interface JournalOverviewStats {
  totalEntries: number;
  dailyEntriesCount: number;
  independentEntriesCount: number;
  totalWords: number;
  totalCharacters: number;
  daysJournalled: number;
  averageWordsPerEntry: number;
  averageEntriesPerWeek: number;
  currentStreak: number;
  longestStreak: number;
  weekdays: WeekdayActivity[];
  mostActiveWeekdays: string[];
  last7Days: WindowActivitySummary;
  last30Days: WindowActivitySummary;
  last12Months: WindowActivitySummary & { months: MonthlyBarPoint[] };
}

export interface CalendarDayCell {
  dateKey: string;
  dayNumber: number;
  isToday: boolean;
  isFuture: boolean;
  dailyEntries: JournalEntry[];
  independentEntries: JournalEntry[];
  entryCount: number;
  totalWords: number;
  intensity: 0 | 1 | 2 | 3 | 4;
}

export interface MonthActivityGrid {
  year: number;
  monthIndex: number;
  monthLabel: string;
  leadingEmptySlots: number;
  days: CalendarDayCell[];
  totalEntries: number;
  totalWords: number;
  activeDays: number;
}

export interface WeeklyReflectionSummary {
  startDateKey: string;
  endDateKey: string;
  rangeLabel: string;
  entriesCount: number;
  dailyCount: number;
  independentCount: number;
  totalWords: number;
  activeDays: number;
  mostActiveDay: {
    dateKey: string;
    label: string;
    words: number;
    entries: number;
  } | null;
  selectedEntries: JournalEntry[];
  questions: string[];
}

export interface MonthlyReflectionSummary {
  year: number;
  monthIndex: number;
  monthLabel: string;
  entriesCount: number;
  dailyCount: number;
  independentCount: number;
  totalWords: number;
  activeDays: number;
  previousMonthLabel: string;
  previousEntriesCount: number;
  previousTotalWords: number;
  entriesDelta: number;
  wordsDelta: number;
  notableEntries: JournalEntry[];
  prompts: string[];
}

export interface GoalProgressSummary {
  summaryText: string;
  detailText: string;
  current: number;
  target: number;
  met: boolean;
}

const WEEKDAY_META = [
  { dayIndex: 0, shortLabel: 'Mon', label: 'Monday' },
  { dayIndex: 1, shortLabel: 'Tue', label: 'Tuesday' },
  { dayIndex: 2, shortLabel: 'Wed', label: 'Wednesday' },
  { dayIndex: 3, shortLabel: 'Thu', label: 'Thursday' },
  { dayIndex: 4, shortLabel: 'Fri', label: 'Friday' },
  { dayIndex: 5, shortLabel: 'Sat', label: 'Saturday' },
  { dayIndex: 6, shortLabel: 'Sun', label: 'Sunday' },
];

function getMondayZeroWeekday(date: Date): number {
  return (date.getDay() + 6) % 7;
}

export function isCountableEntry(entry: JournalEntry): boolean {
  return entry.content.trim().length > 0 || Boolean(entry.title?.trim());
}

/**
 * Resolves the calendar date associated with an entry for activity/window grouping.
 * Daily entries use their explicit `dateKey`; independent notes use their `createdAt` date.
 */
export function getEntryActivityDateKey(entry: JournalEntry): string {
  if (entry.kind === 'daily') {
    return getEntryDailyDateKey(entry);
  }
  return getLocalDateKey(new Date(entry.createdAt));
}

function diffDaysInclusive(startDateKey: string, endDateKey: string): number {
  const start = parseDateKey(startDateKey);
  const end = parseDateKey(endDateKey);
  const utcStart = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const utcEnd = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.max(1, Math.round((utcEnd - utcStart) / 86_400_000) + 1);
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const dt = parseDateKey(dateKey);
  dt.setDate(dt.getDate() + deltaDays);
  return getLocalDateKey(dt);
}

function computeDailyStreaks(
  dailyDateKeys: Set<string>,
  todayKey: string
): { currentStreak: number; longestStreak: number } {
  if (dailyDateKeys.size === 0) {
    return { currentStreak: 0, longestStreak: 0 };
  }

  // Current streak: consecutive daily entries ending today (or yesterday if today isn't written yet)
  let currentStreak = 0;
  const yesterdayKey = getPreviousDateKey(todayKey, 1);
  let cursorKey: string | null = dailyDateKeys.has(todayKey)
    ? todayKey
    : dailyDateKeys.has(yesterdayKey)
      ? yesterdayKey
      : null;

  while (cursorKey && dailyDateKeys.has(cursorKey)) {
    currentStreak += 1;
    cursorKey = getPreviousDateKey(cursorKey, 1);
  }

  // Longest streak across all daily entry dates
  const sortedAsc = Array.from(dailyDateKeys).sort((a, b) => a.localeCompare(b));
  let longestStreak = 0;
  let run = 0;
  let prevKey: string | null = null;

  for (const key of sortedAsc) {
    if (prevKey && addDaysToDateKey(prevKey, 1) === key) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > longestStreak) {
      longestStreak = run;
    }
    prevKey = key;
  }

  return { currentStreak, longestStreak };
}

function summarizeWindow(
  entries: JournalEntry[],
  startKey: string,
  endKey: string
): WindowActivitySummary {
  let dailyEntries = 0;
  let independentEntries = 0;
  let words = 0;
  const activeDates = new Set<string>();

  for (const entry of entries) {
    const dKey = getEntryActivityDateKey(entry);
    if (dKey < startKey || dKey > endKey) continue;
    if (entry.kind === 'daily') dailyEntries += 1;
    else independentEntries += 1;
    words += entry.wordCount;
    activeDates.add(dKey);
  }

  return {
    entries: dailyEntries + independentEntries,
    dailyEntries,
    independentEntries,
    words,
    activeDays: activeDates.size,
  };
}

export function computeJournalOverview(
  allEntries: JournalEntry[],
  todayKey: string = getLocalDateKey()
): JournalOverviewStats {
  const entries = allEntries.filter(isCountableEntry);

  let dailyEntriesCount = 0;
  let independentEntriesCount = 0;
  let totalWords = 0;
  let totalCharacters = 0;

  const dailyDateKeys = new Set<string>();
  const weekdayCounts = WEEKDAY_META.map((m) => ({ ...m, entries: 0, words: 0 }));
  let earliestDateKey = todayKey;

  for (const entry of entries) {
    if (entry.kind === 'daily') {
      dailyEntriesCount += 1;
      dailyDateKeys.add(getEntryDailyDateKey(entry));
    } else {
      independentEntriesCount += 1;
    }

    totalWords += entry.wordCount;
    totalCharacters += entry.characterCount;

    const activityKey = getEntryActivityDateKey(entry);
    if (activityKey < earliestDateKey) {
      earliestDateKey = activityKey;
    }

    const wd = getMondayZeroWeekday(parseDateKey(activityKey));
    weekdayCounts[wd].entries += 1;
    weekdayCounts[wd].words += entry.wordCount;
  }

  const totalEntries = dailyEntriesCount + independentEntriesCount;
  const averageWordsPerEntry =
    totalEntries > 0 ? Math.round(totalWords / totalEntries) : 0;

  const spanDays = totalEntries > 0 ? diffDaysInclusive(earliestDateKey, todayKey) : 0;
  const spanWeeks = Math.max(1, spanDays / 7);
  const averageEntriesPerWeek =
    totalEntries > 0 ? Number((totalEntries / spanWeeks).toFixed(1)) : 0;

  // Streaks strictly track daily entries (never independent notes)
  const { currentStreak, longestStreak } = computeDailyStreaks(dailyDateKeys, todayKey);

  const maxWeekdayEntries = weekdayCounts.reduce(
    (max, item) => Math.max(max, item.entries),
    0
  );
  const maxWeekdayWords = weekdayCounts.reduce((max, item) => {
    if (item.entries === maxWeekdayEntries) return Math.max(max, item.words);
    return max;
  }, 0);

  const weekdays: WeekdayActivity[] = weekdayCounts.map((item) => ({
    ...item,
    isMostActive:
      maxWeekdayEntries > 0 &&
      item.entries === maxWeekdayEntries &&
      item.words === maxWeekdayWords,
  }));

  const mostActiveWeekdays = weekdays
    .filter((w) => w.isMostActive)
    .map((w) => w.label);

  const last7Start = getPreviousDateKey(todayKey, 6);
  const last30Start = getPreviousDateKey(todayKey, 29);

  const todayDate = parseDateKey(todayKey);
  const currentYear = todayDate.getFullYear();
  const currentMonth = todayDate.getMonth();

  // Build 12 trailing calendar months ending with today's month
  const monthBuckets: MonthlyBarPoint[] = [];
  const monthMap = new Map<string, MonthlyBarPoint>();

  for (let offset = 11; offset >= 0; offset--) {
    const dt = new Date(currentYear, currentMonth - offset, 1);
    const y = dt.getFullYear();
    const m = dt.getMonth();
    const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
    const point: MonthlyBarPoint = {
      year: y,
      monthIndex: m,
      monthKey,
      shortLabel: dt.toLocaleDateString(undefined, { month: 'short' }),
      label: dt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      entries: 0,
      dailyEntries: 0,
      independentEntries: 0,
      words: 0,
    };
    monthBuckets.push(point);
    monthMap.set(monthKey, point);
  }

  const twelveMonthsStart = `${monthBuckets[0].monthKey}-01`;
  const last12DaysSet = new Set<string>();
  let last12Daily = 0;
  let last12Indep = 0;
  let last12Words = 0;

  for (const entry of entries) {
    const activityKey = getEntryActivityDateKey(entry);
    if (activityKey < twelveMonthsStart || activityKey > todayKey) continue;
    const mKey = activityKey.slice(0, 7);
    const bucket = monthMap.get(mKey);
    if (bucket) {
      bucket.entries += 1;
      if (entry.kind === 'daily') bucket.dailyEntries += 1;
      else bucket.independentEntries += 1;
      bucket.words += entry.wordCount;
    }
    if (entry.kind === 'daily') last12Daily += 1;
    else last12Indep += 1;
    last12Words += entry.wordCount;
    last12DaysSet.add(activityKey);
  }

  return {
    totalEntries,
    dailyEntriesCount,
    independentEntriesCount,
    totalWords,
    totalCharacters,
    daysJournalled: dailyDateKeys.size,
    averageWordsPerEntry,
    averageEntriesPerWeek,
    currentStreak,
    longestStreak,
    weekdays,
    mostActiveWeekdays,
    last7Days: summarizeWindow(entries, last7Start, todayKey),
    last30Days: summarizeWindow(entries, last30Start, todayKey),
    last12Months: {
      entries: last12Daily + last12Indep,
      dailyEntries: last12Daily,
      independentEntries: last12Indep,
      words: last12Words,
      activeDays: last12DaysSet.size,
      months: monthBuckets,
    },
  };
}

function computeDayIntensity(entryCount: number, totalWords: number): 0 | 1 | 2 | 3 | 4 {
  if (entryCount === 0) return 0;
  if (totalWords >= 650 || entryCount >= 3) return 4;
  if (totalWords >= 300 || entryCount >= 2) return 3;
  if (totalWords >= 100) return 2;
  return 1;
}

export function buildMonthActivity(
  allEntries: JournalEntry[],
  year: number,
  monthIndex: number,
  todayKey: string = getLocalDateKey()
): MonthActivityGrid {
  const entries = allEntries.filter(isCountableEntry);
  const firstDay = new Date(year, monthIndex, 1);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const leadingEmptySlots = getMondayZeroWeekday(firstDay);
  const monthPrefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

  const byDate = new Map<
    string,
    { daily: JournalEntry[]; independent: JournalEntry[]; words: number }
  >();

  for (const entry of entries) {
    const key = getEntryActivityDateKey(entry);
    if (!key.startsWith(monthPrefix)) continue;
    let bucket = byDate.get(key);
    if (!bucket) {
      bucket = { daily: [], independent: [], words: 0 };
      byDate.set(key, bucket);
    }
    if (entry.kind === 'daily') bucket.daily.push(entry);
    else bucket.independent.push(entry);
    bucket.words += entry.wordCount;
  }

  const days: CalendarDayCell[] = [];
  let totalEntries = 0;
  let totalWords = 0;
  let activeDays = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = `${monthPrefix}-${String(day).padStart(2, '0')}`;
    const bucket = byDate.get(dateKey);
    const dailyEntries = (bucket?.daily ?? []).sort((a, b) => b.createdAt - a.createdAt);
    const independentEntries = (bucket?.independent ?? []).sort(
      (a, b) => b.createdAt - a.createdAt
    );
    const entryCount = dailyEntries.length + independentEntries.length;
    const words = bucket?.words ?? 0;

    if (entryCount > 0) {
      activeDays += 1;
      totalEntries += entryCount;
      totalWords += words;
    }

    days.push({
      dateKey,
      dayNumber: day,
      isToday: dateKey === todayKey,
      isFuture: dateKey > todayKey,
      dailyEntries,
      independentEntries,
      entryCount,
      totalWords: words,
      intensity: computeDayIntensity(entryCount, words),
    });
  }

  return {
    year,
    monthIndex,
    monthLabel: firstDay.toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
    }),
    leadingEmptySlots,
    days,
    totalEntries,
    totalWords,
    activeDays,
  };
}

export function getWeekBoundsForDate(
  anchorDateKey: string,
  weekOffset: number = 0
): { startDateKey: string; endDateKey: string } {
  const anchor = parseDateKey(anchorDateKey);
  anchor.setDate(anchor.getDate() + weekOffset * 7);
  const mondayOffset = getMondayZeroWeekday(anchor);
  const start = new Date(anchor);
  start.setDate(anchor.getDate() - mondayOffset);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return {
    startDateKey: getLocalDateKey(start),
    endDateKey: getLocalDateKey(end),
  };
}

function formatWeekRangeLabel(startDateKey: string, endDateKey: string): string {
  const s = parseDateKey(startDateKey);
  const e = parseDateKey(endDateKey);
  const sameYear = s.getFullYear() === e.getFullYear();
  const sameMonth = sameYear && s.getMonth() === e.getMonth();

  if (sameMonth) {
    const startPart = s.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const yearPart = e.getFullYear();
    return `${startPart} – ${e.getDate()}, ${yearPart}`;
  }
  const startStr = s.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const endStr = e.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${startStr} – ${endStr}`;
}

export function computeWeeklyReflection(
  allEntries: JournalEntry[],
  weekOffset: number = 0,
  todayKey: string = getLocalDateKey()
): WeeklyReflectionSummary {
  const entries = allEntries.filter(isCountableEntry);
  const { startDateKey, endDateKey } = getWeekBoundsForDate(todayKey, weekOffset);

  const weekEntries = entries.filter((entry) => {
    const dKey = getEntryActivityDateKey(entry);
    return dKey >= startDateKey && dKey <= endDateKey;
  });

  let dailyCount = 0;
  let independentCount = 0;
  let totalWords = 0;
  const byDay = new Map<string, { words: number; entries: number }>();

  for (const entry of weekEntries) {
    if (entry.kind === 'daily') dailyCount += 1;
    else independentCount += 1;
    totalWords += entry.wordCount;
    const dKey = getEntryActivityDateKey(entry);
    const cur = byDay.get(dKey) ?? { words: 0, entries: 0 };
    cur.words += entry.wordCount;
    cur.entries += 1;
    byDay.set(dKey, cur);
  }

  let mostActiveDay: WeeklyReflectionSummary['mostActiveDay'] = null;
  for (const [dKey, info] of byDay.entries()) {
    if (
      !mostActiveDay ||
      info.words > mostActiveDay.words ||
      (info.words === mostActiveDay.words && info.entries > mostActiveDay.entries)
    ) {
      mostActiveDay = {
        dateKey: dKey,
        label: parseDateKey(dKey).toLocaleDateString(undefined, {
          weekday: 'long',
          month: 'short',
          day: 'numeric',
        }),
        words: info.words,
        entries: info.entries,
      };
    }
  }

  const selectedEntries = [...weekEntries]
    .sort((a, b) => {
      if (b.wordCount !== a.wordCount) return b.wordCount - a.wordCount;
      return b.updatedAt - a.updatedAt;
    })
    .slice(0, 4);

  const questions =
    weekEntries.length === 0
      ? [
          'What stood out in your memory from this week, even if it was never written down?',
          'If you captured one honest paragraph about these seven days, where would it begin?',
          'What deserves your quiet attention in the week ahead?',
        ]
      : [
          'Re-reading your words from this week, what moment feels worth holding onto?',
          'Did anything surprise you as you look back across these pages?',
          'What is still unfinished or ready for a fresh page next week?',
        ];

  return {
    startDateKey,
    endDateKey,
    rangeLabel: formatWeekRangeLabel(startDateKey, endDateKey),
    entriesCount: weekEntries.length,
    dailyCount,
    independentCount,
    totalWords,
    activeDays: byDay.size,
    mostActiveDay,
    selectedEntries,
    questions,
  };
}

export function computeMonthlyReflection(
  allEntries: JournalEntry[],
  year: number,
  monthIndex: number
): MonthlyReflectionSummary {
  const entries = allEntries.filter(isCountableEntry);
  const curDate = new Date(year, monthIndex, 1);
  const prevDate = new Date(year, monthIndex - 1, 1);

  const curPrefix = `${curDate.getFullYear()}-${String(curDate.getMonth() + 1).padStart(2, '0')}`;
  const prevPrefix = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  const monthEntries: JournalEntry[] = [];
  let dailyCount = 0;
  let independentCount = 0;
  let totalWords = 0;
  const activeDates = new Set<string>();

  let previousEntriesCount = 0;
  let previousTotalWords = 0;

  for (const entry of entries) {
    const key = getEntryActivityDateKey(entry);
    if (key.startsWith(curPrefix)) {
      monthEntries.push(entry);
      if (entry.kind === 'daily') dailyCount += 1;
      else independentCount += 1;
      totalWords += entry.wordCount;
      activeDates.add(key);
    } else if (key.startsWith(prevPrefix)) {
      previousEntriesCount += 1;
      previousTotalWords += entry.wordCount;
    }
  }

  // Notable entries: titled entries and longest writings, deduplicated
  const notableEntries = [...monthEntries]
    .sort((a, b) => {
      const aTitled = a.title?.trim() ? 1 : 0;
      const bTitled = b.title?.trim() ? 1 : 0;
      if (b.wordCount !== a.wordCount) return b.wordCount - a.wordCount;
      if (bTitled !== aTitled) return bTitled - aTitled;
      return b.updatedAt - a.updatedAt;
    })
    .slice(0, 4);

  const prompts =
    monthEntries.length === 0
      ? [
          `What defined ${curDate.toLocaleDateString(undefined, { month: 'long' })} for you outside the page?`,
          'Which conversation, place, or quiet shift from this month do you want to remember later?',
          'What would feel grounding to carry into next month?',
        ]
      : [
          `Looking over ${curDate.toLocaleDateString(undefined, { month: 'long' })}, which entry feels most true to how the month actually felt?`,
          'What question or subject kept returning to the surface in your writing?',
          'What small detail from this month would you thank yourself for remembering a year from now?',
        ];

  return {
    year: curDate.getFullYear(),
    monthIndex: curDate.getMonth(),
    monthLabel: curDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    entriesCount: monthEntries.length,
    dailyCount,
    independentCount,
    totalWords,
    activeDays: activeDates.size,
    previousMonthLabel: prevDate.toLocaleDateString(undefined, { month: 'long' }),
    previousEntriesCount,
    previousTotalWords,
    entriesDelta: monthEntries.length - previousEntriesCount,
    wordsDelta: totalWords - previousTotalWords,
    notableEntries,
    prompts,
  };
}

export function computeGoalProgress(
  allEntries: JournalEntry[],
  goal: JournallingGoal,
  todayKey: string = getLocalDateKey()
): GoalProgressSummary {
  const entries = allEntries.filter(isCountableEntry);
  const target = Math.max(1, Math.round(goal.target));
  const { startDateKey, endDateKey } = getWeekBoundsForDate(todayKey, 0);

  const weekEntries = entries.filter((entry) => {
    const key = getEntryActivityDateKey(entry);
    return key >= startDateKey && key <= endDateKey;
  });

  if (goal.type === 'days_per_week') {
    const activeDates = new Set(weekEntries.map(getEntryActivityDateKey));
    const current = activeDates.size;
    const met = current >= target;
    return {
      current,
      target,
      met,
      summaryText: `${current} of ${target} ${target === 1 ? 'day' : 'days'} this week`,
      detailText: met
        ? 'Weekly rhythm reached.'
        : 'Every page counts toward your rhythm.',
    };
  }

  if (goal.type === 'entries_per_week') {
    const current = weekEntries.length;
    const met = current >= target;
    return {
      current,
      target,
      met,
      summaryText: `${current} of ${target} ${target === 1 ? 'entry' : 'entries'} this week`,
      detailText: met
        ? 'Weekly writing intention reached.'
        : 'Write whenever a thought feels ready.',
    };
  }

  // words_per_entry: average words across entries written this week (or overall if none yet this week)
  const sample = weekEntries.length > 0 ? weekEntries : entries;
  const totalWords = sample.reduce((sum, e) => sum + e.wordCount, 0);
  const avg = sample.length > 0 ? Math.round(totalWords / sample.length) : 0;
  const metCount = weekEntries.filter((e) => e.wordCount >= target).length;

  return {
    current: avg,
    target,
    met: avg >= target && sample.length > 0,
    summaryText:
      sample.length > 0
        ? `${avg} avg words per entry · target ${target}`
        : `Target ${target} words per entry`,
    detailText:
      weekEntries.length > 0
        ? `${metCount} ${metCount === 1 ? 'entry' : 'entries'} of ${target}+ words this week.`
        : 'A gentle guide for depth rather than speed.',
  };
}
