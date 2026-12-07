import React, { useState } from 'react';
import {
  CURSOR_PRESETS,
  DEFAULT_FOCUS_BEHAVIOR,
  DEFAULT_SETTINGS,
  DEFAULT_TYPOGRAPHY,
  DEFAULT_WRITING_LAYOUT,
  EditorFontId,
  EditorSettings,
  FocusBehaviorSettings,
  FontCategory,
  ThemeMode,
  TypographySettings,
  WritingLayoutSettings,
} from '../../types/journal';
import {
  FOCUS_PRESETS,
  FONT_CATALOG,
  getFontDefinition,
  getThemeDefinition,
  matchFocusPreset,
  resolveSupportedFontWeight,
  resolveVisibleCursorStyle,
  THEME_LIST,
  WEIGHT_LABELS,
} from '../../utils/editorAppearance';
import { LiveEditorPreview } from './LiveEditorPreview';

export type AppearanceSection = 'appearance' | 'typography' | 'layout' | 'focus' | 'cursor';

interface AppearanceSettingsPanelProps {
  settings: EditorSettings;
  hasSessionChanges: boolean;
  onUpdateSettings: (patch: Partial<EditorSettings>) => void;
  onRevertSession: () => void;
  onResetAll: () => void;
}

const SECTION_ITEMS: Array<{ id: AppearanceSection; label: string }> = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'typography', label: 'Typography' },
  { id: 'layout', label: 'Layout' },
  { id: 'focus', label: 'Focus' },
  { id: 'cursor', label: 'Cursor' },
];

function SettingRowHeader({
  label,
  hint,
  valueText,
  isModified,
  onReset,
}: {
  label: string;
  hint?: string;
  valueText?: string;
  isModified: boolean;
  onReset: () => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        {hint && (
          <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {hint}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2.5 shrink-0">
        {valueText && (
          <span
            className="text-xs tabular-nums"
            style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)' }}
          >
            {valueText}
          </span>
        )}
        {isModified && (
          <button
            type="button"
            onClick={onReset}
            className="text-[11px] hover:underline underline-offset-4"
            style={{ color: 'var(--text-muted)' }}
          >
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

export const AppearanceSettingsPanel: React.FC<AppearanceSettingsPanelProps> = ({
  settings,
  hasSessionChanges,
  onUpdateSettings,
  onRevertSession,
  onResetAll,
}) => {
  const [section, setSection] = useState<AppearanceSection>('appearance');
  const [fontCategoryFilter, setFontCategoryFilter] = useState<FontCategory | 'all'>('all');
  const [confirmResetAll, setConfirmResetAll] = useState<boolean>(false);

  const currentFont = getFontDefinition(settings.typography.fontId);
  const currentTheme = getThemeDefinition(settings.theme);
  const cursorCheck = resolveVisibleCursorStyle(settings.cursorColor, settings.theme);

  const updateTypography = (patch: Partial<TypographySettings>) => {
    const nextFontId = patch.fontId ?? settings.typography.fontId;
    const rawWeight = patch.fontWeight ?? settings.typography.fontWeight;
    const resolvedWeight = resolveSupportedFontWeight(nextFontId, rawWeight);
    onUpdateSettings({
      typography: {
        ...settings.typography,
        ...patch,
        fontWeight: resolvedWeight,
      },
    });
  };

  const updateLayout = (patch: Partial<WritingLayoutSettings>) => {
    onUpdateSettings({
      layout: {
        ...settings.layout,
        ...patch,
      },
    });
  };

  const updateFocus = (patch: Partial<Omit<FocusBehaviorSettings, 'preset'>>) => {
    const core = {
      activeLineScale: patch.activeLineScale ?? settings.focus.activeLineScale,
      sizeContrast: patch.sizeContrast ?? settings.focus.sizeContrast,
      opacityFalloff: patch.opacityFalloff ?? settings.focus.opacityFalloff,
      transitionSpeed: patch.transitionSpeed ?? settings.focus.transitionSpeed,
      fadeDistance: patch.fadeDistance ?? settings.focus.fadeDistance,
      intensity: patch.intensity ?? settings.focus.intensity,
    };
    onUpdateSettings({
      focus: {
        preset: matchFocusPreset(core),
        ...core,
      },
    });
  };

  const isPresetColor = CURSOR_PRESETS.some(
    (p) => p.color.toLowerCase() === settings.cursorColor.toLowerCase()
  );

  const isUsingAllDefaults =
    settings.theme === DEFAULT_SETTINGS.theme &&
    settings.cursorColor.toLowerCase() === DEFAULT_SETTINGS.cursorColor.toLowerCase() &&
    Math.abs(settings.cursorWidth - DEFAULT_SETTINGS.cursorWidth) < 0.05 &&
    settings.baseFontSize === DEFAULT_SETTINGS.baseFontSize &&
    settings.caretBlink === DEFAULT_SETTINGS.caretBlink &&
    settings.dimChromeWhileTyping === DEFAULT_SETTINGS.dimChromeWhileTyping &&
    settings.smoothMotion === DEFAULT_SETTINGS.smoothMotion &&
    settings.typography.fontId === DEFAULT_TYPOGRAPHY.fontId &&
    settings.typography.fontWeight === DEFAULT_TYPOGRAPHY.fontWeight &&
    Math.abs(settings.typography.letterSpacing - DEFAULT_TYPOGRAPHY.letterSpacing) < 0.001 &&
    Math.abs(settings.typography.lineHeight - DEFAULT_TYPOGRAPHY.lineHeight) < 0.005 &&
    settings.layout.writingWidthPct === DEFAULT_WRITING_LAYOUT.writingWidthPct &&
    settings.layout.horizontalPaddingPct === DEFAULT_WRITING_LAYOUT.horizontalPaddingPct &&
    settings.layout.lineSpacingPx === DEFAULT_WRITING_LAYOUT.lineSpacingPx &&
    settings.layout.paragraphSpacingPx === DEFAULT_WRITING_LAYOUT.paragraphSpacingPx &&
    settings.layout.verticalFocalPct === DEFAULT_WRITING_LAYOUT.verticalFocalPct &&
    settings.layout.lockCursorToCenter === DEFAULT_WRITING_LAYOUT.lockCursorToCenter &&
    settings.focus.preset === DEFAULT_FOCUS_BEHAVIOR.preset;

  const filteredFonts =
    fontCategoryFilter === 'all'
      ? FONT_CATALOG
      : FONT_CATALOG.filter((f) => f.category === fontCategoryFilter);

  const handleSelectFont = (fontId: EditorFontId) => {
    updateTypography({ fontId });
  };

  return (
    <div className="py-5 space-y-5">
      {/* Compact section navigation */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div
          className="inline-flex p-0.5 rounded-md overflow-x-auto max-w-full"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          {SECTION_ITEMS.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className="px-3 py-1.5 text-xs font-medium rounded-sm whitespace-nowrap shrink-0 transition-colors"
                style={{
                  backgroundColor: active ? 'var(--bg-elevated)' : 'transparent',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-3 text-xs shrink-0">
          {hasSessionChanges && (
            <button
              type="button"
              onClick={onRevertSession}
              className="hover:underline underline-offset-4 whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              Revert changes
            </button>
          )}
          {isUsingAllDefaults ? (
            <span className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>
              Default profile
            </span>
          ) : confirmResetAll ? (
            <span className="inline-flex items-center gap-2 whitespace-nowrap">
              <button
                type="button"
                onClick={() => {
                  onResetAll();
                  setConfirmResetAll(false);
                }}
                className="text-red-500 hover:underline underline-offset-4 font-medium"
              >
                Confirm reset all
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetAll(false)}
                className="hover:underline"
                style={{ color: 'var(--text-muted)' }}
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmResetAll(true)}
              className="hover:underline underline-offset-4 whitespace-nowrap"
              style={{ color: 'var(--text-muted)' }}
            >
              Reset all
            </button>
          )}
        </div>
      </div>

      {/* Main split: curated controls + live interactive editor preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-stretch">
        {/* Controls column */}
        <div className="order-last lg:order-first lg:col-span-6 space-y-0 divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
          {section === 'appearance' && (
            <>
              {/* Themes */}
              <div className="pb-5 space-y-3" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Theme"
                  hint="Surface tone and ink contrast — preserves font and layout choices"
                  valueText={currentTheme.label}
                  isModified={settings.theme !== DEFAULT_SETTINGS.theme}
                  onReset={() => onUpdateSettings({ theme: DEFAULT_SETTINGS.theme })}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {THEME_LIST.map((t) => {
                    const selected = settings.theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onUpdateSettings({ theme: t.id as ThemeMode })}
                        aria-pressed={selected}
                        className="p-3 rounded-md text-left transition-colors"
                        style={{
                          backgroundColor: t.bgCanvas,
                          color: t.textPrimary,
                          border: selected
                            ? `1.5px solid ${settings.cursorColor}`
                            : `1px solid ${t.borderStrong}`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium">{t.label}</span>
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: t.suggestedCursorColor }}
                            aria-hidden="true"
                          />
                        </div>
                        <div className="text-[11px] mt-1" style={{ color: t.textSecondary }}>
                          {t.note}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quiet editor atmosphere toggles */}
              <div className="py-5 space-y-3.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  Interface & motion
                </div>

                <label className="flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="text-sm">Fade interface while typing</div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Dims top bar and word count during active flow
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.dimChromeWhileTyping}
                    onChange={(e) =>
                      onUpdateSettings({ dimChromeWhileTyping: e.target.checked })
                    }
                    className="w-4 h-4 cursor-pointer shrink-0"
                    style={{ accentColor: settings.cursorColor }}
                  />
                </label>

                <label className="flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="text-sm">Smooth document motion</div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Fluid easing for line transitions and scrolling
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.smoothMotion}
                    onChange={(e) => onUpdateSettings({ smoothMotion: e.target.checked })}
                    className="w-4 h-4 cursor-pointer shrink-0"
                    style={{ accentColor: settings.cursorColor }}
                  />
                </label>
              </div>
            </>
          )}

          {section === 'typography' && (
            <>
              {/* Font family selection */}
              <div className="pb-5 space-y-3" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Typeface"
                  hint="Curated sans, serif, and monospace faces"
                  valueText={currentFont.label}
                  isModified={settings.typography.fontId !== DEFAULT_TYPOGRAPHY.fontId}
                  onReset={() => updateTypography({ fontId: DEFAULT_TYPOGRAPHY.fontId })}
                />

                <div className="flex items-center gap-2 text-xs pt-0.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'sans', label: 'Sans' },
                      { id: 'serif', label: 'Serif' },
                      { id: 'mono', label: 'Mono' },
                    ] as const
                  ).map((cat) => {
                    const active = fontCategoryFilter === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFontCategoryFilter(cat.id)}
                        className="px-2.5 py-1 rounded-sm transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                        }}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-1.5 max-h-48 overflow-y-auto meridian-scroll pr-1">
                  {filteredFonts.map((f) => {
                    const selected = settings.typography.fontId === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => handleSelectFont(f.id)}
                        aria-pressed={selected}
                        className="px-3 py-2 rounded-md text-left flex items-center justify-between gap-3 transition-colors"
                        style={{
                          backgroundColor: selected ? 'var(--bg-surface)' : 'transparent',
                          border: selected
                            ? `1px solid ${settings.cursorColor}`
                            : '1px solid var(--border-hairline)',
                        }}
                      >
                        <div className="min-w-0">
                          <div
                            className="text-sm truncate"
                            style={{ fontFamily: f.fontFamily }}
                          >
                            {f.label}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {f.note}
                          </div>
                        </div>
                        <span
                          className="text-[11px] capitalize shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {f.category}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Base font size */}
              <div className="py-4 space-y-2" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Base font size"
                  hint="Size of the focused line before depth scaling"
                  valueText={`${settings.baseFontSize}px`}
                  isModified={settings.baseFontSize !== DEFAULT_SETTINGS.baseFontSize}
                  onReset={() =>
                    onUpdateSettings({ baseFontSize: DEFAULT_SETTINGS.baseFontSize })
                  }
                />
                <input
                  type="range"
                  min={18}
                  max={36}
                  step={1}
                  aria-label="Base font size"
                  value={settings.baseFontSize}
                  onChange={(e) => onUpdateSettings({ baseFontSize: Number(e.target.value) })}
                  className="w-full accent-current cursor-pointer"
                  style={{ color: settings.cursorColor }}
                />
              </div>

              {/* Font weight */}
              <div className="py-4 space-y-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Font weight"
                  hint="Available weights for the active typeface"
                  valueText={`${WEIGHT_LABELS[settings.typography.fontWeight] ?? settings.typography.fontWeight} (${settings.typography.fontWeight})`}
                  isModified={settings.typography.fontWeight !== DEFAULT_TYPOGRAPHY.fontWeight}
                  onReset={() => updateTypography({ fontWeight: DEFAULT_TYPOGRAPHY.fontWeight })}
                />
                <div className="flex items-center gap-1.5 flex-wrap">
                  {currentFont.supportedWeights.map((w) => {
                    const active = settings.typography.fontWeight === w;
                    return (
                      <button
                        key={w}
                        type="button"
                        aria-pressed={active}
                        onClick={() => updateTypography({ fontWeight: w })}
                        className="px-3 py-1.5 text-xs rounded-sm transition-colors whitespace-nowrap"
                        style={{
                          backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                          border: active
                            ? `1px solid ${settings.cursorColor}`
                            : '1px solid var(--border-hairline)',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {WEIGHT_LABELS[w] ?? w}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Line height & letter spacing */}
              <div className="py-4 space-y-4" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="space-y-1.5">
                  <SettingRowHeader
                    label="Line height"
                    valueText={settings.typography.lineHeight.toFixed(2)}
                    isModified={
                      Math.abs(settings.typography.lineHeight - DEFAULT_TYPOGRAPHY.lineHeight) >
                      0.005
                    }
                    onReset={() => updateTypography({ lineHeight: DEFAULT_TYPOGRAPHY.lineHeight })}
                  />
                  <input
                    type="range"
                    min={1.25}
                    max={2.1}
                    step={0.05}
                    aria-label="Line height"
                    value={settings.typography.lineHeight}
                    onChange={(e) =>
                      updateTypography({ lineHeight: Number(e.target.value) })
                    }
                    className="w-full accent-current cursor-pointer"
                    style={{ color: settings.cursorColor }}
                  />
                </div>

                <div className="space-y-1.5">
                  <SettingRowHeader
                    label="Letter spacing"
                    valueText={`${settings.typography.letterSpacing >= 0 ? '+' : ''}${settings.typography.letterSpacing.toFixed(3)}em`}
                    isModified={
                      Math.abs(
                        settings.typography.letterSpacing - DEFAULT_TYPOGRAPHY.letterSpacing
                      ) > 0.001
                    }
                    onReset={() =>
                      updateTypography({ letterSpacing: DEFAULT_TYPOGRAPHY.letterSpacing })
                    }
                  />
                  <input
                    type="range"
                    min={-0.04}
                    max={0.08}
                    step={0.005}
                    aria-label="Letter spacing"
                    value={settings.typography.letterSpacing}
                    onChange={(e) =>
                      updateTypography({ letterSpacing: Number(e.target.value) })
                    }
                    className="w-full accent-current cursor-pointer"
                    style={{ color: settings.cursorColor }}
                  />
                </div>
              </div>
            </>
          )}

          {section === 'layout' && (
            <>
              <div className="pb-4 space-y-2" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Writing area width"
                  hint={
                    settings.layout.lockCursorToCenter
                      ? 'Inactive while centre-locked unwrapped lines are enabled'
                      : 'Controls where lines wrap while keeping every line centred'
                  }
                  valueText={`${settings.layout.writingWidthPct}%`}
                  isModified={
                    settings.layout.writingWidthPct !== DEFAULT_WRITING_LAYOUT.writingWidthPct
                  }
                  onReset={() =>
                    updateLayout({ writingWidthPct: DEFAULT_WRITING_LAYOUT.writingWidthPct })
                  }
                />
                <input
                  type="range"
                  min={45}
                  max={100}
                  step={1}
                  disabled={settings.layout.lockCursorToCenter}
                  aria-label="Writing area width"
                  value={settings.layout.writingWidthPct}
                  onChange={(e) =>
                    updateLayout({ writingWidthPct: Number(e.target.value) })
                  }
                  className="w-full accent-current cursor-pointer disabled:opacity-40"
                  style={{ color: settings.cursorColor }}
                />
              </div>

              <div className="py-4 space-y-2" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Horizontal padding"
                  hint="Minimum breathing margin along viewport edges"
                  valueText={`${settings.layout.horizontalPaddingPct}%`}
                  isModified={
                    settings.layout.horizontalPaddingPct !==
                    DEFAULT_WRITING_LAYOUT.horizontalPaddingPct
                  }
                  onReset={() =>
                    updateLayout({
                      horizontalPaddingPct: DEFAULT_WRITING_LAYOUT.horizontalPaddingPct,
                    })
                  }
                />
                <input
                  type="range"
                  min={2}
                  max={18}
                  step={1}
                  aria-label="Horizontal padding"
                  value={settings.layout.horizontalPaddingPct}
                  onChange={(e) =>
                    updateLayout({ horizontalPaddingPct: Number(e.target.value) })
                  }
                  className="w-full accent-current cursor-pointer"
                  style={{ color: settings.cursorColor }}
                />
              </div>

              <div className="py-4 space-y-2" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Vertical line spacing"
                  hint="Extra vertical air between visual lines"
                  valueText={`${settings.layout.lineSpacingPx}px`}
                  isModified={
                    settings.layout.lineSpacingPx !== DEFAULT_WRITING_LAYOUT.lineSpacingPx
                  }
                  onReset={() =>
                    updateLayout({ lineSpacingPx: DEFAULT_WRITING_LAYOUT.lineSpacingPx })
                  }
                />
                <input
                  type="range"
                  min={0}
                  max={20}
                  step={1}
                  aria-label="Vertical line spacing"
                  value={settings.layout.lineSpacingPx}
                  onChange={(e) =>
                    updateLayout({ lineSpacingPx: Number(e.target.value) })
                  }
                  className="w-full accent-current cursor-pointer"
                  style={{ color: settings.cursorColor }}
                />
              </div>

              <div className="py-4 space-y-2" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Paragraph spacing"
                  hint="Additional separation whenever you press Enter"
                  valueText={`${settings.layout.paragraphSpacingPx}px`}
                  isModified={
                    settings.layout.paragraphSpacingPx !==
                    DEFAULT_WRITING_LAYOUT.paragraphSpacingPx
                  }
                  onReset={() =>
                    updateLayout({
                      paragraphSpacingPx: DEFAULT_WRITING_LAYOUT.paragraphSpacingPx,
                    })
                  }
                />
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={2}
                  aria-label="Paragraph spacing"
                  value={settings.layout.paragraphSpacingPx}
                  onChange={(e) =>
                    updateLayout({ paragraphSpacingPx: Number(e.target.value) })
                  }
                  className="w-full accent-current cursor-pointer"
                  style={{ color: settings.cursorColor }}
                />
              </div>

              <div className="pt-4 space-y-2" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Vertical focal position"
                  hint="Where the active writing line sits from top to bottom"
                  valueText={`${settings.layout.verticalFocalPct}%`}
                  isModified={
                    settings.layout.verticalFocalPct !== DEFAULT_WRITING_LAYOUT.verticalFocalPct
                  }
                  onReset={() =>
                    updateLayout({ verticalFocalPct: DEFAULT_WRITING_LAYOUT.verticalFocalPct })
                  }
                />
                <input
                  type="range"
                  min={35}
                  max={65}
                  step={1}
                  aria-label="Vertical focal position"
                  value={settings.layout.verticalFocalPct}
                  onChange={(e) =>
                    updateLayout({ verticalFocalPct: Number(e.target.value) })
                  }
                  className="w-full accent-current cursor-pointer"
                  style={{ color: settings.cursorColor }}
                />
              </div>
            </>
          )}

          {section === 'focus' && (
            <>
              <div className="pb-4 space-y-2.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Focus presets"
                  hint="Starting profiles — adjust any slider below freely"
                  valueText={
                    settings.focus.preset === 'custom'
                      ? 'Custom'
                      : FOCUS_PRESETS.find((p) => p.id === settings.focus.preset)?.label
                  }
                  isModified={settings.focus.preset !== DEFAULT_FOCUS_BEHAVIOR.preset}
                  onReset={() =>
                    onUpdateSettings({ focus: { ...DEFAULT_FOCUS_BEHAVIOR } })
                  }
                />

                <div className="grid grid-cols-3 gap-2 pt-1">
                  {FOCUS_PRESETS.map((p) => {
                    const active = settings.focus.preset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          onUpdateSettings({
                            focus: { preset: p.id, ...p.values },
                          })
                        }
                        title={p.description}
                        className="px-3 py-2 text-xs font-medium rounded-md transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--bg-surface)' : 'transparent',
                          border: active
                            ? `1px solid ${settings.cursorColor}`
                            : '1px solid var(--border-hairline)',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="py-3.5 space-y-1.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Overall focus intensity"
                  hint="Blends between uniform text and the full depth curve"
                  valueText={`${Math.round(settings.focus.intensity * 100)}%`}
                  isModified={
                    Math.abs(settings.focus.intensity - DEFAULT_FOCUS_BEHAVIOR.intensity) > 0.01
                  }
                  onReset={() => updateFocus({ intensity: DEFAULT_FOCUS_BEHAVIOR.intensity })}
                />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  aria-label="Overall focus intensity"
                  value={settings.focus.intensity}
                  onChange={(e) => updateFocus({ intensity: Number(e.target.value) })}
                  className="w-full accent-current cursor-pointer"
                  style={{ color: settings.cursorColor }}
                />
              </div>

              <div className="py-3.5 space-y-1.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Active line boost"
                  hint="Maximum scale on the centred focal line"
                  valueText={`${settings.focus.activeLineScale.toFixed(2)}×`}
                  isModified={
                    Math.abs(
                      settings.focus.activeLineScale - DEFAULT_FOCUS_BEHAVIOR.activeLineScale
                    ) > 0.005
                  }
                  onReset={() =>
                    updateFocus({ activeLineScale: DEFAULT_FOCUS_BEHAVIOR.activeLineScale })
                  }
                />
                <input
                  type="range"
                  min={0.95}
                  max={1.3}
                  step={0.01}
                  aria-label="Active line font scaling"
                  value={settings.focus.activeLineScale}
                  onChange={(e) => updateFocus({ activeLineScale: Number(e.target.value) })}
                  className="w-full accent-current cursor-pointer"
                  style={{ color: settings.cursorColor }}
                />
              </div>

              <div className="py-3.5 space-y-1.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Inactive size drop"
                  hint="Scale difference between focal and distant lines"
                  valueText={`${Math.round(settings.focus.sizeContrast * 100)}%`}
                  isModified={
                    Math.abs(settings.focus.sizeContrast - DEFAULT_FOCUS_BEHAVIOR.sizeContrast) >
                    0.01
                  }
                  onReset={() =>
                    updateFocus({ sizeContrast: DEFAULT_FOCUS_BEHAVIOR.sizeContrast })
                  }
                />
                <input
                  type="range"
                  min={0}
                  max={0.75}
                  step={0.01}
                  aria-label="Inactive line size difference"
                  value={settings.focus.sizeContrast}
                  onChange={(e) => updateFocus({ sizeContrast: Number(e.target.value) })}
                  className="w-full accent-current cursor-pointer"
                  style={{ color: settings.cursorColor }}
                />
              </div>

              <div className="py-3.5 space-y-1.5" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Surrounding opacity falloff"
                  valueText={`${Math.round(settings.focus.opacityFalloff * 100)}%`}
                  isModified={
                    Math.abs(
                      settings.focus.opacityFalloff - DEFAULT_FOCUS_BEHAVIOR.opacityFalloff
                    ) > 0.01
                  }
                  onReset={() =>
                    updateFocus({ opacityFalloff: DEFAULT_FOCUS_BEHAVIOR.opacityFalloff })
                  }
                />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  aria-label="Surrounding opacity reduction"
                  value={settings.focus.opacityFalloff}
                  onChange={(e) => updateFocus({ opacityFalloff: Number(e.target.value) })}
                  className="w-full accent-current cursor-pointer"
                  style={{ color: settings.cursorColor }}
                />
              </div>

              <div className="py-3.5 space-y-3" style={{ borderColor: 'var(--border-hairline)' }}>
                <div className="space-y-1.5">
                  <SettingRowHeader
                    label="Transition steepness"
                    hint="How rapidly lines step down when leaving the centre"
                    valueText={`${settings.focus.transitionSpeed.toFixed(2)}×`}
                    isModified={
                      Math.abs(
                        settings.focus.transitionSpeed - DEFAULT_FOCUS_BEHAVIOR.transitionSpeed
                      ) > 0.01
                    }
                    onReset={() =>
                      updateFocus({ transitionSpeed: DEFAULT_FOCUS_BEHAVIOR.transitionSpeed })
                    }
                  />
                  <input
                    type="range"
                    min={0.35}
                    max={2.0}
                    step={0.05}
                    aria-label="Focus transition speed"
                    value={settings.focus.transitionSpeed}
                    onChange={(e) => updateFocus({ transitionSpeed: Number(e.target.value) })}
                    className="w-full accent-current cursor-pointer"
                    style={{ color: settings.cursorColor }}
                  />
                </div>

                <div className="space-y-1.5">
                  <SettingRowHeader
                    label="Horizon fade distance"
                    hint="Line distance from centre where outer lines dissolve"
                    valueText={`${settings.focus.fadeDistance.toFixed(1)} lines`}
                    isModified={
                      Math.abs(
                        settings.focus.fadeDistance - DEFAULT_FOCUS_BEHAVIOR.fadeDistance
                      ) > 0.1
                    }
                    onReset={() =>
                      updateFocus({ fadeDistance: DEFAULT_FOCUS_BEHAVIOR.fadeDistance })
                    }
                  />
                  <input
                    type="range"
                    min={2.5}
                    max={14}
                    step={0.5}
                    aria-label="Horizon fade distance"
                    value={settings.focus.fadeDistance}
                    onChange={(e) => updateFocus({ fadeDistance: Number(e.target.value) })}
                    className="w-full accent-current cursor-pointer"
                    style={{ color: settings.cursorColor }}
                  />
                </div>
              </div>
            </>
          )}

          {section === 'cursor' && (
            <>
              <div className="pb-5 space-y-3" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Cursor colour"
                  hint="Anchored focal indicator across dark and light surfaces"
                  valueText={settings.cursorColor.toUpperCase()}
                  isModified={
                    settings.cursorColor.toLowerCase() !==
                    DEFAULT_SETTINGS.cursorColor.toLowerCase()
                  }
                  onReset={() =>
                    onUpdateSettings({ cursorColor: DEFAULT_SETTINGS.cursorColor })
                  }
                />

                <div className="flex items-center gap-2.5 pt-1 flex-wrap">
                  {CURSOR_PRESETS.map((preset) => {
                    const selected =
                      settings.cursorColor.toLowerCase() === preset.color.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onUpdateSettings({ cursorColor: preset.color })}
                        title={preset.label}
                        aria-label={`Set cursor colour to ${preset.label}`}
                        aria-pressed={selected}
                        className="relative flex items-center justify-center w-8 h-8 rounded-full transition-transform hover:scale-105"
                        style={{
                          border: selected
                            ? '1.5px solid var(--text-primary)'
                            : '1px solid var(--border-hairline)',
                        }}
                      >
                        <span
                          className="w-4 h-4 rounded-full"
                          style={{ backgroundColor: preset.color }}
                        />
                      </button>
                    );
                  })}

                  <label
                    className="relative flex items-center justify-center h-8 px-2.5 rounded-full cursor-pointer text-xs whitespace-nowrap transition-colors"
                    style={{
                      border: !isPresetColor
                        ? '1.5px solid var(--text-primary)'
                        : '1px solid var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                    title="Choose custom cursor colour"
                  >
                    <span
                      className="w-3 h-3 rounded-full mr-1.5 shrink-0"
                      style={{
                        backgroundColor: settings.cursorColor,
                        border: '1px solid var(--border-hairline)',
                      }}
                    />
                    Custom
                    <input
                      type="color"
                      aria-label="Custom cursor colour"
                      value={settings.cursorColor}
                      onChange={(e) => onUpdateSettings({ cursorColor: e.target.value })}
                      className="sr-only"
                    />
                  </label>
                </div>

                {cursorCheck.lowContrast && (
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Contrast guard active — an edge outline keeps this colour visible on{' '}
                    {currentTheme.label}.
                  </p>
                )}
              </div>

              <div className="py-5 space-y-2" style={{ borderColor: 'var(--border-hairline)' }}>
                <SettingRowHeader
                  label="Cursor thickness"
                  hint="Visual prominence of the centred text caret"
                  valueText={`${settings.cursorWidth.toFixed(1)}px`}
                  isModified={Math.abs(settings.cursorWidth - DEFAULT_SETTINGS.cursorWidth) > 0.1}
                  onReset={() =>
                    onUpdateSettings({ cursorWidth: DEFAULT_SETTINGS.cursorWidth })
                  }
                />
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={0.5}
                  aria-label="Cursor thickness"
                  value={settings.cursorWidth}
                  onChange={(e) => onUpdateSettings({ cursorWidth: Number(e.target.value) })}
                  className="w-full accent-current cursor-pointer"
                  style={{ color: settings.cursorColor }}
                />
              </div>

              <div className="pt-5 space-y-4" style={{ borderColor: 'var(--border-hairline)' }}>
                <label className="flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="text-sm">Blinking cursor</div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Steady while typing, gentle pulse when resting
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.caretBlink}
                    onChange={(e) => onUpdateSettings({ caretBlink: e.target.checked })}
                    className="w-4 h-4 cursor-pointer shrink-0"
                    style={{ accentColor: settings.cursorColor }}
                  />
                </label>

                <label className="flex items-center justify-between gap-4 cursor-pointer">
                  <div>
                    <div className="text-sm">Keep cursor locked at centre</div>
                    <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Hold the cursor in the middle of the screen as text extends off the edge until you press Enter
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.layout.lockCursorToCenter}
                    onChange={(e) =>
                      updateLayout({ lockCursorToCenter: e.target.checked })
                    }
                    className="w-4 h-4 cursor-pointer shrink-0"
                    style={{ accentColor: settings.cursorColor }}
                  />
                </label>
              </div>
            </>
          )}
        </div>

        {/* Live Interactive Editor Preview column */}
        <div className="order-first lg:order-last lg:col-span-6 flex flex-col">
          <LiveEditorPreview settings={settings} />
        </div>
      </div>
    </div>
  );
};
