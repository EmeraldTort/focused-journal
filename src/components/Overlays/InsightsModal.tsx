import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw, X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import {
  EntryKind,
  JournalEntry,
  JournallingGoal,
  JournallingGoalType,
  ThemeMode,
} from '../../types/journal';
import { formatDateHeadingLabel, formatTimeLabel, getLocalDateKey } from '../../utils/date';
import { isDarkTheme } from '../../utils/editorAppearance';
import { getEntryDisplayTitle } from '../../utils/entryDisplay';
import {
  buildMonthActivity,
  computeGoalProgress,
  computeJournalOverview,
  computeMonthlyReflection,
  computeWeeklyReflection,
} from '../../utils/journalInsights';
import { getEntryExcerpt } from '../../utils/textMetrics';
import {
  pickNextPrompt,
  PROMPT_CATEGORIES,
  PromptCategory,
  WritingPromptItem,
} from '../../utils/writingPrompts';

export type InsightsTab = 'overview' | 'activity' | 'reflections' | 'prompts';
export type ReflectionPeriod = 'weekly' | 'monthly';

interface InsightsModalProps {
  isOpen: boolean;
  initialTab: InsightsTab;
  initialReflectionPeriod?: ReflectionPeriod;
  entries: JournalEntry[];
  goal: JournallingGoal;
  cursorColor: string;
  theme: ThemeMode;
  onUpdateGoal: (goal: JournallingGoal) => void;
  onOpenEntry: (entry: JournalEntry) => void;
  onCreateDailyForDate: (dateKey: string) => void;
  onStartWritingFromPrompt: (prompt: WritingPromptItem, kind: EntryKind) => void;
  onClose: () => void;
}

function rgbaFromHex(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  return `rgba(255, 57, 57, ${alpha})`;
}

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const InsightsModal: React.FC<InsightsModalProps> = ({
  isOpen,
  initialTab,
  initialReflectionPeriod = 'weekly',
  entries,
  goal,
  cursorColor,
  theme,
  onUpdateGoal,
  onOpenEntry,
  onCreateDailyForDate,
  onStartWritingFromPrompt,
  onClose,
}) => {
  const todayKey = getLocalDateKey();
  const todayParts = useMemo(() => {
    const [y, m] = todayKey.split('-').map(Number);
    return { year: y, monthIndex: (m || 1) - 1 };
  }, [todayKey]);

  const [activeTab, setActiveTab] = useState<InsightsTab>(initialTab);
  const [reflectionPeriod, setReflectionPeriod] = useState<ReflectionPeriod>(
    initialReflectionPeriod
  );
  const [weekOffset, setWeekOffset] = useState<number>(0);

  const [calendarMonth, setCalendarMonth] = useState<{ year: number; monthIndex: number }>({
    year: todayParts.year,
    monthIndex: todayParts.monthIndex,
  });
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  const [reflectionMonth, setReflectionMonth] = useState<{ year: number; monthIndex: number }>({
    year: todayParts.year,
    monthIndex: todayParts.monthIndex,
  });

  // Goal inline editing state
  const [isEditingGoal, setIsEditingGoal] = useState<boolean>(false);
  const [draftGoalType, setDraftGoalType] = useState<JournallingGoalType>(goal.type);
  const [draftGoalTarget, setDraftGoalTarget] = useState<number>(goal.target);

  // Prompts state
  const [promptCategory, setPromptCategory] = useState<PromptCategory | 'All'>('All');
  const [currentPrompt, setCurrentPrompt] = useState<WritingPromptItem>(() =>
    pickNextPrompt('All')
  );
  const modalPanelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(isOpen, modalPanelRef);

  // Sync initial tab & period cleanly whenever modal opens
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setReflectionPeriod(initialReflectionPeriod);
      setIsEditingGoal(false);
      setDraftGoalType(goal.type);
      setDraftGoalTarget(goal.target);
    }
  }, [isOpen, initialTab, initialReflectionPeriod, goal.type, goal.target]);

  const overview = useMemo(
    () => (isOpen ? computeJournalOverview(entries, todayKey) : null),
    [isOpen, entries, todayKey]
  );

  const monthGrid = useMemo(
    () =>
      isOpen
        ? buildMonthActivity(entries, calendarMonth.year, calendarMonth.monthIndex, todayKey)
        : null,
    [isOpen, entries, calendarMonth.year, calendarMonth.monthIndex, todayKey]
  );

  const weeklyReflection = useMemo(
    () => (isOpen ? computeWeeklyReflection(entries, weekOffset, todayKey) : null),
    [isOpen, entries, weekOffset, todayKey]
  );

  const monthlyReflection = useMemo(
    () =>
      isOpen
        ? computeMonthlyReflection(
            entries,
            reflectionMonth.year,
            reflectionMonth.monthIndex
          )
        : null,
    [isOpen, entries, reflectionMonth.year, reflectionMonth.monthIndex]
  );

  const goalProgress = useMemo(
    () => (isOpen && goal.enabled ? computeGoalProgress(entries, goal, todayKey) : null),
    [isOpen, entries, goal, todayKey]
  );

  if (!isOpen || !overview || !monthGrid || !weeklyReflection || !monthlyReflection) {
    return null;
  }

  const isDark = isDarkTheme(theme);

  const shiftMonth = (
    current: { year: number; monthIndex: number },
    delta: number
  ): { year: number; monthIndex: number } => {
    const dt = new Date(current.year, current.monthIndex + delta, 1);
    return { year: dt.getFullYear(), monthIndex: dt.getMonth() };
  };

  const isViewingCurrentCalendarMonth =
    calendarMonth.year === todayParts.year && calendarMonth.monthIndex === todayParts.monthIndex;

  const isViewingCurrentReflectionMonth =
    reflectionMonth.year === todayParts.year &&
    reflectionMonth.monthIndex === todayParts.monthIndex;

  const selectedDayCell =
    monthGrid.days.find((d) => d.dateKey === selectedDateKey) ??
    monthGrid.days.find((d) => d.isToday) ??
    monthGrid.days[0];

  const getIntensityFill = (intensity: 0 | 1 | 2 | 3 | 4): string => {
    if (intensity === 0) return 'var(--bg-surface)';
    const alphas: Record<1 | 2 | 3 | 4, number> = isDark
      ? { 1: 0.2, 2: 0.38, 3: 0.6, 4: 0.85 }
      : { 1: 0.16, 2: 0.32, 3: 0.54, 4: 0.78 };
    return rgbaFromHex(cursorColor, alphas[intensity]);
  };

  const handlePromptCategoryChange = (nextCategory: PromptCategory | 'All') => {
    setPromptCategory(nextCategory);
    setCurrentPrompt(pickNextPrompt(nextCategory, currentPrompt.id));
  };

  const handleSaveGoal = (e: React.FormEvent) => {
    e.preventDefault();
    const clampedTarget =
      draftGoalType === 'days_per_week'
        ? Math.max(1, Math.min(7, Math.round(draftGoalTarget)))
        : draftGoalType === 'entries_per_week'
          ? Math.max(1, Math.min(30, Math.round(draftGoalTarget)))
          : Math.max(25, Math.min(5000, Math.round(draftGoalTarget)));

    onUpdateGoal({
      enabled: true,
      type: draftGoalType,
      target: clampedTarget,
    });
    setIsEditingGoal(false);
  };

  const handleGoalTypeSelect = (nextType: JournallingGoalType) => {
    setDraftGoalType(nextType);
    if (nextType === 'days_per_week') setDraftGoalTarget(3);
    else if (nextType === 'entries_per_week') setDraftGoalTarget(4);
    else setDraftGoalTarget(250);
  };

  const maxMonthlyWords = overview.last12Months.months.reduce(
    (max, pt) => Math.max(max, pt.words),
    0
  );
  const maxWeekdayCount = overview.weekdays.reduce(
    (max, wd) => Math.max(max, wd.entries),
    0
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-6 meridian-modal-backdrop"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.45)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="meridian-insights-title"
    >
      <div
        ref={modalPanelRef}
        tabIndex={-1}
        className="w-full max-w-3xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[88vh] flex flex-col rounded-lg overflow-hidden meridian-palette-enter meridian-modal-surface"
        style={{
          backgroundColor: 'var(--bg-elevated)',
          border: '1px solid var(--border-hairline)',
          color: 'var(--text-primary)',
        }}
      >
        {/* Header */}
        <div
          className="px-5 sm:px-6 pt-4 sm:pt-5 pb-0 border-b shrink-0"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex items-center justify-between gap-4 pb-4">
            <div className="min-w-0">
              <h2 id="meridian-insights-title" className="text-base font-medium tracking-tight">
                Insights & reflection
              </h2>
              <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {overview.totalEntries} {overview.totalEntries === 1 ? 'entry' : 'entries'} ·{' '}
                {overview.daysJournalled}{' '}
                {overview.daysJournalled === 1 ? 'day journalled' : 'days journalled'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close insights"
              className="inline-flex items-center justify-center min-h-10 min-w-10 -mr-2 opacity-60 hover:opacity-100 transition-opacity rounded-sm"
              style={{ color: 'var(--text-primary)' }}
            >
              <X className="w-4 h-4" strokeWidth={1.6} />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Insights sections"
            className="flex items-center gap-6 overflow-x-auto"
          >
            {(
              [
                { id: 'overview', label: 'Overview' },
                { id: 'activity', label: 'Activity' },
                { id: 'reflections', label: 'Reflections' },
                { id: 'prompts', label: 'Prompts' },
              ] as const
            ).map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`meridian-insights-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`meridian-insights-panel-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className="pb-3 min-h-10 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                  style={{
                    color: selected ? 'var(--text-primary)' : 'var(--text-muted)',
                    borderBottom: selected
                      ? `1.5px solid ${cursorColor}`
                      : '1.5px solid transparent',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div
          id={`meridian-insights-panel-${activeTab}`}
          role="tabpanel"
          aria-labelledby={`meridian-insights-tab-${activeTab}`}
          className="flex-1 overflow-y-auto meridian-scroll px-5 sm:px-6 py-5 sm:py-6 space-y-8"
        >
          {activeTab === 'overview' && (
            <>
              {overview.totalEntries === 0 && (
                <div
                  className="pb-6 border-b flex items-center justify-between gap-4 flex-wrap"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div className="space-y-1">
                    <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                      Your journal statistics will appear here once you begin writing.
                    </p>
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Everything is calculated locally in your browser from your saved entries.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onCreateDailyForDate(todayKey);
                    }}
                    className="px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--text-primary)',
                      color: 'var(--bg-canvas)',
                    }}
                  >
                    Begin writing today
                  </button>
                </div>
              )}

              {/* Primary Statistics Grid */}
              <section aria-label="Overall writing statistics">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-6">
                  <div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Total entries
                    </div>
                    <div className="mt-1 text-2xl font-normal tracking-tight tabular-nums">
                      {overview.totalEntries}
                    </div>
                    <div
                      className="mt-1 text-xs tabular-nums"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {overview.dailyEntriesCount} daily · {overview.independentEntriesCount}{' '}
                      independent
                    </div>
                  </div>

                  <div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Words written
                    </div>
                    <div className="mt-1 text-2xl font-normal tracking-tight tabular-nums">
                      {overview.totalWords.toLocaleString()}
                    </div>
                    <div
                      className="mt-1 text-xs tabular-nums"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {overview.totalCharacters.toLocaleString()} characters
                    </div>
                  </div>

                  <div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Days journalled
                    </div>
                    <div className="mt-1 text-2xl font-normal tracking-tight tabular-nums">
                      {overview.daysJournalled}
                    </div>
                    <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      Daily entry dates
                    </div>
                  </div>

                  <div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Average per entry
                    </div>
                    <div className="mt-1 text-2xl font-normal tracking-tight tabular-nums">
                      {overview.averageWordsPerEntry.toLocaleString()}
                    </div>
                    <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      words
                    </div>
                  </div>

                  <div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Weekly pace
                    </div>
                    <div className="mt-1 text-2xl font-normal tracking-tight tabular-nums">
                      {overview.averageEntriesPerWeek}
                    </div>
                    <div className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      entries per week
                    </div>
                  </div>

                  <div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Daily continuity
                    </div>
                    <div className="mt-1 text-2xl font-normal tracking-tight tabular-nums">
                      {overview.currentStreak}
                      <span className="text-sm font-normal ml-1" style={{ color: 'var(--text-muted)' }}>
                        {overview.currentStreak === 1 ? 'day' : 'days'}
                      </span>
                    </div>
                    <div
                      className="mt-1 text-xs tabular-nums"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Longest {overview.longestStreak}{' '}
                      {overview.longestStreak === 1 ? 'day' : 'days'} (daily only)
                    </div>
                  </div>
                </div>
              </section>

              {/* Past 7 days, 30 days, 12 months */}
              <section
                aria-label="Recent activity windows"
                className="pt-6 border-t space-y-5"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <h3 className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Recent activity
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                  {[
                    { label: 'Past 7 days', data: overview.last7Days },
                    { label: 'Past 30 days', data: overview.last30Days },
                    { label: 'Past 12 months', data: overview.last12Months },
                  ].map((win) => (
                    <div
                      key={win.label}
                      className="py-3 px-4 rounded-md"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {win.label}
                      </div>
                      <div className="mt-1.5 text-sm font-medium tabular-nums">
                        {win.data.entries} {win.data.entries === 1 ? 'entry' : 'entries'} ·{' '}
                        {win.data.words.toLocaleString()} words
                      </div>
                      <div
                        className="mt-1 text-xs tabular-nums"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {win.data.activeDays} active {win.data.activeDays === 1 ? 'day' : 'days'}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Quiet 12-Month Strip */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-2.5">
                    <span style={{ color: 'var(--text-muted)' }}>12-month rhythm</span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      Click any month to inspect
                    </span>
                  </div>
                  <div className="grid grid-cols-12 gap-1.5 items-end h-20 pt-2">
                    {overview.last12Months.months.map((pt) => {
                      const heightPct =
                        maxMonthlyWords > 0 && pt.words > 0
                          ? Math.max(14, Math.round((pt.words / maxMonthlyWords) * 100))
                          : 6;
                      return (
                        <button
                          key={pt.monthKey}
                          type="button"
                          onClick={() => {
                            setCalendarMonth({ year: pt.year, monthIndex: pt.monthIndex });
                            setSelectedDateKey(`${pt.monthKey}-01`);
                            setActiveTab('activity');
                          }}
                          title={`${pt.label}: ${pt.entries} ${
                            pt.entries === 1 ? 'entry' : 'entries'
                          }, ${pt.words.toLocaleString()} words`}
                          className="group flex flex-col items-center justify-end h-full gap-1.5 rounded-sm"
                        >
                          <div className="w-full flex-1 flex items-end">
                            <div
                              className="w-full rounded-sm transition-opacity group-hover:opacity-100"
                              style={{
                                height: `${heightPct}%`,
                                backgroundColor:
                                  pt.words > 0
                                    ? rgbaFromHex(cursorColor, isDark ? 0.65 : 0.6)
                                    : 'var(--bg-surface)',
                                opacity: pt.words > 0 ? 0.85 : 1,
                              }}
                            />
                          </div>
                          <span
                            className="text-[10px] tabular-nums"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {pt.shortLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>

              {/* Most active days of week */}
              <section
                aria-label="Most active days of the week"
                className="pt-6 border-t space-y-4"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="flex items-baseline justify-between gap-4 flex-wrap">
                  <h3 className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                    Days of the week
                  </h3>
                  {overview.mostActiveWeekdays.length > 0 && (
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Most active: {overview.mostActiveWeekdays.join(', ')}
                    </span>
                  )}
                </div>

                <div className="space-y-2.5">
                  {overview.weekdays.map((wd) => {
                    const widthPct =
                      maxWeekdayCount > 0 && wd.entries > 0
                        ? Math.max(8, Math.round((wd.entries / maxWeekdayCount) * 100))
                        : 0;
                    return (
                      <div key={wd.dayIndex} className="flex items-center gap-3 text-xs">
                        <span
                          className="w-9 shrink-0"
                          style={{
                            color: wd.isMostActive
                              ? 'var(--text-primary)'
                              : 'var(--text-secondary)',
                          }}
                        >
                          {wd.shortLabel}
                        </span>
                        <div
                          className="flex-1 h-1.5 rounded-full overflow-hidden"
                          style={{ backgroundColor: 'var(--bg-surface)' }}
                        >
                          {widthPct > 0 && (
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${widthPct}%`,
                                backgroundColor: wd.isMostActive
                                  ? cursorColor
                                  : rgbaFromHex(cursorColor, isDark ? 0.45 : 0.4),
                              }}
                            />
                          )}
                        </div>
                        <span
                          className="w-28 text-right tabular-nums shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {wd.entries} {wd.entries === 1 ? 'entry' : 'entries'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Personal Journalling Goal */}
              <section
                aria-label="Personal journalling goal"
                className="pt-6 border-t space-y-3"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h3 className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Personal intention
                    </h3>
                    <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                      Optional rhythm guide — adjust or turn off anytime
                    </p>
                  </div>

                  {!isEditingGoal && (
                    <div className="flex items-center gap-3 text-xs shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setDraftGoalType(goal.type);
                          setDraftGoalTarget(goal.target);
                          setIsEditingGoal(true);
                        }}
                        className="hover:underline underline-offset-4"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {goal.enabled ? 'Edit goal' : 'Set a goal'}
                      </button>
                      {goal.enabled && (
                        <button
                          type="button"
                          onClick={() => onUpdateGoal({ ...goal, enabled: false })}
                          className="hover:underline underline-offset-4"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Disable
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {!goal.enabled && !isEditingGoal && (
                  <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    No intention active — keep writing freely, or set a gentle weekly cadence above.
                  </p>
                )}

                {goal.enabled && goalProgress && !isEditingGoal && (
                  <div
                    className="py-3.5 px-4 rounded-md space-y-2"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <span className="text-sm font-medium tabular-nums">
                        {goalProgress.summaryText}
                      </span>
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        {goalProgress.detailText}
                      </span>
                    </div>
                    <div
                      className="h-1.5 w-full rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--bg-elevated)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round((goalProgress.current / goalProgress.target) * 100)
                          )}%`,
                          backgroundColor: cursorColor,
                        }}
                      />
                    </div>
                  </div>
                )}

                {isEditingGoal && (
                  <form
                    onSubmit={handleSaveGoal}
                    className="p-4 rounded-md space-y-4"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="space-y-1.5 text-xs block">
                        <span style={{ color: 'var(--text-secondary)' }}>Goal style</span>
                        <select
                          value={draftGoalType}
                          onChange={(e) =>
                            handleGoalTypeSelect(e.target.value as JournallingGoalType)
                          }
                          className="w-full px-3 py-2 rounded-sm text-xs outline-none"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            border: '1px solid var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          <option value="days_per_week">Days per week</option>
                          <option value="entries_per_week">Entries per week</option>
                          <option value="words_per_entry">Minimum words per entry</option>
                        </select>
                      </label>

                      <label className="space-y-1.5 text-xs block">
                        <span style={{ color: 'var(--text-secondary)' }}>
                          {draftGoalType === 'days_per_week'
                            ? 'Days (1–7)'
                            : draftGoalType === 'entries_per_week'
                              ? 'Entries (1–30)'
                              : 'Words (25–5000)'}
                        </span>
                        <input
                          type="number"
                          min={draftGoalType === 'words_per_entry' ? 25 : 1}
                          max={
                            draftGoalType === 'days_per_week'
                              ? 7
                              : draftGoalType === 'entries_per_week'
                                ? 30
                                : 5000
                          }
                          value={draftGoalTarget}
                          onChange={(e) => setDraftGoalTarget(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-sm text-xs outline-none tabular-nums"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            border: '1px solid var(--border-hairline)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </label>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateGoal({ ...goal, enabled: false });
                          setIsEditingGoal(false);
                        }}
                        className="text-xs hover:underline"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        Disable goal
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsEditingGoal(false)}
                          className="px-3 py-1.5 text-xs"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-1.5 text-xs font-medium rounded-md"
                          style={{
                            backgroundColor: 'var(--text-primary)',
                            color: 'var(--bg-canvas)',
                          }}
                        >
                          Save goal
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </section>
            </>
          )}

          {activeTab === 'activity' && (
            <div className="space-y-6">
              {/* Month Navigation */}
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <h3 className="text-sm font-medium tracking-tight">{monthGrid.monthLabel}</h3>
                  <p className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {monthGrid.activeDays} active {monthGrid.activeDays === 1 ? 'day' : 'days'} ·{' '}
                    {monthGrid.totalEntries}{' '}
                    {monthGrid.totalEntries === 1 ? 'entry' : 'entries'} ·{' '}
                    {monthGrid.totalWords.toLocaleString()} words
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  {!isViewingCurrentCalendarMonth && (
                    <button
                      type="button"
                      onClick={() => {
                        setCalendarMonth({
                          year: todayParts.year,
                          monthIndex: todayParts.monthIndex,
                        });
                        setSelectedDateKey(todayKey);
                      }}
                      className="px-2.5 py-1.5 text-xs rounded-sm mr-1 hover:underline underline-offset-4"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Today
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const prev = shiftMonth(calendarMonth, -1);
                      setCalendarMonth(prev);
                      setSelectedDateKey(
                        `${prev.year}-${String(prev.monthIndex + 1).padStart(2, '0')}-01`
                      );
                    }}
                    aria-label="Previous month"
                    className="inline-flex items-center justify-center w-9 h-9 rounded-sm transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <ChevronLeft className="w-4 h-4" strokeWidth={1.6} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = shiftMonth(calendarMonth, 1);
                      setCalendarMonth(next);
                      setSelectedDateKey(
                        `${next.year}-${String(next.monthIndex + 1).padStart(2, '0')}-01`
                      );
                    }}
                    aria-label="Next month"
                    className="inline-flex items-center justify-center w-9 h-9 rounded-sm transition-colors"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <ChevronRight className="w-4 h-4" strokeWidth={1.6} />
                  </button>
                </div>
              </div>

              {/* Calendar Grid */}
              <div>
                <div className="grid grid-cols-7 gap-2 mb-2 text-center">
                  {WEEKDAY_HEADERS.map((wd) => (
                    <div key={wd} className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {wd}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-2">
                  {Array.from({ length: monthGrid.leadingEmptySlots }).map((_, idx) => (
                    <div key={`empty-${idx}`} aria-hidden="true" />
                  ))}

                  {monthGrid.days.map((cell) => {
                    const isSelected = selectedDayCell?.dateKey === cell.dateKey;
                    const highContrastText = cell.intensity >= 3;
                    return (
                      <button
                        key={cell.dateKey}
                        type="button"
                        onClick={() => setSelectedDateKey(cell.dateKey)}
                        aria-label={`${cell.dateKey}: ${cell.entryCount} entries, ${cell.totalWords} words`}
                        aria-pressed={isSelected}
                        className="h-10 sm:h-11 rounded-md flex flex-col items-center justify-center text-xs tabular-nums transition-transform hover:scale-[1.03] focus-visible:outline-none"
                        style={{
                          backgroundColor: getIntensityFill(cell.intensity),
                          border: isSelected
                            ? '1.5px solid var(--text-primary)'
                            : cell.isToday
                              ? `1px solid ${cursorColor}`
                              : '1px solid var(--border-hairline)',
                          color: highContrastText
                            ? '#FFFFFF'
                            : cell.isFuture
                              ? 'var(--text-muted)'
                              : 'var(--text-primary)',
                          opacity: cell.isFuture && cell.entryCount === 0 ? 0.55 : 1,
                        }}
                      >
                        <span>{cell.dayNumber}</span>
                      </button>
                    );
                  })}
                </div>

                <div
                  className="mt-3 flex items-center justify-end gap-2 text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span>Less</span>
                  {([0, 1, 2, 3, 4] as const).map((level) => (
                    <span
                      key={level}
                      className="w-3 h-3 rounded-xs inline-block"
                      style={{
                        backgroundColor: getIntensityFill(level),
                        border: '1px solid var(--border-hairline)',
                      }}
                    />
                  ))}
                  <span>More</span>
                </div>
              </div>

              {/* Selected Date Inspector */}
              {selectedDayCell && (
                <div
                  className="pt-5 border-t space-y-3"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <h4 className="text-sm font-medium">
                        {formatDateHeadingLabel(selectedDayCell.dateKey, todayKey)}
                      </h4>
                      <p
                        className="text-xs mt-0.5 tabular-nums"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {selectedDayCell.dailyEntries.length} daily ·{' '}
                        {selectedDayCell.independentEntries.length} independent ·{' '}
                        {selectedDayCell.totalWords.toLocaleString()} words
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onCreateDailyForDate(selectedDayCell.dateKey);
                      }}
                      className="text-xs hover:underline underline-offset-4 whitespace-nowrap"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      New daily entry for this date
                    </button>
                  </div>

                  {selectedDayCell.entryCount === 0 ? (
                    <p className="text-xs py-2" style={{ color: 'var(--text-muted)' }}>
                      No entries recorded on this date.
                    </p>
                  ) : (
                    <ul
                      className="divide-y border-t"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      {[...selectedDayCell.dailyEntries, ...selectedDayCell.independentEntries].map(
                        (entry) => (
                          <li
                            key={entry.id}
                            className="py-3"
                            style={{ borderColor: 'var(--border-hairline)' }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenEntry(entry);
                              }}
                              className="w-full text-left group rounded-sm"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-sm font-medium group-hover:underline underline-offset-4 truncate">
                                  {getEntryDisplayTitle(entry, todayKey)}
                                </span>
                                <span
                                  className="text-xs shrink-0 tabular-nums"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {entry.kind === 'daily' ? 'Daily' : 'Independent'} ·{' '}
                                  {formatTimeLabel(entry.createdAt)} · {entry.wordCount}{' '}
                                  {entry.wordCount === 1 ? 'word' : 'words'}
                                </span>
                              </div>
                              {entry.content.trim() && (
                                <p
                                  className="mt-1 text-xs line-clamp-2"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  {getEntryExcerpt(entry.content, 130)}
                                </p>
                              )}
                            </button>
                          </li>
                        )
                      )}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'reflections' && (
            <div className="space-y-6">
              {/* Period Switch & Navigation */}
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div
                  className="inline-flex p-0.5 rounded-md"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1px solid var(--border-hairline)',
                  }}
                >
                  {(['weekly', 'monthly'] as const).map((period) => {
                    const active = reflectionPeriod === period;
                    return (
                      <button
                        key={period}
                        type="button"
                        onClick={() => setReflectionPeriod(period)}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-sm capitalize whitespace-nowrap transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      >
                        {period}
                      </button>
                    );
                  })}
                </div>

                {reflectionPeriod === 'weekly' ? (
                  <div className="flex items-center gap-2">
                    {weekOffset !== 0 && (
                      <button
                        type="button"
                        onClick={() => setWeekOffset(0)}
                        className="px-2 py-1 text-xs hover:underline underline-offset-4"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        This week
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setWeekOffset((w) => w - 1)}
                      aria-label="Previous week"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-sm"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <ChevronLeft className="w-4 h-4" strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setWeekOffset((w) => Math.min(0, w + 1))}
                      disabled={weekOffset >= 0}
                      aria-label="Next week"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-sm disabled:opacity-40"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <ChevronRight className="w-4 h-4" strokeWidth={1.6} />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    {!isViewingCurrentReflectionMonth && (
                      <button
                        type="button"
                        onClick={() =>
                          setReflectionMonth({
                            year: todayParts.year,
                            monthIndex: todayParts.monthIndex,
                          })
                        }
                        className="px-2 py-1 text-xs hover:underline underline-offset-4"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        This month
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setReflectionMonth((m) => shiftMonth(m, -1))}
                      aria-label="Previous month reflection"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-sm"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <ChevronLeft className="w-4 h-4" strokeWidth={1.6} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReflectionMonth((m) => shiftMonth(m, 1))}
                      disabled={isViewingCurrentReflectionMonth}
                      aria-label="Next month reflection"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-sm disabled:opacity-40"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        border: '1px solid var(--border-hairline)',
                      }}
                    >
                      <ChevronRight className="w-4 h-4" strokeWidth={1.6} />
                    </button>
                  </div>
                )}
              </div>

              {reflectionPeriod === 'weekly' ? (
                <div className="space-y-6">
                  <div>
                    <h3 className="text-base font-medium tracking-tight">
                      {weeklyReflection.rangeLabel}
                    </h3>
                    <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Entries
                        </div>
                        <div className="mt-1 text-xl tabular-nums">
                          {weeklyReflection.entriesCount}
                        </div>
                        <div
                          className="text-xs tabular-nums"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {weeklyReflection.dailyCount} daily · {weeklyReflection.independentCount}{' '}
                          independent
                        </div>
                      </div>
                      <div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Words written
                        </div>
                        <div className="mt-1 text-xl tabular-nums">
                          {weeklyReflection.totalWords.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Active days
                        </div>
                        <div className="mt-1 text-xl tabular-nums">
                          {weeklyReflection.activeDays}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Most active day
                        </div>
                        <div className="mt-1 text-sm font-medium">
                          {weeklyReflection.mostActiveDay
                            ? weeklyReflection.mostActiveDay.label
                            : 'None yet'}
                        </div>
                        {weeklyReflection.mostActiveDay && (
                          <div
                            className="text-xs tabular-nums"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {weeklyReflection.mostActiveDay.words.toLocaleString()} words
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Entries from this week */}
                  <div
                    className="pt-5 border-t space-y-3"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <h4 className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Entries from this week
                    </h4>
                    {weeklyReflection.selectedEntries.length === 0 ? (
                      <div className="flex items-center justify-between gap-3 flex-wrap text-xs" style={{ color: 'var(--text-muted)' }}>
                        <span>No entries recorded in this week yet.</span>
                        {weekOffset === 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onCreateDailyForDate(todayKey);
                            }}
                            className="hover:underline underline-offset-4"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Write today&apos;s entry
                          </button>
                        )}
                      </div>
                    ) : (
                      <ul
                        className="divide-y border-t"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        {weeklyReflection.selectedEntries.map((entry) => (
                          <li
                            key={entry.id}
                            className="py-3"
                            style={{ borderColor: 'var(--border-hairline)' }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenEntry(entry);
                              }}
                              className="w-full text-left group rounded-sm"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-sm font-medium group-hover:underline underline-offset-4 truncate">
                                  {getEntryDisplayTitle(entry, todayKey)}
                                </span>
                                <span
                                  className="text-xs shrink-0 tabular-nums"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {entry.wordCount} {entry.wordCount === 1 ? 'word' : 'words'}
                                </span>
                              </div>
                              {entry.content.trim() && (
                                <p
                                  className="mt-1 text-xs line-clamp-2"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  {getEntryExcerpt(entry.content, 130)}
                                </p>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Reflection questions */}
                  <div
                    className="pt-5 border-t space-y-3"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <h4 className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Questions to consider
                    </h4>
                    <ul className="space-y-2.5">
                      {weeklyReflection.questions.map((q, idx) => (
                        <li
                          key={idx}
                          className="text-sm leading-relaxed"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {q}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  <div>
                    <h3 className="text-base font-medium tracking-tight">
                      {monthlyReflection.monthLabel}
                    </h3>
                    <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Entries
                        </div>
                        <div className="mt-1 text-xl tabular-nums">
                          {monthlyReflection.entriesCount}
                        </div>
                        <div
                          className="text-xs tabular-nums"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {monthlyReflection.dailyCount} daily ·{' '}
                          {monthlyReflection.independentCount} independent
                        </div>
                      </div>
                      <div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Words written
                        </div>
                        <div className="mt-1 text-xl tabular-nums">
                          {monthlyReflection.totalWords.toLocaleString()}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Active days
                        </div>
                        <div className="mt-1 text-xl tabular-nums">
                          {monthlyReflection.activeDays}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                          Vs {monthlyReflection.previousMonthLabel}
                        </div>
                        <div className="mt-1 text-sm font-medium tabular-nums">
                          {monthlyReflection.previousEntriesCount === 0 &&
                          monthlyReflection.entriesCount === 0
                            ? 'No entries'
                            : `${monthlyReflection.entriesDelta >= 0 ? '+' : ''}${
                                monthlyReflection.entriesDelta
                              } entries`}
                        </div>
                        <div
                          className="text-xs tabular-nums"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {monthlyReflection.wordsDelta >= 0 ? '+' : ''}
                          {monthlyReflection.wordsDelta.toLocaleString()} words
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Notable entries */}
                  <div
                    className="pt-5 border-t space-y-3"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <h4 className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Notable entries from {monthlyReflection.monthLabel}
                    </h4>
                    {monthlyReflection.notableEntries.length === 0 ? (
                      <div className="flex items-center justify-between gap-3 flex-wrap text-xs" style={{ color: 'var(--text-muted)' }}>
                        <span>No entries recorded in this month yet.</span>
                        {isViewingCurrentReflectionMonth && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onCreateDailyForDate(todayKey);
                            }}
                            className="hover:underline underline-offset-4"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Write today&apos;s entry
                          </button>
                        )}
                      </div>
                    ) : (
                      <ul
                        className="divide-y border-t"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        {monthlyReflection.notableEntries.map((entry) => (
                          <li
                            key={entry.id}
                            className="py-3"
                            style={{ borderColor: 'var(--border-hairline)' }}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenEntry(entry);
                              }}
                              className="w-full text-left group rounded-sm"
                            >
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-sm font-medium group-hover:underline underline-offset-4 truncate">
                                  {getEntryDisplayTitle(entry, todayKey)}
                                </span>
                                <span
                                  className="text-xs shrink-0 tabular-nums"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {entry.kind === 'daily' ? 'Daily' : 'Independent'} ·{' '}
                                  {entry.wordCount} {entry.wordCount === 1 ? 'word' : 'words'}
                                </span>
                              </div>
                              {entry.content.trim() && (
                                <p
                                  className="mt-1 text-xs line-clamp-2"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  {getEntryExcerpt(entry.content, 130)}
                                </p>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Monthly reflection prompts */}
                  <div
                    className="pt-5 border-t space-y-3"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <h4 className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      Monthly reflection prompts
                    </h4>
                    <ul className="space-y-2.5">
                      {monthlyReflection.prompts.map((p, idx) => (
                        <li
                          key={idx}
                          className="text-sm leading-relaxed"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          {p}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === 'prompts' && (
            <div className="space-y-6">
              <div>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Optional reflection starting points. Prompts stay separate from your saved text.
                </p>

                <div className="mt-4 flex items-center gap-1.5 flex-wrap">
                  {(['All', ...PROMPT_CATEGORIES] as const).map((cat) => {
                    const active = promptCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => handlePromptCategoryChange(cat)}
                        className="px-2.5 py-1.5 text-xs rounded-sm whitespace-nowrap transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                          border: active
                            ? '1px solid var(--border-strong)'
                            : '1px solid var(--border-hairline)',
                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="p-6 rounded-md space-y-4"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {currentPrompt.category}
                </div>
                <p className="text-base sm:text-lg leading-relaxed font-normal">
                  {currentPrompt.text}
                </p>

                <div className="pt-3 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onStartWritingFromPrompt(currentPrompt, 'daily');
                      }}
                      className="px-4 py-2 text-xs font-medium rounded-md whitespace-nowrap transition-opacity hover:opacity-90"
                      style={{
                        backgroundColor: 'var(--text-primary)',
                        color: 'var(--bg-canvas)',
                      }}
                    >
                      Write daily entry
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onStartWritingFromPrompt(currentPrompt, 'independent');
                      }}
                      className="px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap transition-colors"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        border: '1px solid var(--border-hairline)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      Write independent note
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentPrompt(pickNextPrompt(promptCategory, currentPrompt.id))
                      }
                      className="inline-flex items-center gap-1.5 text-xs hover:underline underline-offset-4 whitespace-nowrap"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.6} />
                      Another prompt
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="text-xs hover:underline underline-offset-4 whitespace-nowrap"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-5 sm:px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:py-3 border-t flex items-center justify-between text-xs shrink-0 gap-3"
          style={{
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-muted)',
          }}
        >
          <span>Saved in your journal</span>
          <span className="hidden sm:inline">Esc to return to writing</span>
        </div>
      </div>
    </div>
  );
};
