import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion';
import { useViewportSize } from '../../hooks/useViewportSize';
import {
  FocusBehaviorSettings,
  ThemeMode,
  TypographySettings,
  WritingLayoutSettings,
} from '../../types/journal';
import {
  getFontDefinition,
  isDarkTheme,
  resolveSupportedFontWeight,
  resolveVisibleCursorStyle,
} from '../../utils/editorAppearance';
import {
  CachedParagraphSegments,
  computeDepthProfile,
  computeEditorGeometry,
  computeVisualLineX,
  hitTestVisualLineElement,
  interpolateDepthColor,
  measureVisualDocument,
  SearchHighlightInput,
  VisualDocumentMeasurement,
  VisualLineMetrics,
} from './measureCaret';

export interface CaretJumpRequest {
  entryId: string;
  offset: number;
  nonce: number;
}

export interface CentredEditorHandle {
  focus: () => void;
  blur: () => void;
  isFocused: () => boolean;
}

interface CentredEditorProps {
  entryId: string;
  value: string;
  onChange: (nextValue: string) => void;
  onUserActivity?: () => void;
  theme: ThemeMode;
  baseFontSize: number;
  cursorColor: string;
  cursorWidth: number;
  caretBlink: boolean;
  smoothMotion: boolean;
  typography: TypographySettings;
  layout: WritingLayoutSettings;
  focus: FocusBehaviorSettings;
  isOverlayOpen: boolean;
  isZenFocus?: boolean;
  searchHighlight?: SearchHighlightInput | null;
  caretJumpRequest?: CaretJumpRequest | null;
}

interface SelectionState {
  start: number;
  end: number;
  direction: 'forward' | 'backward' | 'none';
}

interface VisualLinePosition {
  y: number;
  xShift: number;
  lastModeActive: boolean;
  lastRenderedX: number;
}

interface CaretVisualTarget {
  x: number;
  y: number;
  height: number;
}

function computeViewportEdgeFade(
  screenCenterY: number,
  viewportHeight: number
): number {
  const fadeStart = Math.min(96, Math.max(40, Math.round(viewportHeight * 0.19)));
  const fadeEnd = Math.min(18, Math.round(fadeStart * 0.22));

  if (screenCenterY < fadeStart) {
    return Math.max(0, Math.min(1, (screenCenterY - fadeEnd) / Math.max(1, fadeStart - fadeEnd)));
  }
  const distFromBottom = viewportHeight - screenCenterY;
  if (distFromBottom < fadeStart) {
    return Math.max(0, Math.min(1, (distFromBottom - fadeEnd) / Math.max(1, fadeStart - fadeEnd)));
  }
  return 1;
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

interface VisualLineRowProps {
  vLine: VisualLineMetrics;
  lineHeightPx: number;
  fontFamily: string;
  effectiveFontSize: number;
  fontWeight: number;
  letterSpacingCss: string;
  cursorColor: string;
  isDark: boolean;
  initialColor: string;
  registerSlotRef: (index: number, el: HTMLDivElement | null) => void;
  registerInnerRef: (index: number, el: HTMLDivElement | null) => void;
  registerTextRef: (index: number, el: HTMLDivElement | null) => void;
}

const VisualLineRow = React.memo(function VisualLineRow({
  vLine,
  lineHeightPx,
  fontFamily,
  effectiveFontSize,
  fontWeight,
  letterSpacingCss,
  cursorColor,
  isDark,
  initialColor,
  registerSlotRef,
  registerInnerRef,
  registerTextRef,
}: VisualLineRowProps) {
  return (
    <div
      data-line-index={vLine.index}
      ref={(el) => registerSlotRef(vLine.index, el)}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        height: `${lineHeightPx}px`,
        willChange: 'transform, opacity',
      }}
    >
      <div
        ref={(el) => registerInnerRef(vLine.index, el)}
        style={{
          position: 'relative',
          width: `${Math.max(1, vLine.naturalWidth)}px`,
          transformOrigin: '0 0',
          willChange: 'transform',
        }}
      >
        {vLine.highlightRects.map((rect, hIdx) => (
          <div
            key={`hl-${hIdx}`}
            style={{
              position: 'absolute',
              left: `${rect.left}px`,
              top: `${rect.top}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
              backgroundColor: rgbaFromHex(
                cursorColor,
                rect.isActive ? (isDark ? 0.34 : 0.26) : isDark ? 0.16 : 0.12
              ),
              boxShadow: rect.isActive
                ? `inset 0 -1.5px 0 ${rgbaFromHex(cursorColor, 0.85)}`
                : undefined,
              borderRadius: '2px',
            }}
          />
        ))}

        {vLine.selectionRects.map((rect, rIdx) => (
          <div
            key={rIdx}
            style={{
              position: 'absolute',
              left: `${rect.left}px`,
              top: `${rect.top}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
              backgroundColor: 'var(--selection-fill)',
              borderRadius: '2px',
            }}
          />
        ))}

        <div
          data-line-text={vLine.index}
          ref={(el) => registerTextRef(vLine.index, el)}
          style={{
            width: 'max-content',
            minHeight: `${lineHeightPx}px`,
            fontFamily,
            fontSize: `${effectiveFontSize}px`,
            fontWeight,
            lineHeight: `${lineHeightPx}px`,
            letterSpacing: letterSpacingCss,
            color: initialColor,
            whiteSpace: 'pre',
            WebkitTextSizeAdjust: '100%',
            textSizeAdjust: '100%',
            margin: 0,
            padding: 0,
          }}
        >
          {vLine.text.length === 0 ? '\u200b' : vLine.text}
        </div>
      </div>
    </div>
  );
});

export const CentredEditor = React.forwardRef<CentredEditorHandle, CentredEditorProps>(
  function CentredEditor(
    {
      entryId,
      value,
      onChange,
      onUserActivity,
      theme,
      baseFontSize,
      cursorColor,
      cursorWidth,
      caretBlink,
      smoothMotion,
      typography,
      layout,
      focus,
      isOverlayOpen,
      isZenFocus = false,
      searchHighlight = null,
      caretJumpRequest = null,
    },
    ref
  ) {
    const isDark = isDarkTheme(theme);
    const prefersReducedMotion = usePrefersReducedMotion();
    const viewport = useViewportSize();

    // Gently adapt oversized font selections on narrow mobile screens while preserving desktop proportions
    const effectiveFontSize = useMemo(() => {
      if (viewport.width < 520) {
        return Math.min(baseFontSize, Math.max(18, Math.round(viewport.width * 0.062)));
      }
      return baseFontSize;
    }, [baseFontSize, viewport.width]);

    const fontDef = useMemo(() => getFontDefinition(typography.fontId), [typography.fontId]);
    const resolvedFontWeight = useMemo(
      () => resolveSupportedFontWeight(typography.fontId, typography.fontWeight),
      [typography.fontId, typography.fontWeight]
    );
    const letterSpacingCss = `${typography.letterSpacing}em`;
    const cursorStyle = useMemo(
      () => resolveVisibleCursorStyle(cursorColor, theme),
      [cursorColor, theme]
    );

    const geometry = useMemo(
      () =>
        computeEditorGeometry(
          viewport.width,
          viewport.height,
          effectiveFontSize,
          typography.lineHeight,
          layout,
          prefersReducedMotion ? Math.min(focus.activeLineScale, 1.06) : focus.activeLineScale
        ),
      [
        viewport.width,
        viewport.height,
        effectiveFontSize,
        typography.lineHeight,
        layout,
        focus.activeLineScale,
        prefersReducedMotion,
      ]
    );

    const containerRef = useRef<HTMLDivElement | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const wrappedMeasureRef = useRef<HTMLDivElement | null>(null);
    const singleLineMeasureRef = useRef<HTMLDivElement | null>(null);
    const linesHostRef = useRef<HTMLDivElement | null>(null);
    const caretElRef = useRef<HTMLDivElement | null>(null);
    const activeLineMarkerRef = useRef<HTMLDivElement | null>(null);

    const [isFocused, setIsFocused] = useState<boolean>(false);
    const [isActivelyTyping, setIsActivelyTyping] = useState<boolean>(false);
    const [fontsReadyTick, setFontsReadyTick] = useState<number>(0);

    const [measurement, setMeasurement] = useState<VisualDocumentMeasurement>(() => ({
      visualLines: [
        {
          index: 0,
          paragraphIndex: 0,
          text: '',
          globalStart: 0,
          globalEnd: 0,
          naturalWidth: 0,
          visibleWidth: 0,
          caretLocalX: 0,
          yOffset: 0,
          selectionRects: [],
          highlightRects: [],
        },
      ],
      activeVisualLineIndex: 0,
      activeCaretLocalOffset: 0,
      lineHeightPx: geometry.lineHeightPx,
      lineStepPx: geometry.lineStepPx,
      totalHeight: geometry.lineHeightPx,
    }));

    const selectionRef = useRef<SelectionState>({
      start: value.length,
      end: value.length,
      direction: 'none',
    });

    const paragraphCacheRef = useRef<Map<number, CachedParagraphSegments>>(new Map());
    const prevCacheConfigKeyRef = useRef<string>('');

    const lineSlotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
    const lineInnerRefs = useRef<Map<number, HTMLDivElement>>(new Map());
    const lineTextRefs = useRef<Map<number, HTMLDivElement>>(new Map());
    const hiddenLineSetRef = useRef<Set<number>>(new Set());

    const registerSlotRef = useCallback((index: number, el: HTMLDivElement | null) => {
      if (el) {
        lineSlotRefs.current.set(index, el);
      } else {
        lineSlotRefs.current.delete(index);
        hiddenLineSetRef.current.delete(index);
      }
    }, []);

    const registerInnerRef = useCallback((index: number, el: HTMLDivElement | null) => {
      if (el) lineInnerRefs.current.set(index, el);
      else lineInnerRefs.current.delete(index);
    }, []);

    const registerTextRef = useCallback((index: number, el: HTMLDivElement | null) => {
      if (el) lineTextRefs.current.set(index, el);
      else lineTextRefs.current.delete(index);
    }, []);

    const currentLinesRef = useRef<VisualLinePosition[]>([]);
    const targetLinesRef = useRef<{ y: number }[]>([]);

    const currentCaretRef = useRef<CaretVisualTarget>({
      x: geometry.anchorX,
      y: geometry.anchorY,
      height: Math.round(effectiveFontSize * 1.18),
    });
    const targetCaretRef = useRef<CaretVisualTarget>({
      x: geometry.anchorX,
      y: geometry.anchorY,
      height: Math.round(effectiveFontSize * 1.18),
    });

    const scrollOffsetYRef = useRef<number>(0);
    const targetScrollOffsetYRef = useRef<number>(0);

    const valueRef = useRef<string>(value);
    valueRef.current = value;
    const prevMeasuredValueRef = useRef<string>(value);
    const prevActiveVisualLineIndexRef = useRef<number>(0);
    const justSnappedForEntryRef = useRef<boolean>(false);
    const isComposingRef = useRef<boolean>(false);

    const measurementRef = useRef<VisualDocumentMeasurement>(measurement);
    measurementRef.current = measurement;
    const geometryRef = useRef(geometry);
    geometryRef.current = geometry;
    const themeRef = useRef<ThemeMode>(theme);
    themeRef.current = theme;
    const focusRef = useRef<FocusBehaviorSettings>(focus);
    focusRef.current = focus;
    const cursorWidthRef = useRef<number>(cursorWidth);
    cursorWidthRef.current = cursorWidth;
    const effectiveFontSizeRef = useRef<number>(effectiveFontSize);
    effectiveFontSizeRef.current = effectiveFontSize;
    const smoothMotionRef = useRef<boolean>(smoothMotion);
    smoothMotionRef.current = smoothMotion;
    const reducedMotionRef = useRef<boolean>(prefersReducedMotion);
    reducedMotionRef.current = prefersReducedMotion;
    const searchHighlightRef = useRef<SearchHighlightInput | null>(searchHighlight);
    searchHighlightRef.current = searchHighlight;

    const rafIdRef = useRef<number | null>(null);
    const typingIdleTimerRef = useRef<number | null>(null);
    const lastEntryIdRef = useRef<string>(entryId);
    const lastHandledJumpNonceRef = useRef<number>(0);
    const dragAnchorGlobalRef = useRef<number | null>(null);
    const touchStateRef = useRef<{
      startX: number;
      startY: number;
      lastY: number;
      lastTime: number;
      velocityY: number;
      isScrolling: boolean;
    } | null>(null);
    const touchInertiaRafRef = useRef<number | null>(null);
    const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

    useEffect(() => {
      if (typeof document === 'undefined' || !document.fonts) return;
      let active = true;
      const invalidateFonts = () => {
        if (active) {
          paragraphCacheRef.current.clear();
          setFontsReadyTick((t) => t + 1);
        }
      };
      void document.fonts.ready.then(invalidateFonts);
      document.fonts.addEventListener?.('loadingdone', invalidateFonts);
      return () => {
        active = false;
        document.fonts.removeEventListener?.('loadingdone', invalidateFonts);
      };
    }, [typography.fontId, resolvedFontWeight]);

    const focusEditor = useCallback(() => {
      const ta = textareaRef.current;
      if (!ta) return;
      ta.focus({ preventScroll: true });
      const len = ta.value.length;
      const start = Math.min(selectionRef.current.start, len);
      const end = Math.min(selectionRef.current.end, len);
      try {
        ta.setSelectionRange(start, end, selectionRef.current.direction);
      } catch {
        // Ignore
      }
      setIsFocused(document.activeElement === ta);
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        focus: focusEditor,
        blur: () => textareaRef.current?.blur(),
        isFocused: () => document.activeElement === textareaRef.current,
      }),
      [focusEditor]
    );

    /**
     * Applies per-visual-line independent horizontal centring, continuous focal zoom,
     * opacity, and colour directly to DOM elements in rAF with zero React re-renders.
     */
    const applyDOMTransforms = useCallback((): boolean => {
      const currentLines = currentLinesRef.current;
      const scrollY = scrollOffsetYRef.current;
      const latestMeasurement = measurementRef.current;
      const latestGeometry = geometryRef.current;
      const activeTheme = themeRef.current;
      const focusCfg = focusRef.current;
      const caretWidth = cursorWidthRef.current;
      const fontPx = effectiveFontSizeRef.current;
      const reducedMotion = reducedMotionRef.current;
      const useSmooth = smoothMotionRef.current && !reducedMotion;

      const {
        anchorX,
        anchorY,
        padX,
        viewportWidth,
        viewportHeight,
        columnWidth,
        lineHeightPx,
        lineStepPx,
        lockCursorToCenter,
      } = latestGeometry;
      const isScrolledAway = Math.abs(scrollY) > 2;
      const overscanPx = Math.max(120, lineHeightPx * 2);
      const minVisibleY = -overscanPx;
      const maxVisibleY = viewportHeight + overscanPx;
      const hiddenSet = hiddenLineSetRef.current;

      let activeLineScale = 1;
      let activeLineScreenX = anchorX;
      let activeLineScreenCenterY = anchorY;
      let needsMoreFrames = false;

      for (let i = 0; i < currentLines.length; i++) {
        const vLine = latestMeasurement.visualLines[i];
        const pos = currentLines[i];
        if (!vLine || !pos) continue;

        const screenTop = pos.y + scrollY;
        const screenBottom = screenTop + lineHeightPx;
        const isActive = i === latestMeasurement.activeVisualLineIndex;

        // Cull lines completely outside the viewport overscan band to keep long entries fast
        if (!isActive && (screenBottom < minVisibleY || screenTop > maxVisibleY)) {
          if (!hiddenSet.has(i)) {
            const slotEl = lineSlotRefs.current.get(i);
            if (slotEl) {
              slotEl.style.display = 'none';
            }
            hiddenSet.add(i);
          }
          pos.xShift = 0;
          continue;
        }

        const screenCenterY = screenTop + lineHeightPx / 2;
        const distance = Math.abs(screenCenterY - anchorY) / Math.max(1, lineStepPx);
        const { depthScale, depthOpacity, colorMix } = computeDepthProfile(distance, focusCfg, {
          reducedMotion,
        });

        const isActiveMode = isActive && !isScrolledAway;
        const edgeFade = computeViewportEdgeFade(screenCenterY, viewportHeight);
        const finalOpacity = Math.max(0, Math.min(1, depthOpacity * edgeFade));

        // Hide completely faded horizon lines unless active
        if (!isActive && finalOpacity <= 0.002 && Math.abs(screenCenterY - anchorY) > viewportHeight * 0.45) {
          if (!hiddenSet.has(i)) {
            const slotEl = lineSlotRefs.current.get(i);
            if (slotEl) {
              slotEl.style.display = 'none';
            }
            hiddenSet.add(i);
          }
          pos.xShift = 0;
          continue;
        }

        const innerOffsetY = (lineHeightPx - lineHeightPx * depthScale) / 2;
        const baseX = computeVisualLineX(
          vLine,
          isActiveMode,
          depthScale,
          padX,
          viewportWidth,
          columnWidth,
          anchorX,
          lockCursorToCenter
        );

        if (pos.lastModeActive !== isActiveMode) {
          if (useSmooth) {
            pos.xShift = pos.lastRenderedX - baseX;
            if (Math.abs(pos.xShift) > 0.08) {
              needsMoreFrames = true;
            } else {
              pos.xShift = 0;
            }
          } else {
            pos.xShift = 0;
          }
          pos.lastModeActive = isActiveMode;
        }

        const lineX = baseX + pos.xShift;
        pos.lastRenderedX = lineX;

        if (isActive) {
          activeLineScale = depthScale;
          activeLineScreenX = lineX;
          activeLineScreenCenterY = screenCenterY;
        }

        const slotEl = lineSlotRefs.current.get(i);
        const innerEl = lineInnerRefs.current.get(i);
        const textEl = lineTextRefs.current.get(i);

        if (slotEl) {
          if (hiddenSet.has(i)) {
            slotEl.style.display = '';
            hiddenSet.delete(i);
          }
          const visWidth = lockCursorToCenter
            ? vLine.naturalWidth * depthScale
            : Math.min(columnWidth, vLine.naturalWidth * depthScale);
          slotEl.style.width = `${Math.max(1, visWidth)}px`;
          slotEl.style.transform = `translate3d(${lineX.toFixed(2)}px, ${screenTop.toFixed(2)}px, 0)`;
          slotEl.style.opacity = finalOpacity.toFixed(3);
        }
        if (innerEl) {
          innerEl.style.transform = `translate3d(0, ${innerOffsetY.toFixed(2)}px, 0) scale(${depthScale.toFixed(5)})`;
        }
        if (textEl) {
          textEl.style.color = interpolateDepthColor(colorMix, activeTheme);
        }
      }

      const caretEl = caretElRef.current;
      if (caretEl) {
        const activeIdx = latestMeasurement.activeVisualLineIndex;
        const activeVLine = latestMeasurement.visualLines[activeIdx];
        const activePos = currentLines[activeIdx];

        let caretX = currentCaretRef.current.x;
        let caretScreenY = currentCaretRef.current.y + scrollY;

        if (activeVLine && activePos) {
          caretX = activePos.lastRenderedX + activeVLine.caretLocalX * activeLineScale;
          caretScreenY = activePos.y + scrollY + lineHeightPx / 2;
        }

        const caretHeight = Math.max(12, Math.round(fontPx * 1.18 * activeLineScale));
        const caretTop = caretScreenY - caretHeight / 2;
        const caretEdgeFade = computeViewportEdgeFade(caretScreenY, viewportHeight);

        caretEl.style.transform = `translate3d(${(caretX - caretWidth / 2).toFixed(2)}px, ${caretTop.toFixed(2)}px, 0)`;
        caretEl.style.height = `${caretHeight.toFixed(1)}px`;
        caretEl.style.opacity = isScrolledAway
          ? (0.28 * caretEdgeFade).toFixed(3)
          : isFocused
            ? '1'
            : '0.45';
      }

      // Quiet non-focus-only structural indicator for the active writing line
      const markerEl = activeLineMarkerRef.current;
      if (markerEl) {
        const markerEdgeFade = computeViewportEdgeFade(activeLineScreenCenterY, viewportHeight);
        const markerHeight = Math.max(10, Math.round(fontPx * 0.72 * activeLineScale));
        const markerX = Math.max(6, activeLineScreenX - 14);
        const markerTop = activeLineScreenCenterY - markerHeight / 2;
        const showMarker =
          latestMeasurement.visualLines.length > 1 &&
          (!lockCursorToCenter || activeLineScreenX >= 20) &&
          activeLineScreenCenterY > -24 &&
          activeLineScreenCenterY < viewportHeight + 24;
        markerEl.style.display = showMarker ? '' : 'none';
        if (showMarker) {
          markerEl.style.transform = `translate3d(${markerX.toFixed(2)}px, ${markerTop.toFixed(2)}px, 0)`;
          markerEl.style.height = `${markerHeight}px`;
          markerEl.style.opacity = ((isScrolledAway ? 0.16 : isFocused ? 0.34 : 0.18) * markerEdgeFade).toFixed(3);
        }
      }

      return needsMoreFrames;
    }, [isFocused]);

    const startAnimationLoop = useCallback(() => {
      if (rafIdRef.current !== null) return;

      const step = () => {
        const reduced = reducedMotionRef.current;
        const instant = !smoothMotion || reduced;
        const targets = targetLinesRef.current;
        const currents = currentLinesRef.current;
        const latestMeasurement = measurementRef.current;
        const latestGeometry = geometryRef.current;
        const focusCfg = focusRef.current;

        if (currents.length !== targets.length) {
          const isScrolledAway = Math.abs(targetScrollOffsetYRef.current) > 2;
          scrollOffsetYRef.current = targetScrollOffsetYRef.current;
          currentLinesRef.current = targets.map((t, idx) => {
            const vLine = latestMeasurement.visualLines[idx];
            const screenCenterY = t.y + scrollOffsetYRef.current + latestGeometry.lineHeightPx / 2;
            const distance =
              Math.abs(screenCenterY - latestGeometry.anchorY) /
              Math.max(1, latestGeometry.lineStepPx);
            const { depthScale } = computeDepthProfile(distance, focusCfg, {
              reducedMotion: reduced,
            });
            const isActiveMode = idx === latestMeasurement.activeVisualLineIndex && !isScrolledAway;
            const x = vLine
              ? computeVisualLineX(
                  vLine,
                  isActiveMode,
                  depthScale,
                  latestGeometry.padX,
                  latestGeometry.viewportWidth,
                  latestGeometry.columnWidth,
                  latestGeometry.anchorX,
                  latestGeometry.lockCursorToCenter
                )
              : latestGeometry.anchorX;
            return { y: t.y, xShift: 0, lastModeActive: isActiveMode, lastRenderedX: x };
          });
          currentCaretRef.current = { ...targetCaretRef.current };
          applyDOMTransforms();
          rafIdRef.current = null;
          return;
        }

        if (instant) {
          for (let i = 0; i < targets.length; i++) {
            currents[i].y = targets[i].y;
            currents[i].xShift = 0;
          }
          currentCaretRef.current = { ...targetCaretRef.current };
          scrollOffsetYRef.current = targetScrollOffsetYRef.current;
          applyDOMTransforms();
          rafIdRef.current = null;
          return;
        }

        let anyMoving = false;
        const speedNorm = Math.max(0.4, Math.min(1.6, focusCfg.transitionSpeed));
        const posAlpha = Math.max(0.18, Math.min(0.62, 0.36 * speedNorm));
        const scrollAlpha = Math.max(0.28, Math.min(0.75, 0.52 * speedNorm));

        for (let i = 0; i < targets.length; i++) {
          const tgt = targets[i];
          const cur = currents[i];

          cur.y += (tgt.y - cur.y) * posAlpha;
          if (Math.abs(tgt.y - cur.y) > 0.08) {
            anyMoving = true;
          } else {
            cur.y = tgt.y;
          }

          if (cur.xShift !== 0) {
            cur.xShift += (0 - cur.xShift) * posAlpha;
            if (Math.abs(cur.xShift) > 0.08) {
              anyMoving = true;
            } else {
              cur.xShift = 0;
            }
          }
        }

        const cCur = currentCaretRef.current;
        const cTgt = targetCaretRef.current;
        cCur.x += (cTgt.x - cCur.x) * posAlpha;
        cCur.y += (cTgt.y - cCur.y) * posAlpha;
        cCur.height += (cTgt.height - cCur.height) * posAlpha;

        if (
          Math.abs(cTgt.x - cCur.x) > 0.08 ||
          Math.abs(cTgt.y - cCur.y) > 0.08 ||
          Math.abs(cTgt.height - cCur.height) > 0.1
        ) {
          anyMoving = true;
        } else {
          cCur.x = cTgt.x;
          cCur.y = cTgt.y;
          cCur.height = cTgt.height;
        }

        scrollOffsetYRef.current +=
          (targetScrollOffsetYRef.current - scrollOffsetYRef.current) * scrollAlpha;
        if (Math.abs(targetScrollOffsetYRef.current - scrollOffsetYRef.current) > 0.08) {
          anyMoving = true;
        } else {
          scrollOffsetYRef.current = targetScrollOffsetYRef.current;
        }

        const transformNeedsMore = applyDOMTransforms();

        if (anyMoving || transformNeedsMore) {
          rafIdRef.current = window.requestAnimationFrame(step);
        } else {
          rafIdRef.current = null;
        }
      };

      rafIdRef.current = window.requestAnimationFrame(step);
    }, [applyDOMTransforms, smoothMotion, prefersReducedMotion]);

    useEffect(() => {
      return () => {
        if (rafIdRef.current !== null) window.cancelAnimationFrame(rafIdRef.current);
        if (touchInertiaRafRef.current !== null) window.cancelAnimationFrame(touchInertiaRafRef.current);
        if (typingIdleTimerRef.current !== null) window.clearTimeout(typingIdleTimerRef.current);
      };
    }, []);

    const cancelTouchInertia = useCallback(() => {
      if (touchInertiaRafRef.current !== null) {
        window.cancelAnimationFrame(touchInertiaRafRef.current);
        touchInertiaRafRef.current = null;
      }
    }, []);

    const bakeScrollOffsetBeforeEdit = useCallback(() => {
      cancelTouchInertia();
      const sy = scrollOffsetYRef.current;
      if (Math.abs(sy) < 0.01) {
        scrollOffsetYRef.current = 0;
        targetScrollOffsetYRef.current = 0;
        return;
      }
      for (let i = 0; i < currentLinesRef.current.length; i++) {
        currentLinesRef.current[i].y += sy;
      }
      currentCaretRef.current.y += sy;
      scrollOffsetYRef.current = 0;
      targetScrollOffsetYRef.current = 0;
    }, []);

    const syncEditorLayout = useCallback(
      (snap: boolean = false) => {
        const wrapRoot = wrappedMeasureRef.current;
        const singleLineEl = singleLineMeasureRef.current;
        const ta = textareaRef.current;
        if (!wrapRoot || !singleLineEl) return;

        const currentValue = valueRef.current;
        const paragraphs = currentValue.split('\n');
        const selStart = ta ? ta.selectionStart : selectionRef.current.start;
        const selEnd = ta ? ta.selectionEnd : selectionRef.current.end;
        const selDir = (ta?.selectionDirection ?? selectionRef.current.direction) as
          | 'forward'
          | 'backward'
          | 'none';
        selectionRef.current = { start: selStart, end: selEnd, direction: selDir };

        const activeCaretGlobal = selDir === 'backward' ? selStart : selEnd;
        const cacheConfigKey = `${geometry.writingWidth}|${geometry.lockCursorToCenter ? '1' : '0'}|${typography.fontId}|${effectiveFontSize}|${resolvedFontWeight}|${typography.letterSpacing}|${geometry.lineHeightPx}|${geometry.lineStepPx}|${geometry.paragraphGapPx}|${fontsReadyTick}`;

        const measured = measureVisualDocument(
          wrapRoot,
          singleLineEl,
          paragraphs,
          activeCaretGlobal,
          selStart,
          selEnd,
          geometry,
          paragraphCacheRef.current,
          cacheConfigKey,
          prevCacheConfigKeyRef,
          searchHighlightRef.current
        );

        const activeIdx = measured.activeVisualLineIndex;
        const activeVLine = measured.visualLines[activeIdx];
        const activeYOffset = activeVLine?.yOffset ?? 0;
        const activeSlotTop = geometry.anchorY - geometry.lineHeightPx / 2;

        const nextTargets = measured.visualLines.map((vLine) => ({
          y: activeSlotTop + (vLine.yOffset - activeYOffset),
        }));

        const effectiveActiveScale = reducedMotionRef.current
          ? Math.min(focusRef.current.activeLineScale, 1.06)
          : focusRef.current.activeLineScale;
        const activeScaleApplied =
          1 + (effectiveActiveScale - 1) * Math.max(0, Math.min(1, focusRef.current.intensity));

        const activeX = computeVisualLineX(
          activeVLine,
          true,
          activeScaleApplied,
          geometry.padX,
          geometry.viewportWidth,
          geometry.columnWidth,
          geometry.anchorX,
          geometry.lockCursorToCenter
        );

        const isValueEdit = prevMeasuredValueRef.current !== currentValue;
        const prevActiveIdx = prevActiveVisualLineIndexRef.current;
        prevMeasuredValueRef.current = currentValue;
        prevActiveVisualLineIndexRef.current = activeIdx;

        targetLinesRef.current = nextTargets;
        targetCaretRef.current = {
          x: activeX + activeVLine.caretLocalX * activeScaleApplied,
          y: geometry.anchorY,
          height: Math.max(14, Math.round(effectiveFontSize * 1.18)),
        };

        measurementRef.current = measured;
        setMeasurement(measured);

        const scrollY = scrollOffsetYRef.current;
        const isScrolledAway = Math.abs(scrollY) > 2;
        const focusCfg = focusRef.current;
        const reduced = reducedMotionRef.current;

        const createPositionAtY = (idx: number, y: number): VisualLinePosition => {
          const vLine = measured.visualLines[idx];
          const screenCenterY = y + scrollY + geometry.lineHeightPx / 2;
          const distance =
            Math.abs(screenCenterY - geometry.anchorY) / Math.max(1, geometry.lineStepPx);
          const { depthScale } = computeDepthProfile(distance, focusCfg, {
            reducedMotion: reduced,
          });
          const isActiveMode = idx === activeIdx && !isScrolledAway;
          const baseX = computeVisualLineX(
            vLine,
            isActiveMode,
            depthScale,
            geometry.padX,
            geometry.viewportWidth,
            geometry.columnWidth,
            geometry.anchorX,
            geometry.lockCursorToCenter
          );
          return {
            y,
            xShift: 0,
            lastModeActive: isActiveMode,
            lastRenderedX: baseX,
          };
        };

        const seedFromOld = (
          idx: number,
          oldPos: VisualLinePosition,
          resetXShift: boolean
        ): VisualLinePosition => {
          const vLine = measured.visualLines[idx];
          const screenCenterY = oldPos.y + scrollY + geometry.lineHeightPx / 2;
          const distance =
            Math.abs(screenCenterY - geometry.anchorY) / Math.max(1, geometry.lineStepPx);
          const { depthScale } = computeDepthProfile(distance, focusCfg, {
            reducedMotion: reduced,
          });
          const isActiveMode = idx === activeIdx && !isScrolledAway;
          const newBaseX = computeVisualLineX(
            vLine,
            isActiveMode,
            depthScale,
            geometry.padX,
            geometry.viewportWidth,
            geometry.columnWidth,
            geometry.anchorX,
            geometry.lockCursorToCenter
          );
          const xShift = resetXShift ? 0 : oldPos.lastRenderedX - newBaseX;
          return {
            y: oldPos.y,
            xShift,
            lastModeActive: isActiveMode,
            lastRenderedX: newBaseX + xShift,
          };
        };

        if (snap) {
          if (rafIdRef.current !== null) {
            window.cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = null;
          }
          currentLinesRef.current = nextTargets.map((t, idx) => createPositionAtY(idx, t.y));
          currentCaretRef.current = { ...targetCaretRef.current };
          scrollOffsetYRef.current = targetScrollOffsetYRef.current;
          applyDOMTransforms();
        } else {
          const old = currentLinesRef.current;
          if (old.length === nextTargets.length) {
            currentLinesRef.current = nextTargets.map((tgt, idx) => {
              const oldPos = old[idx];
              if (!oldPos) return createPositionAtY(idx, tgt.y);
              const isTypingOnSameActiveLine =
                idx === activeIdx && prevActiveIdx === activeIdx && isValueEdit;
              return seedFromOld(idx, oldPos, isTypingOnSameActiveLine);
            });
          } else if (nextTargets.length > old.length) {
            const diff = nextTargets.length - old.length;
            currentLinesRef.current = nextTargets.map((tgt, idx) => {
              if (idx < activeIdx && idx < old.length) {
                return seedFromOld(idx, old[idx], false);
              }
              if (idx > activeIdx && idx - diff >= 0 && idx - diff < old.length) {
                return seedFromOld(idx, old[idx - diff], false);
              }
              return createPositionAtY(idx, tgt.y);
            });
            currentCaretRef.current = { ...targetCaretRef.current };
          } else {
            const diff = old.length - nextTargets.length;
            currentLinesRef.current = nextTargets.map((tgt, idx) => {
              if (idx <= activeIdx && idx < old.length) {
                const sameActiveRow =
                  idx === activeIdx &&
                  prevActiveIdx === activeIdx &&
                  isValueEdit &&
                  Math.abs(old[idx].y - tgt.y) < 0.5;
                return seedFromOld(idx, old[idx], sameActiveRow);
              }
              if (idx > activeIdx && idx + diff < old.length) {
                return seedFromOld(idx, old[idx + diff], false);
              }
              return createPositionAtY(idx, tgt.y);
            });
          }

          startAnimationLoop();
        }
      },
      [
        geometry,
        effectiveFontSize,
        typography.fontId,
        resolvedFontWeight,
        typography.letterSpacing,
        fontsReadyTick,
        applyDOMTransforms,
        startAnimationLoop,
      ]
    );

    useLayoutEffect(() => {
      applyDOMTransforms();
    }, [measurement, theme, focus, cursorWidth, prefersReducedMotion, applyDOMTransforms]);

    useLayoutEffect(() => {
      if (lastEntryIdRef.current !== entryId) {
        lastEntryIdRef.current = entryId;
        justSnappedForEntryRef.current = true;
        paragraphCacheRef.current.clear();

        const hasJump =
          caretJumpRequest &&
          caretJumpRequest.entryId === entryId &&
          caretJumpRequest.nonce !== lastHandledJumpNonceRef.current;

        const targetPos = hasJump
          ? Math.max(0, Math.min(value.length, caretJumpRequest.offset))
          : value.length;

        if (hasJump && caretJumpRequest) {
          lastHandledJumpNonceRef.current = caretJumpRequest.nonce;
        }

        selectionRef.current = { start: targetPos, end: targetPos, direction: 'none' };
        targetScrollOffsetYRef.current = 0;
        scrollOffsetYRef.current = 0;

        if (textareaRef.current) {
          textareaRef.current.value = value;
          try {
            textareaRef.current.setSelectionRange(targetPos, targetPos, 'none');
          } catch {
            // Ignore
          }
        }
        syncEditorLayout(true);
        if (!isOverlayOpen) {
          window.requestAnimationFrame(() => focusEditor());
        }
      }
    }, [entryId, value, isOverlayOpen, caretJumpRequest, syncEditorLayout, focusEditor]);

    useLayoutEffect(() => {
      if (
        caretJumpRequest &&
        caretJumpRequest.entryId === entryId &&
        caretJumpRequest.nonce !== lastHandledJumpNonceRef.current
      ) {
        lastHandledJumpNonceRef.current = caretJumpRequest.nonce;
        const targetPos = Math.max(0, Math.min(valueRef.current.length, caretJumpRequest.offset));
        bakeScrollOffsetBeforeEdit();
        selectionRef.current = { start: targetPos, end: targetPos, direction: 'none' };
        if (textareaRef.current) {
          try {
            textareaRef.current.setSelectionRange(targetPos, targetPos, 'none');
          } catch {
            // Ignore
          }
        }
        syncEditorLayout(false);
        if (!isOverlayOpen) {
          window.requestAnimationFrame(() => focusEditor());
        }
      }
    }, [
      caretJumpRequest,
      entryId,
      isOverlayOpen,
      bakeScrollOffsetBeforeEdit,
      syncEditorLayout,
      focusEditor,
    ]);

    useLayoutEffect(() => {
      syncEditorLayout(true);
    }, [
      geometry.viewportWidth,
      geometry.viewportHeight,
      geometry.anchorY,
      geometry.padX,
      geometry.writingWidth,
      geometry.lineHeightPx,
      geometry.lineStepPx,
      geometry.paragraphGapPx,
      geometry.lockCursorToCenter,
      effectiveFontSize,
      typography.fontId,
      resolvedFontWeight,
      typography.letterSpacing,
      fontsReadyTick,
      syncEditorLayout,
    ]);

    useLayoutEffect(() => {
      if (justSnappedForEntryRef.current) {
        justSnappedForEntryRef.current = false;
        return;
      }
      syncEditorLayout(false);
    }, [value, searchHighlight, syncEditorLayout]);

    useEffect(() => {
      if (!isOverlayOpen) focusEditor();
    }, [focusEditor, isOverlayOpen]);

    const markTypingActive = useCallback(() => {
      setIsActivelyTyping(true);
      onUserActivity?.();
      if (typingIdleTimerRef.current !== null) {
        window.clearTimeout(typingIdleTimerRef.current);
      }
      typingIdleTimerRef.current = window.setTimeout(() => {
        setIsActivelyTyping(false);
        typingIdleTimerRef.current = null;
      }, 520);
    }, [onUserActivity]);

    const handleSelectionSync = useCallback(() => {
      if (isComposingRef.current) return;
      const ta = textareaRef.current;
      if (!ta) return;
      ta.scrollTop = 0;
      ta.scrollLeft = 0;
      bakeScrollOffsetBeforeEdit();
      syncEditorLayout(false);
    }, [bakeScrollOffsetBeforeEdit, syncEditorLayout]);

    const handleCompositionStart = () => {
      isComposingRef.current = true;
      bakeScrollOffsetBeforeEdit();
      markTypingActive();
    };

    const handleCompositionEnd = (e: React.CompositionEvent<HTMLTextAreaElement>) => {
      isComposingRef.current = false;
      const ta = e.currentTarget;
      ta.scrollTop = 0;
      ta.scrollLeft = 0;
      bakeScrollOffsetBeforeEdit();
      markTypingActive();
      onChange(ta.value);
      window.requestAnimationFrame(() => syncEditorLayout(false));
    };

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const ta = e.currentTarget;
      ta.scrollTop = 0;
      ta.scrollLeft = 0;
      bakeScrollOffsetBeforeEdit();
      markTypingActive();
      onChange(ta.value);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (isComposingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) return;
      const navKeys = [
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Home',
        'End',
        'PageUp',
        'PageDown',
      ];
      if (navKeys.includes(e.key)) {
        bakeScrollOffsetBeforeEdit();
        markTypingActive();
        window.requestAnimationFrame(handleSelectionSync);
      }
    };

    const applyScrollDelta = useCallback(
      (deltaY: number) => {
        const targets = targetLinesRef.current;
        const lines = measurementRef.current.visualLines;
        if (targets.length === 0 || lines.length === 0) return;

        const lh = geometryRef.current.lineHeightPx;
        const firstCenterY = targets[0].y + lh / 2;
        const lastCenterY = targets[targets.length - 1].y + lh / 2;

        const maxScrollUp = Math.max(0, geometryRef.current.anchorY - firstCenterY);
        const minScrollDown = Math.min(0, geometryRef.current.anchorY - lastCenterY);

        const nextScroll = Math.max(
          minScrollDown,
          Math.min(maxScrollUp, targetScrollOffsetYRef.current - deltaY)
        );
        targetScrollOffsetYRef.current = nextScroll;
        startAnimationLoop();
      },
      [startAnimationLoop]
    );

    const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      if (isOverlayOpen) return;
      if (measurementRef.current.visualLines.length <= 1) return;
      applyScrollDelta(e.deltaY);
    };

    const hitTestClientPoint = useCallback((clientX: number, clientY: number): number => {
      const vLines = measurementRef.current.visualLines;
      if (vLines.length === 0) return 0;

      let chosenIdx = 0;
      let bestDist = Number.POSITIVE_INFINITY;

      for (let i = 0; i < vLines.length; i++) {
        if (hiddenLineSetRef.current.has(i)) continue;
        const slotEl = lineSlotRefs.current.get(i);
        if (!slotEl) continue;
        const r = slotEl.getBoundingClientRect();
        if (r.height === 0) continue;
        const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
        if (dy < bestDist) {
          bestDist = dy;
          chosenIdx = i;
          if (dy === 0) break;
        }
      }

      const vLine = vLines[chosenIdx];
      const textEl = lineTextRefs.current.get(chosenIdx);
      if (!vLine || !textEl) return vLine?.globalStart ?? 0;

      const nextLine = vLines[chosenIdx + 1];
      const isLastInPara = !nextLine || nextLine.paragraphIndex !== vLine.paragraphIndex;

      const localOffset = hitTestVisualLineElement(
        textEl,
        vLine.text,
        isLastInPara,
        clientX,
        clientY
      );
      return vLine.globalStart + localOffset;
    }, []);

    const handlePointerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
      if (e.button !== 0 || isOverlayOpen) return;
      e.preventDefault();

      const ta = textareaRef.current;
      if (!ta) return;

      const idx = hitTestClientPoint(e.clientX, e.clientY);

      if (e.detail === 2) {
        let wordStart = idx;
        let wordEnd = idx;
        while (wordStart > 0 && /\S/.test(value[wordStart - 1])) wordStart--;
        while (wordEnd < value.length && /\S/.test(value[wordEnd])) wordEnd++;
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(wordStart, wordEnd, 'forward');
        dragAnchorGlobalRef.current = null;
        handleSelectionSync();
        return;
      }

      if (e.detail >= 3) {
        const paragraphs = value.split('\n');
        let acc = 0;
        for (let i = 0; i < paragraphs.length; i++) {
          const end = acc + paragraphs[i].length;
          if (idx <= end) {
            ta.focus({ preventScroll: true });
            ta.setSelectionRange(acc, end, 'forward');
            dragAnchorGlobalRef.current = null;
            handleSelectionSync();
            return;
          }
          acc = end + 1;
        }
      }

      dragAnchorGlobalRef.current = idx;
      ta.focus({ preventScroll: true });
      if (e.shiftKey) {
        const anchor = selectionRef.current.start;
        const start = Math.min(anchor, idx);
        const end = Math.max(anchor, idx);
        ta.setSelectionRange(start, end, idx < anchor ? 'backward' : 'forward');
      } else {
        ta.setSelectionRange(idx, idx, 'none');
      }
      setIsFocused(true);
      handleSelectionSync();
    };

    useEffect(() => {
      const handleWindowMouseMove = (e: MouseEvent) => {
        if (dragAnchorGlobalRef.current === null) return;
        const ta = textareaRef.current;
        if (!ta) return;
        const focusIdx = hitTestClientPoint(e.clientX, e.clientY);
        const anchor = dragAnchorGlobalRef.current;
        const start = Math.min(anchor, focusIdx);
        const end = Math.max(anchor, focusIdx);
        ta.setSelectionRange(start, end, focusIdx < anchor ? 'backward' : 'forward');
        syncEditorLayout(false);
      };

      const handleWindowMouseUp = () => {
        dragAnchorGlobalRef.current = null;
      };

      window.addEventListener('mousemove', handleWindowMouseMove);
      window.addEventListener('mouseup', handleWindowMouseUp);
      return () => {
        window.removeEventListener('mousemove', handleWindowMouseMove);
        window.removeEventListener('mouseup', handleWindowMouseUp);
      };
    }, [hitTestClientPoint, syncEditorLayout]);

    const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
      if (isOverlayOpen || e.touches.length !== 1) return;
      cancelTouchInertia();
      const touch = e.touches[0];
      touchStateRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        lastY: touch.clientY,
        lastTime: performance.now(),
        velocityY: 0,
        isScrolling: false,
      };
    };

    const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
      if (isOverlayOpen || e.touches.length !== 1 || !touchStateRef.current) return;
      const touch = e.touches[0];
      const state = touchStateRef.current;
      const now = performance.now();
      const dt = Math.max(1, now - state.lastTime);
      const dy = state.lastY - touch.clientY;
      const totalDy = Math.abs(touch.clientY - state.startY);
      const totalDx = Math.abs(touch.clientX - state.startX);

      if (!state.isScrolling && (totalDy > 10 || totalDx > 10)) {
        state.isScrolling = true;
      }

      if (state.isScrolling && measurementRef.current.visualLines.length > 1) {
        const instVel = dy / dt;
        state.velocityY = state.velocityY * 0.45 + instVel * 0.55;
        applyScrollDelta(dy);
      }
      state.lastY = touch.clientY;
      state.lastTime = now;
    };

    const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
      const state = touchStateRef.current;
      touchStateRef.current = null;
      if (!state || isOverlayOpen) return;

      if (state.isScrolling) {
        if (
          !reducedMotionRef.current &&
          measurementRef.current.visualLines.length > 1 &&
          Math.abs(state.velocityY) > 0.14
        ) {
          let velocity = Math.max(-2.6, Math.min(2.6, state.velocityY));
          let prevTime = performance.now();
          const glide = (now: number) => {
            const dt = Math.min(32, Math.max(4, now - prevTime));
            prevTime = now;
            const delta = velocity * dt;
            if (Math.abs(delta) < 0.35) {
              touchInertiaRafRef.current = null;
              return;
            }
            applyScrollDelta(delta);
            velocity *= Math.pow(0.92, dt / 16);
            touchInertiaRafRef.current = window.requestAnimationFrame(glide);
          };
          touchInertiaRafRef.current = window.requestAnimationFrame(glide);
        }
        return;
      }

      const touch = e.changedTouches[0];
      const ta = textareaRef.current;
      if (!ta || !touch) return;

      // Ensure tapped line is visible before hit-testing
      const idx = hitTestClientPoint(touch.clientX, touch.clientY);
      const now = Date.now();
      const prevTap = lastTapRef.current;
      const isDoubleTap =
        prevTap !== null &&
        now - prevTap.time < 320 &&
        Math.hypot(touch.clientX - prevTap.x, touch.clientY - prevTap.y) < 28;

      if (isDoubleTap) {
        lastTapRef.current = null;
        let wordStart = idx;
        let wordEnd = idx;
        while (wordStart > 0 && /\S/.test(value[wordStart - 1])) wordStart--;
        while (wordEnd < value.length && /\S/.test(value[wordEnd])) wordEnd++;
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(wordStart, wordEnd, 'forward');
        setIsFocused(true);
        handleSelectionSync();
        return;
      }

      lastTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(idx, idx, 'none');
      setIsFocused(true);
      handleSelectionSync();
    };

    const measureBaseStyle: React.CSSProperties = useMemo(
      () => ({
        position: 'fixed',
        top: 0,
        left: 0,
        zIndex: -1,
        visibility: 'hidden',
        pointerEvents: 'none',
        fontFamily: fontDef.fontFamily,
        fontSize: `${effectiveFontSize}px`,
        fontWeight: resolvedFontWeight,
        lineHeight: `${geometry.lineHeightPx}px`,
        letterSpacing: letterSpacingCss,
        WebkitTextSizeAdjust: '100%',
        textSizeAdjust: '100%',
        boxSizing: 'border-box',
        margin: 0,
        padding: 0,
      }),
      [
        fontDef.fontFamily,
        effectiveFontSize,
        resolvedFontWeight,
        geometry.lineHeightPx,
        letterSpacingCss,
      ]
    );

    const edgeMaskPx = Math.min(36, Math.max(10, geometry.padX - 2));

    const initialInkColor = useMemo(() => interpolateDepthColor(0, theme), [theme]);
    const hasSelection = measurement.visualLines.some((line) => line.selectionRects.length > 0);
    const showCaret = !isOverlayOpen && !hasSelection;
    const caretShouldBlink = caretBlink && !prefersReducedMotion && !isActivelyTyping && isFocused;

    return (
      <div
        ref={containerRef}
        onMouseDown={handlePointerMouseDown}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onWheel={handleWheel}
        className="fixed overflow-hidden cursor-text"
        style={{
          top: `${viewport.offsetTop}px`,
          left: `${viewport.offsetLeft}px`,
          width: `${viewport.width}px`,
          height: `${viewport.height}px`,
          backgroundColor: 'var(--bg-canvas)',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        {/* Off-screen wrapped paragraph measurement mirror */}
        <div ref={wrappedMeasureRef} aria-hidden="true" style={measureBaseStyle} />

        {/* Off-screen single-line exact width/caret measurement element */}
        <div
          ref={singleLineMeasureRef}
          aria-hidden="true"
          style={{
            ...measureBaseStyle,
            whiteSpace: 'pre',
            width: 'max-content',
          }}
        />

        {/* Independent visual-line rendering surface */}
        <div
          ref={linesHostRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            maskImage: geometry.lockCursorToCenter
              ? `linear-gradient(to right, transparent 0px, black ${edgeMaskPx}px, black calc(100% - ${edgeMaskPx}px), transparent 100%)`
              : undefined,
            WebkitMaskImage: geometry.lockCursorToCenter
              ? `linear-gradient(to right, transparent 0px, black ${edgeMaskPx}px, black calc(100% - ${edgeMaskPx}px), transparent 100%)`
              : undefined,
          }}
        >
          {measurement.visualLines.map((vLine) => (
            <VisualLineRow
              key={vLine.index}
              vLine={vLine}
              lineHeightPx={geometry.lineHeightPx}
              fontFamily={fontDef.fontFamily}
              effectiveFontSize={effectiveFontSize}
              fontWeight={resolvedFontWeight}
              letterSpacingCss={letterSpacingCss}
              cursorColor={cursorColor}
              isDark={isDark}
              initialColor={initialInkColor}
              registerSlotRef={registerSlotRef}
              registerInnerRef={registerInnerRef}
              registerTextRef={registerTextRef}
            />
          ))}
        </div>

        {/* Authoritative editable input layer matching wrappedMeasureRef geometry */}
        <textarea
          ref={textareaRef}
          aria-label="Journal entry editor"
          aria-multiline="true"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          onSelect={handleSelectionSync}
          onKeyUp={handleSelectionSync}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          onScroll={(e) => {
            e.currentTarget.scrollTop = 0;
            e.currentTarget.scrollLeft = 0;
          }}
          spellCheck={false}
          autoCapitalize="sentences"
          autoComplete="off"
          autoCorrect="on"
          className="meridian-input-layer"
          style={{
            position: 'fixed',
            top: `${geometry.anchorY}px`,
            left: 0,
            width: `${geometry.writingWidth}px`,
            height: `${geometry.lineHeightPx}px`,
            fontFamily: fontDef.fontFamily,
            fontSize: `${effectiveFontSize}px`,
            fontWeight: resolvedFontWeight,
            lineHeight: `${geometry.lineHeightPx}px`,
            letterSpacing: letterSpacingCss,
            whiteSpace: 'pre-wrap',
            overflowWrap: 'break-word',
            wordBreak: 'normal',
            opacity: 0,
            pointerEvents: 'none',
            zIndex: 0,
          }}
        />

        {/* Quiet non-focus-only active-line indicator (helpful with low contrast or reduced motion) */}
        <div
          ref={activeLineMarkerRef}
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '1.5px',
            borderRadius: '1px',
            backgroundColor: cursorStyle.backgroundColor,
            pointerEvents: 'none',
            zIndex: 15,
            display: 'none',
          }}
        />

        {/* Independent active cursor */}
        {showCaret && (
          <div
            ref={caretElRef}
            aria-hidden="true"
            className={caretShouldBlink ? 'meridian-caret-blinking' : undefined}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: `${cursorWidth}px`,
              borderRadius: `${Math.min(2, cursorWidth / 2)}px`,
              backgroundColor: cursorStyle.backgroundColor,
              boxShadow: cursorStyle.boxShadow,
              opacity: isFocused ? 1 : 0.45,
              pointerEvents: 'none',
              zIndex: 20,
              willChange: 'transform, opacity',
              transition: prefersReducedMotion
                ? 'none'
                : 'background-color 120ms ease, width 120ms ease',
            }}
          />
        )}

        {/* Disappearing empty-page whisper beneath the centred caret */}
        {value.length === 0 && !isOverlayOpen && !isZenFocus && (
          <div
            aria-hidden="true"
            className="pointer-events-none select-none text-center px-6"
            style={{
              position: 'absolute',
              top: `${Math.round(geometry.anchorY + geometry.lineHeightPx * 0.92)}px`,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'min(90vw, 440px)',
              color: 'var(--text-muted)',
              fontSize: '12px',
              lineHeight: 1.5,
              opacity: isFocused ? 0.52 : 0.34,
              transition: prefersReducedMotion ? 'none' : 'opacity 140ms ease',
            }}
          >
            {viewport.width < 520
              ? 'Tap and begin writing · scroll to revisit lines'
              : 'Begin typing — scroll to revisit lines · ⌘K for search & commands'}
          </div>
        )}
      </div>
    );
  }
);
