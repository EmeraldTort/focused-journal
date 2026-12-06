export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function getEntryExcerpt(content: string, maxLength: number = 96): string {
  const normalized = content
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' · ');

  if (!normalized) return 'Empty entry';
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

export function createEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `entry-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}
