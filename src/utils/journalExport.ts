import JSZip from 'jszip';
import { EditorSettings, JournalEntry } from '../types/journal';
import { formatEntryDateLabel, formatShortTimestamp, getLocalDateKey } from './date';
import { getEntryDailyDateKey, getEntryDisplayTitle, normalizeJournalEntry } from './entryDisplay';
import { computePayloadChecksum } from './integrity';
import { getEntryActivityDateKey, isCountableEntry } from './journalInsights';

export type ExportFormat = 'json' | 'markdown' | 'text' | 'html';
export type ExportScope = 'all' | 'selected' | 'date-range' | 'single';

export interface MeridianJsonExport {
  app: 'Meridian';
  formatVersion: 1;
  exportedAt: number;
  exportedAtIso: string;
  checksum: string;
  settings: EditorSettings;
  entries: JournalEntry[];
}

export interface ExportArtifact {
  filename: string;
  mimeType: string;
  blob: Blob;
  entryCount: number;
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function sanitizeFilenameSlug(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9\s-_]/g, '')
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 48);
  return cleaned || 'entry';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function filterEntriesForExport(
  allEntries: JournalEntry[],
  scope: ExportScope,
  options: {
    selectedIds?: Set<string>;
    startDateKey?: string;
    endDateKey?: string;
    singleEntryId?: string;
  } = {}
): JournalEntry[] {
  if (scope === 'single' && options.singleEntryId) {
    const match = allEntries.find((e) => e.id === options.singleEntryId);
    return match ? [normalizeJournalEntry(match)] : [];
  }

  const countable = allEntries.filter(isCountableEntry).map(normalizeJournalEntry);

  if (scope === 'selected') {
    const ids = options.selectedIds ?? new Set<string>();
    return countable.filter((e) => ids.has(e.id));
  }

  if (scope === 'date-range') {
    const start = options.startDateKey?.trim() || '0000-01-01';
    const end = options.endDateKey?.trim() || '9999-12-31';
    return countable.filter((e) => {
      const key = getEntryActivityDateKey(e);
      return key >= start && key <= end;
    });
  }

  return countable;
}

export function formatEntryAsMarkdown(
  entry: JournalEntry,
  todayKey: string = getLocalDateKey()
): string {
  const title = entry.title?.trim() || getEntryDisplayTitle(entry, todayKey);
  const dateInfo =
    entry.kind === 'daily'
      ? getEntryDailyDateKey(entry)
      : formatShortTimestamp(entry.createdAt, todayKey);
  const kindLabel = entry.kind === 'daily' ? 'Daily journal' : 'Independent note';
  const createdIso = new Date(entry.createdAt).toISOString();
  const updatedIso = new Date(entry.updatedAt).toISOString();

  const lines = [
    `# ${title}`,
    '',
    `- **Type**: ${kindLabel}`,
    `- **Date**: ${dateInfo}`,
    `- **Created**: ${createdIso}`,
    `- **Modified**: ${updatedIso}`,
    `- **Words**: ${entry.wordCount}`,
    '',
    '---',
    '',
    entry.content,
    '',
  ];

  return lines.join('\n');
}

export function formatEntryAsPlainText(
  entry: JournalEntry,
  todayKey: string = getLocalDateKey()
): string {
  const title = entry.title?.trim() || getEntryDisplayTitle(entry, todayKey);
  const dateInfo =
    entry.kind === 'daily'
      ? formatEntryDateLabel(getEntryDailyDateKey(entry), todayKey)
      : formatShortTimestamp(entry.createdAt, todayKey);
  const kindLabel = entry.kind === 'daily' ? 'Daily' : 'Independent';

  return [
    title,
    `${kindLabel} · ${dateInfo} · ${entry.wordCount} ${entry.wordCount === 1 ? 'word' : 'words'}`,
    '------------------------------------------------------------',
    '',
    entry.content,
    '',
  ].join('\n');
}

export function formatEntryAsHtml(
  entry: JournalEntry,
  todayKey: string = getLocalDateKey(),
  backLinkHref?: string
): string {
  const title = entry.title?.trim() || getEntryDisplayTitle(entry, todayKey);
  const dateInfo =
    entry.kind === 'daily'
      ? formatEntryDateLabel(getEntryDailyDateKey(entry), todayKey)
      : formatShortTimestamp(entry.createdAt, todayKey);
  const kindLabel = entry.kind === 'daily' ? 'Daily journal' : 'Independent note';

  const paragraphs = entry.content
    .split('\n')
    .map((line) =>
      line.trim().length === 0 ? '<p class="spacer">&nbsp;</p>' : `<p>${escapeHtml(line)}</p>`
    )
    .join('\n      ');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --bg: #f6f5f1;
      --fg: #141413;
      --muted: #6c6a63;
      --rule: rgba(20, 20, 19, 0.12);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #090909;
        --fg: #f5f5f4;
        --muted: #8e8e96;
        --rule: rgba(255, 255, 255, 0.12);
      }
    }
    body {
      margin: 0;
      padding: 48px 24px 80px;
      background: var(--bg);
      color: var(--fg);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      line-height: 1.7;
    }
    main {
      max-width: 680px;
      margin: 0 auto;
    }
    .back {
      display: inline-block;
      margin-bottom: 24px;
      color: var(--muted);
      font-size: 13px;
      text-decoration: none;
    }
    .back:hover { text-decoration: underline; }
    h1 {
      font-size: 26px;
      font-weight: 500;
      letter-spacing: -0.02em;
      margin: 0 0 8px;
    }
    .meta {
      font-size: 13px;
      color: var(--muted);
      padding-bottom: 20px;
      margin-bottom: 28px;
      border-bottom: 1px solid var(--rule);
    }
    article p {
      margin: 0 0 12px;
      font-size: 16px;
      white-space: pre-wrap;
    }
    article p.spacer {
      margin: 0;
      height: 12px;
    }
  </style>
</head>
<body>
  <main>
    ${backLinkHref ? `<a class="back" href="${escapeHtml(backLinkHref)}">← All entries</a>` : ''}
    <h1>${escapeHtml(title)}</h1>
    <div class="meta">${escapeHtml(kindLabel)} &middot; ${escapeHtml(dateInfo)} &middot; ${entry.wordCount} ${entry.wordCount === 1 ? 'word' : 'words'}</div>
    <article>
      ${paragraphs || '<p class="spacer"></p>'}
    </article>
  </main>
</body>
</html>
`;
}

function formatHtmlArchiveIndex(
  items: Array<{ entry: JournalEntry; path: string; title: string; dateInfo: string }>
): string {
  const rows = items
    .map(
      (item) =>
        `<li><a href="${escapeHtml(item.path)}">${escapeHtml(item.title)}</a><span>${escapeHtml(
          item.entry.kind === 'daily' ? 'Daily' : 'Independent'
        )} &middot; ${escapeHtml(item.dateInfo)} &middot; ${item.entry.wordCount} words</span></li>`
    )
    .join('\n      ');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Journal Export</title>
  <style>
    :root {
      --bg: #f6f5f1;
      --fg: #141413;
      --muted: #6c6a63;
      --rule: rgba(20, 20, 19, 0.12);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #090909;
        --fg: #f5f5f4;
        --muted: #8e8e96;
        --rule: rgba(255, 255, 255, 0.12);
      }
    }
    body {
      margin: 0;
      padding: 48px 24px 80px;
      background: var(--bg);
      color: var(--fg);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      line-height: 1.6;
    }
    main { max-width: 680px; margin: 0 auto; }
    h1 { font-size: 24px; font-weight: 500; margin: 0 0 6px; }
    .sub { font-size: 13px; color: var(--muted); margin-bottom: 28px; }
    ul { list-style: none; padding: 0; margin: 0; border-top: 1px solid var(--rule); }
    li {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 16px;
      padding: 12px 0;
      border-bottom: 1px solid var(--rule);
    }
    a { color: var(--fg); text-decoration: none; font-weight: 500; }
    a:hover { text-decoration: underline; }
    span { font-size: 12px; color: var(--muted); white-space: nowrap; }
  </style>
</head>
<body>
  <main>
    <h1>Journal Export</h1>
    <div class="sub">${items.length} ${items.length === 1 ? 'entry' : 'entries'}</div>
    <ul>
      ${rows}
    </ul>
  </main>
</body>
</html>
`;
}

export async function buildJsonBackupPayload(
  entries: JournalEntry[],
  settings: EditorSettings
): Promise<MeridianJsonExport> {
  const normalized = entries.map(normalizeJournalEntry);
  const checksum = await computePayloadChecksum(normalized, settings);
  const now = Date.now();
  return {
    app: 'Meridian',
    formatVersion: 1,
    exportedAt: now,
    exportedAtIso: new Date(now).toISOString(),
    checksum,
    settings,
    entries: normalized,
  };
}

function buildArchiveEntryPath(
  entry: JournalEntry,
  ext: string,
  usedPaths: Set<string>,
  todayKey: string
): string {
  const folder = entry.kind === 'daily' ? 'daily' : 'independent';
  const datePart =
    entry.kind === 'daily'
      ? getEntryDailyDateKey(entry)
      : getLocalDateKey(new Date(entry.createdAt));
  const titleText = entry.title?.trim() || getEntryDisplayTitle(entry, todayKey);
  const slug = sanitizeFilenameSlug(titleText);

  let candidate = `${folder}/${datePart}_${slug}.${ext}`;
  let counter = 2;
  while (usedPaths.has(candidate)) {
    candidate = `${folder}/${datePart}_${slug}_${counter}.${ext}`;
    counter += 1;
  }
  usedPaths.add(candidate);
  return candidate;
}

export async function generateExportArtifact(options: {
  entries: JournalEntry[];
  settings: EditorSettings;
  format: ExportFormat;
  filenamePrefix?: string;
  todayKey?: string;
}): Promise<ExportArtifact> {
  const { entries, settings, format, filenamePrefix = 'meridian-journal' } = options;
  const todayKey = options.todayKey ?? getLocalDateKey();

  if (format === 'json') {
    const payload = await buildJsonBackupPayload(entries, settings);
    const jsonString = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
    return {
      filename: `${filenamePrefix}-${todayKey}.json`,
      mimeType: 'application/json',
      blob,
      entryCount: entries.length,
    };
  }

  const ext = format === 'markdown' ? 'md' : format === 'text' ? 'txt' : 'html';
  const mimeType =
    format === 'markdown'
      ? 'text/markdown;charset=utf-8'
      : format === 'text'
        ? 'text/plain;charset=utf-8'
        : 'text/html;charset=utf-8';

  if (entries.length === 1) {
    const single = entries[0];
    const title = single.title?.trim() || getEntryDisplayTitle(single, todayKey);
    const datePart = getEntryActivityDateKey(single);
    const content =
      format === 'markdown'
        ? formatEntryAsMarkdown(single, todayKey)
        : format === 'text'
          ? formatEntryAsPlainText(single, todayKey)
          : formatEntryAsHtml(single, todayKey);

    return {
      filename: `${datePart}-${sanitizeFilenameSlug(title)}.${ext}`,
      mimeType,
      blob: new Blob([content], { type: mimeType }),
      entryCount: 1,
    };
  }

  const zip = new JSZip();
  const usedPaths = new Set<string>();
  const htmlIndexItems: Array<{
    entry: JournalEntry;
    path: string;
    title: string;
    dateInfo: string;
  }> = [];

  const sorted = [...entries].sort((a, b) => b.createdAt - a.createdAt);

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const path = buildArchiveEntryPath(entry, ext, usedPaths, todayKey);

    if (format === 'markdown') {
      zip.file(path, formatEntryAsMarkdown(entry, todayKey));
    } else if (format === 'text') {
      zip.file(path, formatEntryAsPlainText(entry, todayKey));
    } else {
      zip.file(path, formatEntryAsHtml(entry, todayKey, '../index.html'));
      htmlIndexItems.push({
        entry,
        path,
        title: entry.title?.trim() || getEntryDisplayTitle(entry, todayKey),
        dateInfo:
          entry.kind === 'daily'
            ? formatEntryDateLabel(getEntryDailyDateKey(entry), todayKey)
            : formatShortTimestamp(entry.createdAt, todayKey),
      });
    }

    if ((i + 1) % 40 === 0) {
      await yieldToMain();
    }
  }

  if (format === 'html') {
    zip.file('index.html', formatHtmlArchiveIndex(htmlIndexItems));
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    filename: `${filenamePrefix}-${format}-${todayKey}.zip`,
    mimeType: 'application/zip',
    blob,
    entryCount: entries.length,
  };
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
