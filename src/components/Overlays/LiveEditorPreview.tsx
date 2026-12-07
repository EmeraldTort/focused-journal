import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EditorSettings } from '../../types/journal';
import {
  getFontDefinition,
  getThemeDefinition,
  resolveSupportedFontWeight,
  resolveVisibleCursorStyle,
} from '../../utils/editorAppearance';
import {
  CachedParagraphSegments,
  computeDepthProfile,
  computeEditorGeometry,
  computeVisualLineX,
  interpolateDepthColor,
  measureVisualDocument,
  VisualDocumentMeasurement,
} from '../CentredEditor/measureCaret';

interface LiveEditorPreviewProps {
  settings: EditorSettings;
}

const SAMPLE_PARAGRAPHS = [
  'Morning light settles across the desk before the street wakes.',
  'Writing slowly lets half-formed thoughts find their natural rhythm and wrap cleanly across the page without rushing.',
  'Each line drifts upward as the active thought stays centred.',
  'Quiet persistence turns fleeting reflections into a lasting record.',
];

export const LiveEditorPreview: React.FC<LiveEditorPreviewProps> = ({ settings }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const wrapMeasureRef = useRef<HTMLDivElement | null>(null);
  const singleLineMeasureRef = useRef<HTMLDivElement | null>(null);
  const paragraphCacheRef = useRef<Map<number, CachedParagraphSegments>>(new Map());
  const prevCacheKeyRef = useRef<string>('');

  const [boxSize, setBoxSize] = useState<{ width: number; height: number }>({
    width: 360,
    height: 300,
  });
  const [previewLineStep, setPreviewLineStep] = useState<number | null>(null);
  const [scrollDeltaPx, setScrollDeltaPx] = useState<number>(0);

  const themeDef = useMemo(() => getThemeDefinition(settings.theme), [settings.theme]);
  const fontDef = useMemo(
    () => getFontDefinition(settings.typography.fontId),
    [settings.typography.fontId]
  );
  const fontWeight = useMemo(
    () => resolveSupportedFontWeight(settings.typography.fontId, settings.typography.fontWeight),
    [settings.typography.fontId, settings.typography.fontWeight]
  );
  const cursorStyle = useMemo(
    () => resolveVisibleCursorStyle(settings.cursorColor, settings.theme),
    [settings.cursorColor, settings.theme]
  );

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 40 && rect.height > 40) {
        setBoxSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const previewScale = useMemo(
    () => Math.min(0.56, Math.max(0.38, boxSize.width / 820)),
    [boxSize.width]
  );

  const virtualWidth = Math.max(480, Math.round(boxSize.width / previewScale));
  const virtualHeight = Math.max(380, Math.round(boxSize.height / previewScale));

  const geometry = useMemo(
    () =>
      computeEditorGeometry(
        virtualWidth,
        virtualHeight,
        settings.baseFontSize,
        settings.typography.lineHeight,
        settings.layout,
        settings.focus.activeLineScale
      ),
    [
      virtualWidth,
      virtualHeight,
      settings.baseFontSize,
      settings.typography.lineHeight,
      settings.layout,
      settings.focus.activeLineScale,
    ]
  );

  const [measurement, setMeasurement] = useState<VisualDocumentMeasurement | null>(null);

  const sampleText = useMemo(() => SAMPLE_PARAGRAPHS.join('\n'), []);
  const defaultCaretOffset = useMemo(() => {
    // Anchor on the third paragraph so lines appear both above and below the focal point
    return (
      SAMPLE_PARAGRAPHS[0].length +
      1 +
      SAMPLE_PARAGRAPHS[1].length +
      1 +
      Math.round(SAMPLE_PARAGRAPHS[2].length * 0.62)
    );
  }, []);

  useLayoutEffect(() => {
    const wrapRoot = wrapMeasureRef.current;
    const singleLineEl = singleLineMeasureRef.current;
    if (!wrapRoot || !singleLineEl) return;

    const targetOffset =
      previewLineStep !== null
        ? Math.max(0, Math.min(sampleText.length, previewLineStep))
        : defaultCaretOffset;

    const cacheKey = `${geometry.writingWidth}|${geometry.lockCursorToCenter ? '1' : '0'}|${settings.typography.fontId}|${settings.baseFontSize}|${fontWeight}|${settings.typography.letterSpacing}|${geometry.lineHeightPx}|${geometry.lineStepPx}|${geometry.paragraphGapPx}`;

    const measured = measureVisualDocument(
      wrapRoot,
      singleLineEl,
      SAMPLE_PARAGRAPHS,
      targetOffset,
      0,
      0,
      geometry,
      paragraphCacheRef.current,
      cacheKey,
      prevCacheKeyRef,
      null
    );
    setMeasurement(measured);
  }, [
    geometry,
    settings.typography.fontId,
    settings.baseFontSize,
    fontWeight,
    settings.typography.letterSpacing,
    previewLineStep,
    defaultCaretOffset,
    sampleText.length,
  ]);

  const activeIdx = measurement?.activeVisualLineIndex ?? 0;
  const activeVLine = measurement?.visualLines[activeIdx];
  const activeYOffset = activeVLine?.yOffset ?? 0;
  const activeSlotTop = geometry.anchorY - geometry.lineHeightPx / 2;

  const isScrolledAway = Math.abs(scrollDeltaPx) > 2;
  const columnLeft = Math.max(geometry.padX, geometry.anchorX - geometry.columnWidth / 2);

  const renderedLines = useMemo(() => {
    if (!measurement) return [];
    return measurement.visualLines.map((vLine, idx) => {
      const baseTop = activeSlotTop + (vLine.yOffset - activeYOffset);
      const screenTop = baseTop + scrollDeltaPx;
      const screenCenterY = screenTop + geometry.lineHeightPx / 2;
      const distance = Math.abs(screenCenterY - geometry.anchorY) / Math.max(1, geometry.lineStepPx);
      const { depthScale, depthOpacity, colorMix } = computeDepthProfile(
        distance,
        settings.focus
      );
      const isActiveMode = idx === activeIdx && !isScrolledAway;
      const x = computeVisualLineX(
        vLine,
        isActiveMode,
        depthScale,
        geometry.padX,
        geometry.viewportWidth,
        geometry.columnWidth,
        geometry.anchorX,
        geometry.lockCursorToCenter
      );
      const innerOffsetY = (geometry.lineHeightPx - geometry.lineHeightPx * depthScale) / 2;
      const edgeFade =
        screenCenterY < 56
          ? Math.max(0, Math.min(1, (screenCenterY - 8) / 48))
          : virtualHeight - screenCenterY < 56
            ? Math.max(0, Math.min(1, (virtualHeight - screenCenterY - 8) / 48))
            : 1;

      return {
        vLine,
        x,
        screenTop,
        innerOffsetY,
        depthScale,
        finalOpacity: Math.max(0, Math.min(1, depthOpacity * edgeFade)),
        color: interpolateDepthColor(colorMix, settings.theme),
      };
    });
  }, [
    measurement,
    activeSlotTop,
    activeYOffset,
    scrollDeltaPx,
    geometry,
    settings.focus,
    settings.theme,
    activeIdx,
    isScrolledAway,
    virtualHeight,
  ]);

  const caretMetrics = useMemo(() => {
    const activeRendered = renderedLines[activeIdx];
    if (!activeRendered) return null;
    const caretX =
      activeRendered.x + activeRendered.vLine.caretLocalX * activeRendered.depthScale;
    const caretScreenY = activeRendered.screenTop + geometry.lineHeightPx / 2;
    const height = Math.max(
      12,
      Math.round(settings.baseFontSize * 1.18 * activeRendered.depthScale)
    );
    return {
      left: caretX - settings.cursorWidth / 2,
      top: caretScreenY - height / 2,
      height,
      opacity: isScrolledAway ? 0.3 : 1,
    };
  }, [
    renderedLines,
    activeIdx,
    geometry.lineHeightPx,
    settings.baseFontSize,
    settings.cursorWidth,
    isScrolledAway,
  ]);

  const handlePreviewWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!measurement || measurement.visualLines.length <= 1) return;
    e.stopPropagation();
    const firstTop = activeSlotTop + (measurement.visualLines[0].yOffset - activeYOffset);
    const lastVLine = measurement.visualLines[measurement.visualLines.length - 1];
    const lastTop = activeSlotTop + (lastVLine.yOffset - activeYOffset);
    const maxUp = Math.max(0, geometry.anchorY - (firstTop + geometry.lineHeightPx / 2));
    const minDown = Math.min(0, geometry.anchorY - (lastTop + geometry.lineHeightPx / 2));

    setScrollDeltaPx((prev) => Math.max(minDown, Math.min(maxUp, prev - e.deltaY * 0.8)));
  };

  const measureStyle: React.CSSProperties = {
    position: 'fixed',
    top: '-99999px',
    left: '-99999px',
    visibility: 'hidden',
    pointerEvents: 'none',
    fontFamily: fontDef.fontFamily,
    fontSize: `${settings.baseFontSize}px`,
    fontWeight,
    lineHeight: `${geometry.lineHeightPx}px`,
    letterSpacing: `${settings.typography.letterSpacing}em`,
    boxSizing: 'border-box',
    margin: 0,
    padding: 0,
  };

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 pb-2.5">
        <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          Live preview
        </span>
        <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
          {scrollDeltaPx !== 0 && (
            <button
              type="button"
              onClick={() => setScrollDeltaPx(0)}
              className="hover:underline underline-offset-4"
              style={{ color: 'var(--text-secondary)' }}
            >
              Re-centre
            </button>
          )}
          <span className="tabular-nums">
            {fontDef.label} · {settings.baseFontSize}px
          </span>
        </div>
      </div>

      {/* Hidden exact font measurement nodes synced with preview virtual geometry */}
      <div ref={wrapMeasureRef} aria-hidden="true" style={measureStyle} />
      <div
        ref={singleLineMeasureRef}
        aria-hidden="true"
        style={{ ...measureStyle, whiteSpace: 'pre', width: 'max-content' }}
      />

      <div
        ref={hostRef}
        onWheel={handlePreviewWheel}
        className="relative flex-1 min-h-[168px] sm:min-h-[240px] lg:min-h-[380px] rounded-md overflow-hidden select-none"
        style={{
          backgroundColor: themeDef.bgCanvas,
          border: '1px solid var(--border-hairline)',
        }}
        title="Scroll or click a line to test focus and horizontal centring"
      >
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: `${virtualWidth}px`,
            height: `${virtualHeight}px`,
            transform: `scale(${previewScale})`,
            transformOrigin: '0 0',
          }}
        >
          {/* Subtle writing column boundary guides */}
          {!geometry.lockCursorToCenter && (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: '20px',
                bottom: '20px',
                left: `${columnLeft}px`,
                width: `${geometry.columnWidth}px`,
                borderLeft: `1px dashed ${themeDef.borderHairline}`,
                borderRight: `1px dashed ${themeDef.borderHairline}`,
                pointerEvents: 'none',
              }}
            />
          )}

          {/* Subtle vertical focal point guide tick on edges */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: `${geometry.anchorY}px`,
              left: 0,
              width: '12px',
              height: '1px',
              backgroundColor: settings.cursorColor,
              opacity: 0.45,
              pointerEvents: 'none',
            }}
          />

          {renderedLines.map((item) => (
            <div
              key={item.vLine.index}
              onClick={() => {
                setScrollDeltaPx(0);
                const mid =
                  item.vLine.globalStart + Math.round(item.vLine.text.length * 0.5);
                setPreviewLineStep(mid);
              }}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: `${Math.max(
                  1,
                  geometry.lockCursorToCenter
                    ? item.vLine.naturalWidth * item.depthScale
                    : Math.min(geometry.columnWidth, item.vLine.naturalWidth * item.depthScale)
                )}px`,
                height: `${geometry.lineHeightPx}px`,
                transform: `translate3d(${item.x.toFixed(2)}px, ${item.screenTop.toFixed(2)}px, 0)`,
                opacity: item.finalOpacity,
                cursor: 'pointer',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: `${Math.max(1, item.vLine.naturalWidth)}px`,
                  transform: `translate3d(0, ${item.innerOffsetY.toFixed(2)}px, 0) scale(${item.depthScale.toFixed(5)})`,
                  transformOrigin: '0 0',
                }}
              >
                <div
                  style={{
                    width: 'max-content',
                    minHeight: `${geometry.lineHeightPx}px`,
                    fontFamily: fontDef.fontFamily,
                    fontSize: `${settings.baseFontSize}px`,
                    fontWeight,
                    lineHeight: `${geometry.lineHeightPx}px`,
                    letterSpacing: `${settings.typography.letterSpacing}em`,
                    color: item.color,
                    whiteSpace: 'pre',
                  }}
                >
                  {item.vLine.text.length === 0 ? '\u200b' : item.vLine.text}
                </div>
              </div>
            </div>
          ))}

          {caretMetrics && (
            <div
              aria-hidden="true"
              className={settings.caretBlink ? 'meridian-caret-blinking' : undefined}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: `${Math.max(2, settings.cursorWidth)}px`,
                height: `${caretMetrics.height}px`,
                borderRadius: `${Math.min(2, settings.cursorWidth / 2)}px`,
                backgroundColor: cursorStyle.backgroundColor,
                boxShadow: cursorStyle.boxShadow,
                opacity: caretMetrics.opacity,
                transform: `translate3d(${caretMetrics.left.toFixed(2)}px, ${caretMetrics.top.toFixed(2)}px, 0)`,
                pointerEvents: 'none',
              }}
            />
          )}
        </div>
      </div>

      <p className="mt-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        Scroll or click any line to preview line focus and column wrapping.
      </p>
    </div>
  );
};
