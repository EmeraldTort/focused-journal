import {
  DEFAULT_FOCUS_BEHAVIOR,
  DEFAULT_TYPOGRAPHY,
  DEFAULT_WRITING_LAYOUT,
  FocusBehaviorSettings,
  ThemeMode,
  WritingLayoutSettings,
} from '../../types/journal';
import { getThemeDefinition } from '../../utils/editorAppearance';

export interface SelectionRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface HighlightRect extends SelectionRect {
  isActive: boolean;
}

export interface SearchHighlightInput {
  ranges: Array<{ start: number; end: number }>;
  activeIndex: number;
}

export interface VisualLineMetrics {
  index: number;
  paragraphIndex: number;
  text: string;
  globalStart: number;
  globalEnd: number;
  naturalWidth: number;
  visibleWidth: number;
  caretLocalX: number;
  yOffset: number;
  selectionRects: SelectionRect[];
  highlightRects: HighlightRect[];
}

export interface VisualDocumentMeasurement {
  visualLines: VisualLineMetrics[];
  activeVisualLineIndex: number;
  activeCaretLocalOffset: number;
  lineHeightPx: number;
  lineStepPx: number;
  totalHeight: number;
}

export interface EditorLayoutGeometry {
  viewportWidth: number;
  viewportHeight: number;
  anchorX: number;
  anchorY: number;
  padX: number;
  columnWidth: number;
  writingWidth: number;
  lineHeightPx: number;
  lineStepPx: number;
  paragraphGapPx: number;
  lockCursorToCenter: boolean;
}

export interface VisualLineSegment {
  text: string;
  localStart: number;
  localEnd: number;
  naturalWidth: number;
  visibleWidth: number;
  isWrappedPart: boolean;
}

export interface CachedParagraphSegments {
  text: string;
  segments: VisualLineSegment[];
}

export function computeEditorGeometry(
  viewportWidth: number,
  viewportHeight: number,
  baseFontSize: number,
  lineHeightMultiplier: number = DEFAULT_TYPOGRAPHY.lineHeight,
  layout: WritingLayoutSettings = DEFAULT_WRITING_LAYOUT,
  activeLineScale: number = DEFAULT_FOCUS_BEHAVIOR.activeLineScale
): EditorLayoutGeometry {
  const safeW = Math.max(240, viewportWidth);
  const safeH = Math.max(240, viewportHeight);

  const desiredPadX = Math.round(safeW * (layout.horizontalPaddingPct / 100));
  const minPadX = safeW < 480 ? 16 : 18;
  const minUsableColumn = Math.min(240, Math.max(180, safeW - minPadX * 2));
  const maxAllowedPadX = Math.max(minPadX, Math.floor((safeW - minUsableColumn) / 2));
  const padX = Math.max(minPadX, Math.min(maxAllowedPadX, desiredPadX));

  const availableWidth = Math.max(minUsableColumn, safeW - padX * 2);
  const effectiveWritingPct = safeW < 540 ? Math.max(layout.writingWidthPct, 92) : layout.writingWidthPct;
  const columnWidth = Math.max(
    minUsableColumn,
    Math.min(availableWidth, Math.round(availableWidth * (effectiveWritingPct / 100)))
  );
  const scaleGuard = Math.max(1, activeLineScale);
  const writingWidth = Math.max(Math.min(200, minUsableColumn), Math.floor(columnWidth / scaleGuard));

  const lineHeightPx = Math.max(20, Math.round(baseFontSize * lineHeightMultiplier));
  const lineStepPx = lineHeightPx + Math.max(0, layout.lineSpacingPx);
  const paragraphGapPx = Math.max(0, layout.paragraphSpacingPx);

  // Keep the active focal anchor cleanly between top chrome and virtual keyboard / bottom edge
  const rawAnchorY = Math.round(safeH * (layout.verticalFocalPct / 100));
  const isCompactHeight = safeH < 560;
  const minAnchorY = isCompactHeight
    ? Math.min(Math.round(safeH * 0.48), Math.max(66, Math.round(lineHeightPx * 0.85) + 46))
    : Math.max(82, Math.round(lineHeightPx * 1.1) + 48);
  const bottomReserve = isCompactHeight
    ? Math.max(34, Math.round(lineHeightPx * 0.85))
    : Math.max(52, Math.round(lineHeightPx * 1.1));
  const maxAnchorY = Math.max(minAnchorY, safeH - bottomReserve);
  const anchorY = Math.max(minAnchorY, Math.min(maxAnchorY, rawAnchorY));

  return {
    viewportWidth: safeW,
    viewportHeight: safeH,
    anchorX: safeW / 2,
    anchorY,
    padX,
    columnWidth,
    writingWidth,
    lineHeightPx,
    lineStepPx,
    paragraphGapPx,
    lockCursorToCenter: Boolean(layout.lockCursorToCenter),
  };
}

/**
 * Computes the left X coordinate for an inactive or scrolled visual line so that
 * its visible rendered midpoint sits cleanly at the horizontal viewport centre.
 */
export function computeCenteredVisualLineX(
  vLine: Pick<VisualLineMetrics, 'visibleWidth'>,
  depthScale: number,
  anchorX: number
): number {
  return anchorX - (vLine.visibleWidth * depthScale) / 2;
}

/**
 * Computes the left X coordinate for the active editing line so that the caret
 * remains anchored at the horizontal viewport centre. When lockCursorToCenter is
 * enabled, lines never wrap and are never clamped to column edges so the caret
 * stays fixed at anchorX until the line is finished.
 */
export function computeActiveVisualLineX(
  vLine: Pick<VisualLineMetrics, 'naturalWidth' | 'caretLocalX'>,
  depthScale: number,
  padX: number,
  _viewportWidth: number,
  writingWidth: number,
  anchorX: number,
  lockCursorToCenter: boolean = false
): number {
  const idealX = anchorX - vLine.caretLocalX * depthScale;
  if (lockCursorToCenter) {
    return idealX;
  }
  const columnLeft = Math.max(padX, anchorX - writingWidth / 2);
  const visWidth = Math.min(writingWidth, vLine.naturalWidth * depthScale);
  const maxX = Math.max(columnLeft, columnLeft + writingWidth - visWidth);
  return Math.max(columnLeft, Math.min(maxX, idealX));
}

export function computeVisualLineX(
  vLine: Pick<VisualLineMetrics, 'visibleWidth' | 'naturalWidth' | 'caretLocalX'>,
  isActiveAndEditing: boolean,
  depthScale: number,
  padX: number,
  viewportWidth: number,
  writingWidth: number,
  anchorX: number,
  lockCursorToCenter: boolean = false
): number {
  if (isActiveAndEditing) {
    return computeActiveVisualLineX(
      vLine,
      depthScale,
      padX,
      viewportWidth,
      writingWidth,
      anchorX,
      lockCursorToCenter
    );
  }
  return computeCenteredVisualLineX(vLine, depthScale, anchorX);
}

/**
 * Continuous, configurable focal-plane depth curve for visual lines at distance d >= 0
 * (measured in visual line-step units from the vertical focal anchor).
 */
export function computeDepthProfile(
  distance: number,
  focus: FocusBehaviorSettings = DEFAULT_FOCUS_BEHAVIOR,
  options?: { reducedMotion?: boolean }
): {
  depthScale: number;
  depthOpacity: number;
  colorMix: number;
} {
  const d = Math.max(0, distance);
  const intensity = Math.max(0, Math.min(1, focus.intensity));
  const speed = Math.max(0.25, focus.transitionSpeed);
  const reducedMotion = options?.reducedMotion ?? false;

  const activeScale = reducedMotion
    ? Math.min(focus.activeLineScale, 1.06)
    : focus.activeLineScale;
  const effectiveContrast = reducedMotion
    ? Math.min(focus.sizeContrast, 0.22)
    : focus.sizeContrast;
  const minScale = Math.max(0.28, activeScale * (1 - effectiveContrast));
  const rawScale = minScale + (activeScale - minScale) * Math.exp(-0.42 * speed * d);
  const depthScale = 1 + (rawScale - 1) * intensity;

  const opacityFalloff = Math.max(0, Math.min(1, focus.opacityFalloff));
  const opacityDecayRate = (0.04 + opacityFalloff * 0.51) * speed;
  const baseOpacity = Math.exp(-opacityDecayRate * d);
  const horizonFade = d > focus.fadeDistance ? Math.max(0, 1 - (d - focus.fadeDistance) / 4.5) : 1;
  const rawOpacity = Math.max(0, Math.min(1, baseOpacity * horizonFade));
  const depthOpacity = 1 + (rawOpacity - 1) * intensity;

  const rawColorMix = 1 - Math.exp(-0.46 * speed * d);
  const colorMix = rawColorMix * intensity;

  return { depthScale, depthOpacity, colorMix };
}

export function interpolateDepthColor(
  colorMix: number,
  themeOrDark: ThemeMode | 'dark' | 'light' | boolean
): string {
  const themeId =
    typeof themeOrDark === 'boolean'
      ? themeOrDark
        ? 'pure-black'
        : 'soft-paper'
      : themeOrDark;
  const themeDef = getThemeDefinition(themeId);
  const [r1, g1, b1] = themeDef.depthInkActiveRgb;
  const [r2, g2, b2] = themeDef.depthInkMutedRgb;

  if (colorMix <= 0.005) {
    return `rgb(${r1}, ${g1}, ${b1})`;
  }
  const t = Math.max(0, Math.min(1, colorMix));
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const b = Math.round(b1 + (b2 - b1) * t);
  return `rgb(${r}, ${g}, ${b})`;
}

function measureTrimmedVisibleWidth(
  singleLineEl: HTMLElement,
  segText: string,
  fullMeasuredWidth: number,
  didMeasureFull: boolean
): number {
  const trimmed = segText.replace(/\s+$/, '');
  if (trimmed.length === 0) return 0;
  if (didMeasureFull && trimmed.length === segText.length) {
    return fullMeasuredWidth;
  }
  singleLineEl.textContent = trimmed;
  return singleLineEl.getBoundingClientRect().width;
}

/**
 * Extracts exact browser-wrapped visual line segments from a paragraph element
 * using binary search over DOM Range.getClientRects().
 */
function extractParagraphVisualSegments(
  wrapParaEl: HTMLElement,
  singleLineEl: HTMLElement,
  pText: string,
  lineHeightPx: number
): VisualLineSegment[] {
  if (pText.length === 0) {
    return [
      {
        text: '',
        localStart: 0,
        localEnd: 0,
        naturalWidth: 0,
        visibleWidth: 0,
        isWrappedPart: false,
      },
    ];
  }

  const textNode = wrapParaEl.firstChild;
  if (!textNode) {
    return [
      {
        text: pText,
        localStart: 0,
        localEnd: pText.length,
        naturalWidth: 0,
        visibleWidth: 0,
        isWrappedPart: false,
      },
    ];
  }

  const paraRect = wrapParaEl.getBoundingClientRect();
  const singleLineThreshold = lineHeightPx * 1.25;

  // Fast O(1) path for paragraphs that fit on a single visual line
  if (paraRect.height <= singleLineThreshold) {
    singleLineEl.textContent = pText;
    const natWidth = singleLineEl.getBoundingClientRect().width;
    const visWidth = measureTrimmedVisibleWidth(singleLineEl, pText, natWidth, true);
    return [
      {
        text: pText,
        localStart: 0,
        localEnd: pText.length,
        naturalWidth: natWidth,
        visibleWidth: visWidth,
        isWrappedPart: false,
      },
    ];
  }

  const range = document.createRange();
  const segments: VisualLineSegment[] = [];
  const rowThreshold = lineHeightPx * 0.45;
  let pos = 0;

  while (pos < pText.length) {
    const firstCode = pText.charCodeAt(pos);
    const firstCharEnd =
      firstCode >= 0xd800 && firstCode <= 0xdbff && pos + 1 < pText.length ? pos + 2 : pos + 1;
    range.setStart(textNode, pos);
    range.setEnd(textNode, firstCharEnd);
    const startRects = range.getClientRects();
    const startRect = startRects.length > 0 ? startRects[0] : null;
    const rowTop = startRect ? startRect.top : paraRect.top;

    // Binary search for the furthest character on this same visual row
    let lo = pos;
    let hi = pText.length - 1;
    let lastOnRow = firstCharEnd - 1;

    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const code = pText.charCodeAt(mid);
      const probeEnd =
        code >= 0xd800 && code <= 0xdbff && mid + 1 < pText.length ? mid + 2 : mid + 1;

      range.setStart(textNode, pos);
      range.setEnd(textNode, probeEnd);
      const rects = range.getClientRects();
      let lastNonEmptyRect: DOMRect | null = null;
      for (let rIdx = rects.length - 1; rIdx >= 0; rIdx--) {
        if (rects[rIdx].height > 0) {
          lastNonEmptyRect = rects[rIdx];
          break;
        }
      }

      if (!lastNonEmptyRect || Math.abs(lastNonEmptyRect.top - rowTop) <= rowThreshold) {
        lastOnRow = probeEnd - 1;
        lo = probeEnd;
      } else {
        hi = mid - 1;
      }
    }

    const lineEnd = Math.min(pText.length, lastOnRow + 1);
    const segText = pText.slice(pos, lineEnd);

    // Measure actual unwrapped visual width and visible ink width (excluding trailing wrap whitespace)
    const isLastSegment = lineEnd >= pText.length;
    const wrapTrimmed = !isLastSegment && segText.endsWith(' ') ? segText.slice(0, -1) : segText;
    singleLineEl.textContent = wrapTrimmed.length > 0 ? wrapTrimmed : '\u200b';
    const natWidth = wrapTrimmed.length > 0 ? singleLineEl.getBoundingClientRect().width : 0;
    const visWidth = measureTrimmedVisibleWidth(
      singleLineEl,
      wrapTrimmed,
      natWidth,
      true
    );

    segments.push({
      text: segText,
      localStart: pos,
      localEnd: lineEnd,
      naturalWidth: natWidth,
      visibleWidth: visWidth,
      isWrappedPart: true,
    });

    pos = lineEnd;
  }

  return segments;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function snapToCodePointStart(text: string, index: number): number {
  if (index <= 0) return 0;
  if (index >= text.length) return text.length;
  const code = text.charCodeAt(index);
  if (isLowSurrogate(code) && isHighSurrogate(text.charCodeAt(index - 1))) {
    return index - 1;
  }
  return index;
}

function getCharEnd(text: string, start: number): number {
  if (start >= text.length) return text.length;
  const code = text.charCodeAt(start);
  if (isHighSurrogate(code) && start + 1 < text.length && isLowSurrogate(text.charCodeAt(start + 1))) {
    return start + 2;
  }
  return start + 1;
}

function getPrevCharStart(text: string, end: number): number {
  if (end <= 0) return 0;
  const prev = end - 1;
  if (
    prev > 0 &&
    isLowSurrogate(text.charCodeAt(prev)) &&
    isHighSurrogate(text.charCodeAt(prev - 1))
  ) {
    return prev - 1;
  }
  return prev;
}

function measureCaretOffsetInSingleLine(
  singleLineEl: HTMLElement,
  lineText: string,
  localOffset: number,
  maxWidth: number
): number {
  if (lineText.length === 0 || localOffset <= 0) return 0;
  singleLineEl.textContent = lineText;
  const textNode = singleLineEl.firstChild;
  if (!textNode) return 0;

  const baseLeft = singleLineEl.getBoundingClientRect().left;
  const clamped = snapToCodePointStart(
    lineText,
    Math.max(0, Math.min(lineText.length, localOffset))
  );
  const range = document.createRange();

  if (clamped < lineText.length) {
    const charEnd = getCharEnd(lineText, clamped);
    range.setStart(textNode, clamped);
    range.setEnd(textNode, charEnd);
    const rects = range.getClientRects();
    const r = rects.length > 0 ? rects[0] : null;
    if (r && r.height > 0) {
      return Math.max(0, Math.min(maxWidth, r.left - baseLeft));
    }
  }

  // At end of visual line (or fallback)
  const targetIdx = getPrevCharStart(lineText, clamped);
  const targetEnd = getCharEnd(lineText, targetIdx);
  range.setStart(textNode, targetIdx);
  range.setEnd(textNode, targetEnd);
  const rects = range.getClientRects();
  const r = rects.length > 0 ? rects[rects.length - 1] : null;
  if (r && r.height > 0) {
    return Math.max(0, Math.min(maxWidth, r.right - baseLeft));
  }
  return 0;
}

function measureSelectionInSingleLine(
  singleLineEl: HTMLElement,
  lineText: string,
  localSelStart: number,
  localSelEnd: number,
  lineHeightPx: number
): SelectionRect[] {
  if (localSelEnd <= localSelStart) return [];
  if (lineText.length === 0) {
    return [{ left: 0, top: 0, width: 8, height: lineHeightPx }];
  }

  singleLineEl.textContent = lineText;
  const textNode = singleLineEl.firstChild;
  if (!textNode) return [];

  const baseRect = singleLineEl.getBoundingClientRect();
  const start = Math.max(0, Math.min(lineText.length, localSelStart));
  const end = Math.max(0, Math.min(lineText.length, localSelEnd));
  if (end <= start) return [];

  const range = document.createRange();
  range.setStart(textNode, start);
  range.setEnd(textNode, end);
  const rects = range.getClientRects();
  const out: SelectionRect[] = [];

  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (r.width > 0) {
      out.push({
        left: r.left - baseRect.left,
        top: r.top - baseRect.top,
        width: r.width,
        height: r.height || lineHeightPx,
      });
    }
  }
  return out;
}

/**
 * Produces flat array of visual lines across all paragraphs using actual browser wrapping.
 * Caches unchanged paragraphs by (text, writingWidth, fontSize) so typing and resizing stay fast.
 */
export function measureVisualDocument(
  wrappedMeasureRoot: HTMLElement,
  singleLineMeasureEl: HTMLElement,
  paragraphs: string[],
  activeCaretGlobal: number,
  selectionStart: number,
  selectionEnd: number,
  geometry: EditorLayoutGeometry,
  paragraphCache: Map<number, CachedParagraphSegments>,
  cacheConfigKey: string,
  prevCacheConfigKeyRef: { current: string },
  searchHighlight?: SearchHighlightInput | null
): VisualDocumentMeasurement {
  const { lineHeightPx, lineStepPx, paragraphGapPx, writingWidth } = geometry;

  if (prevCacheConfigKeyRef.current !== cacheConfigKey) {
    paragraphCache.clear();
    prevCacheConfigKeyRef.current = cacheConfigKey;
  }
  for (const key of paragraphCache.keys()) {
    if (key >= paragraphs.length) paragraphCache.delete(key);
  }

  // Sync wrapped measurement nodes only for dirty/new paragraphs
  while (wrappedMeasureRoot.children.length > paragraphs.length) {
    wrappedMeasureRoot.lastElementChild?.remove();
  }
  while (wrappedMeasureRoot.children.length < paragraphs.length) {
    const div = document.createElement('div');
    div.style.margin = '0';
    div.style.padding = '0';
    div.style.whiteSpace = 'pre-wrap';
    div.style.overflowWrap = 'break-word';
    div.style.wordBreak = 'normal';
    wrappedMeasureRoot.appendChild(div);
  }

  const fullTextLen = paragraphs.reduce((acc, p, idx) => acc + p.length + (idx > 0 ? 1 : 0), 0);
  const clampedCaret = Math.max(0, Math.min(fullTextLen, activeCaretGlobal));
  const selStart = Math.max(0, Math.min(fullTextLen, Math.min(selectionStart, selectionEnd)));
  const selEnd = Math.max(0, Math.min(fullTextLen, Math.max(selectionStart, selectionEnd)));
  const hasSelection = selEnd > selStart;
  const highlightRanges = searchHighlight?.ranges ?? [];
  const activeHighlightIdx = searchHighlight?.activeIndex ?? -1;

  const visualLines: VisualLineMetrics[] = [];
  let activeVisualLineIndex = 0;
  let activeCaretLocalOffset = 0;
  let globalCursor = 0;
  let highlightScanIdx = 0;
  let currentYOffset = 0;

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    if (pIdx > 0) {
      currentYOffset += paragraphGapPx;
    }
    const pText = paragraphs[pIdx];
    const pStartGlobal = globalCursor;
    const pEndGlobal = pStartGlobal + pText.length;

    const cached = paragraphCache.get(pIdx);
    let segments: VisualLineSegment[];

    if (cached && cached.text === pText) {
      segments = cached.segments;
    } else if (geometry.lockCursorToCenter) {
      if (pText.length === 0) {
        segments = [
          {
            text: '',
            localStart: 0,
            localEnd: 0,
            naturalWidth: 0,
            visibleWidth: 0,
            isWrappedPart: false,
          },
        ];
      } else {
        singleLineMeasureEl.textContent = pText;
        const natWidth = singleLineMeasureEl.getBoundingClientRect().width;
        const visWidth = measureTrimmedVisibleWidth(
          singleLineMeasureEl,
          pText,
          natWidth,
          true
        );
        segments = [
          {
            text: pText,
            localStart: 0,
            localEnd: pText.length,
            naturalWidth: natWidth,
            visibleWidth: visWidth,
            isWrappedPart: false,
          },
        ];
      }
      paragraphCache.set(pIdx, { text: pText, segments });
    } else {
      const wrapEl = wrappedMeasureRoot.children[pIdx] as HTMLElement;
      wrapEl.style.width = `${writingWidth}px`;
      wrapEl.style.minHeight = `${lineHeightPx}px`;
      wrapEl.style.lineHeight = `${lineHeightPx}px`;
      const content = pText.length === 0 ? '\u200b' : pText;
      if (wrapEl.textContent !== content) {
        wrapEl.textContent = content;
      }

      segments = extractParagraphVisualSegments(wrapEl, singleLineMeasureEl, pText, lineHeightPx);
      paragraphCache.set(pIdx, { text: pText, segments });
    }

    const caretInParagraph = clampedCaret >= pStartGlobal && clampedCaret <= pEndGlobal;
    const paraCaretLocal = clampedCaret - pStartGlobal;

    for (let sIdx = 0; sIdx < segments.length; sIdx++) {
      const seg = segments[sIdx];
      const vIdx = visualLines.length;
      const vGlobalStart = pStartGlobal + seg.localStart;
      const vGlobalEnd = pStartGlobal + seg.localEnd;
      const isLastSegInPara = sIdx === segments.length - 1;

      const caretOnThisVisualLine =
        caretInParagraph &&
        (isLastSegInPara
          ? paraCaretLocal >= seg.localStart && paraCaretLocal <= seg.localEnd
          : paraCaretLocal >= seg.localStart && paraCaretLocal < seg.localEnd);

      let caretLocalX = 0;
      if (caretOnThisVisualLine) {
        const localOffset = Math.max(0, Math.min(seg.text.length, paraCaretLocal - seg.localStart));
        activeVisualLineIndex = vIdx;
        activeCaretLocalOffset = localOffset;
        caretLocalX = measureCaretOffsetInSingleLine(
          singleLineMeasureEl,
          seg.text,
          localOffset,
          geometry.lockCursorToCenter ? Number.POSITIVE_INFINITY : writingWidth
        );
      }

      let selectionRects: SelectionRect[] = [];
      if (hasSelection && selEnd > vGlobalStart && selStart <= vGlobalEnd) {
        if (seg.text.length === 0) {
          if (selStart <= vGlobalStart && selEnd > vGlobalStart) {
            selectionRects = [{ left: 0, top: 0, width: 8, height: lineHeightPx }];
          }
        } else {
          const lStart = Math.max(0, selStart - vGlobalStart);
          const lEnd = Math.min(seg.text.length, selEnd - vGlobalStart);
          if (lEnd > lStart) {
            selectionRects = measureSelectionInSingleLine(
              singleLineMeasureEl,
              seg.text,
              lStart,
              lEnd,
              lineHeightPx
            );
          }
        }
      }

      const highlightRects: HighlightRect[] = [];
      if (highlightRanges.length > 0 && seg.text.length > 0) {
        while (
          highlightScanIdx < highlightRanges.length &&
          highlightRanges[highlightScanIdx].end <= vGlobalStart
        ) {
          highlightScanIdx++;
        }
        let rIdx = highlightScanIdx;
        while (rIdx < highlightRanges.length && highlightRanges[rIdx].start < vGlobalEnd) {
          const range = highlightRanges[rIdx];
          const lStart = Math.max(0, range.start - vGlobalStart);
          const lEnd = Math.min(seg.text.length, range.end - vGlobalStart);
          if (lEnd > lStart) {
            const rects = measureSelectionInSingleLine(
              singleLineMeasureEl,
              seg.text,
              lStart,
              lEnd,
              lineHeightPx
            );
            const isActive = rIdx === activeHighlightIdx;
            for (let k = 0; k < rects.length; k++) {
              highlightRects.push({ ...rects[k], isActive });
            }
          }
          if (range.end <= vGlobalEnd) {
            rIdx++;
          } else {
            break;
          }
        }
      }

      visualLines.push({
        index: vIdx,
        paragraphIndex: pIdx,
        text: seg.text,
        globalStart: vGlobalStart,
        globalEnd: vGlobalEnd,
        naturalWidth: seg.naturalWidth,
        visibleWidth: seg.visibleWidth,
        caretLocalX,
        yOffset: currentYOffset,
        selectionRects,
        highlightRects,
      });
      currentYOffset += lineStepPx;
    }

    globalCursor = pEndGlobal + 1;
  }

  const lastLine = visualLines[visualLines.length - 1];
  return {
    visualLines,
    activeVisualLineIndex,
    activeCaretLocalOffset,
    lineHeightPx,
    lineStepPx,
    totalHeight: lastLine ? lastLine.yOffset + lineHeightPx : lineHeightPx,
  };
}

export function hitTestVisualLineElement(
  textContainerEl: HTMLElement,
  lineText: string,
  isLastSegmentInParagraph: boolean,
  clientX: number,
  clientY: number
): number {
  if (lineText.length === 0) return 0;
  const textNode = textContainerEl.firstChild;
  if (!textNode) return 0;

  const maxOffset =
    !isLastSegmentInParagraph && lineText.endsWith(' ') ? lineText.length - 1 : lineText.length;

  const range = document.createRange();
  let bestOffset = 0;
  let bestScore = Number.POSITIVE_INFINITY;

  let k = 0;
  while (k < lineText.length) {
    const charEnd = getCharEnd(lineText, k);
    range.setStart(textNode, k);
    range.setEnd(textNode, charEnd);
    const rects = range.getClientRects();
    const r = rects.length > 0 ? rects[0] : null;
    if (r && r.height > 0) {
      const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
      const midX = (r.left + r.right) / 2;

      const leftDist = Math.abs(clientX - r.left) + dy * 100;
      if (leftDist < bestScore) {
        bestScore = leftDist;
        bestOffset = k;
      }

      const rightDist = Math.abs(clientX - r.right) + dy * 100;
      if (rightDist < bestScore) {
        bestScore = rightDist;
        bestOffset = clientX >= midX ? Math.min(maxOffset, charEnd) : k;
      }
    }
    k = charEnd;
  }

  return snapToCodePointStart(lineText, Math.min(maxOffset, bestOffset));
}
