export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function getPreviousDateKey(dateKey: string, daysBack: number = 1): string {
  const date = parseDateKey(dateKey);
  date.setDate(date.getDate() - daysBack);
  return getLocalDateKey(date);
}

export function formatEntryDateLabel(
  dateKey: string,
  todayKey: string = getLocalDateKey()
): string {
  if (dateKey === todayKey) {
    const date = parseDateKey(dateKey);
    const weekday = date.toLocaleDateString(undefined, { weekday: 'long' });
    const monthDay = date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return `${weekday}, ${monthDay}`;
  }

  const date = parseDateKey(dateKey);
  const currentYear = new Date().getFullYear();
  const includeYear = date.getFullYear() !== currentYear;

  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
}

export function formatDateHeadingLabel(
  dateKey: string,
  todayKey: string = getLocalDateKey()
): string {
  const formatted = formatEntryDateLabel(dateKey, todayKey);
  if (dateKey === todayKey) {
    return `Today — ${formatted}`;
  }
  const yesterdayKey = getPreviousDateKey(todayKey, 1);
  if (dateKey === yesterdayKey) {
    return `Yesterday — ${formatted}`;
  }
  return formatted;
}

export function formatShortTimestamp(
  timestamp: number,
  todayKey: string = getLocalDateKey()
): string {
  const date = new Date(timestamp);
  const tsDateKey = getLocalDateKey(date);
  const time = formatTimeLabel(timestamp);
  if (tsDateKey === todayKey) {
    return time;
  }
  const datePart = date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}),
  });
  return `${datePart}, ${time}`;
}

export function formatTimeLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
