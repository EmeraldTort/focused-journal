import {
  DEFAULT_BACKUP_CONFIG,
  DEFAULT_FOCUS_BEHAVIOR,
  DEFAULT_GOAL,
  DEFAULT_SETTINGS,
  DEFAULT_TYPOGRAPHY,
  DEFAULT_WRITING_LAYOUT,
  EditorFontId,
  EditorSettings,
  FocusBehaviorSettings,
  FocusPresetId,
  FontCategory,
  ThemeId,
  TypographySettings,
  WritingLayoutSettings,
} from '../types/journal';

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  note: string;
  isDark: boolean;
  bgCanvas: string;
  bgSurface: string;
  bgElevated: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderHairline: string;
  borderStrong: string;
  selectionFill: string;
  depthInkActiveRgb: [number, number, number];
  depthInkMutedRgb: [number, number, number];
  suggestedCursorColor: string;
}

export const THEME_DEFINITIONS: Record<ThemeId, ThemeDefinition> = {
  'pure-black': {
    id: 'pure-black',
    label: 'Pure Black',
    note: 'Crisp obsidian canvas',
    isDark: true,
    bgCanvas: '#090909',
    bgSurface: '#121214',
    bgElevated: '#161618',
    textPrimary: '#F5F5F4',
    textSecondary: '#A1A1AA',
    textMuted: '#686870',
    borderHairline: 'rgba(255, 255, 255, 0.08)',
    borderStrong: 'rgba(255, 255, 255, 0.16)',
    selectionFill: 'rgba(255, 255, 255, 0.16)',
    depthInkActiveRgb: [245, 245, 244],
    depthInkMutedRgb: [90, 90, 98],
    suggestedCursorColor: '#FF3939',
  },
  'warm-charcoal': {
    id: 'warm-charcoal',
    label: 'Warm Charcoal',
    note: 'Low-glare graphite',
    isDark: true,
    bgCanvas: '#181715',
    bgSurface: '#211F1C',
    bgElevated: '#262420',
    textPrimary: '#EFECE6',
    textSecondary: '#AAA49A',
    textMuted: '#757067',
    borderHairline: 'rgba(239, 236, 230, 0.09)',
    borderStrong: 'rgba(239, 236, 230, 0.18)',
    selectionFill: 'rgba(239, 236, 230, 0.16)',
    depthInkActiveRgb: [239, 236, 230],
    depthInkMutedRgb: [114, 109, 101],
    suggestedCursorColor: '#FF7A2F',
  },
  'soft-paper': {
    id: 'soft-paper',
    label: 'Soft Paper',
    note: 'Warm archival stock',
    isDark: false,
    bgCanvas: '#F6F5F1',
    bgSurface: '#EEECE6',
    bgElevated: '#FAF9F6',
    textPrimary: '#141413',
    textSecondary: '#5C5A54',
    textMuted: '#8A877F',
    borderHairline: 'rgba(20, 20, 19, 0.09)',
    borderStrong: 'rgba(20, 20, 19, 0.16)',
    selectionFill: 'rgba(20, 20, 19, 0.13)',
    depthInkActiveRgb: [20, 20, 19],
    depthInkMutedRgb: [154, 150, 142],
    suggestedCursorColor: '#FF3939',
  },
  'classic-light': {
    id: 'classic-light',
    label: 'Classic Light',
    note: 'Clean bright white',
    isDark: false,
    bgCanvas: '#FFFFFF',
    bgSurface: '#F3F4F6',
    bgElevated: '#FAFAFA',
    textPrimary: '#111113',
    textSecondary: '#52525B',
    textMuted: '#8B8B94',
    borderHairline: 'rgba(17, 17, 19, 0.09)',
    borderStrong: 'rgba(17, 17, 19, 0.16)',
    selectionFill: 'rgba(17, 17, 19, 0.12)',
    depthInkActiveRgb: [17, 17, 19],
    depthInkMutedRgb: [150, 150, 158],
    suggestedCursorColor: '#3B82F6',
  },
};

export const THEME_LIST: ThemeDefinition[] = [
  THEME_DEFINITIONS['pure-black'],
  THEME_DEFINITIONS['warm-charcoal'],
  THEME_DEFINITIONS['soft-paper'],
  THEME_DEFINITIONS['classic-light'],
];

export function normalizeThemeId(raw: unknown): ThemeId {
  if (raw === 'pure-black' || raw === 'dark') return 'pure-black';
  if (raw === 'warm-charcoal') return 'warm-charcoal';
  if (raw === 'soft-paper' || raw === 'light') return 'soft-paper';
  if (raw === 'classic-light') return 'classic-light';
  return DEFAULT_SETTINGS.theme;
}

export function getThemeDefinition(theme: ThemeId | 'dark' | 'light'): ThemeDefinition {
  return THEME_DEFINITIONS[normalizeThemeId(theme)];
}

export function isDarkTheme(theme: ThemeId | 'dark' | 'light'): boolean {
  return getThemeDefinition(theme).isDark;
}

export interface EditorFontDefinition {
  id: EditorFontId;
  label: string;
  category: FontCategory;
  note: string;
  fontFamily: string;
  supportedWeights: number[];
}

export const FONT_CATALOG: EditorFontDefinition[] = [
  {
    id: 'plus-jakarta-sans',
    label: 'Plus Jakarta Sans',
    category: 'sans',
    note: 'Balanced editorial sans',
    fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    supportedWeights: [300, 400, 500, 600],
  },
  {
    id: 'dm-sans',
    label: 'DM Sans',
    category: 'sans',
    note: 'Crisp geometric clarity',
    fontFamily: '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    supportedWeights: [300, 400, 500, 600],
  },
  {
    id: 'manrope',
    label: 'Manrope',
    category: 'sans',
    note: 'Quiet modern grotesque',
    fontFamily: '"Manrope", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    supportedWeights: [300, 400, 500, 600],
  },
  {
    id: 'lora',
    label: 'Lora',
    category: 'serif',
    note: 'Warm literary serif',
    fontFamily: '"Lora", Georgia, "Times New Roman", serif',
    supportedWeights: [400, 500, 600],
  },
  {
    id: 'source-serif-4',
    label: 'Source Serif 4',
    category: 'serif',
    note: 'Focused book typography',
    fontFamily: '"Source Serif 4", Georgia, "Times New Roman", serif',
    supportedWeights: [300, 400, 500, 600],
  },
  {
    id: 'fraunces',
    label: 'Fraunces',
    category: 'serif',
    note: 'Expressive soft serif',
    fontFamily: '"Fraunces", Georgia, serif',
    supportedWeights: [300, 400, 500, 600],
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono',
    category: 'mono',
    note: 'Open, legible monospace',
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
    supportedWeights: [300, 400, 500, 600],
  },
  {
    id: 'ibm-plex-mono',
    label: 'IBM Plex Mono',
    category: 'mono',
    note: 'Measured neutral mono',
    fontFamily: '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace',
    supportedWeights: [300, 400, 500, 600],
  },
  {
    id: 'space-mono',
    label: 'Space Mono',
    category: 'mono',
    note: 'Editorial typewriter feel',
    fontFamily: '"Space Mono", ui-monospace, SFMono-Regular, monospace',
    supportedWeights: [400, 700],
  },
];

export function getFontDefinition(fontId: EditorFontId | string | undefined): EditorFontDefinition {
  return FONT_CATALOG.find((f) => f.id === fontId) ?? FONT_CATALOG[0];
}

export function resolveSupportedFontWeight(fontId: EditorFontId, desiredWeight: number): number {
  const def = getFontDefinition(fontId);
  if (def.supportedWeights.includes(desiredWeight)) return desiredWeight;
  let closest = def.supportedWeights[0];
  let bestDiff = Math.abs(closest - desiredWeight);
  for (const w of def.supportedWeights) {
    const diff = Math.abs(w - desiredWeight);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = w;
    }
  }
  return closest;
}

export const WEIGHT_LABELS: Record<number, string> = {
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'Semibold',
  700: 'Bold',
};

export interface FocusPresetDefinition {
  id: Exclude<FocusPresetId, 'custom'>;
  label: string;
  description: string;
  values: Omit<FocusBehaviorSettings, 'preset'>;
}

export const FOCUS_PRESETS: FocusPresetDefinition[] = [
  {
    id: 'subtle',
    label: 'Subtle',
    description: 'Gentle taper with soft surrounding legibility',
    values: {
      activeLineScale: 1.03,
      sizeContrast: 0.28,
      opacityFalloff: 0.34,
      transitionSpeed: 0.85,
      fadeDistance: 9.5,
      intensity: 0.65,
    },
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Calibrated Meridian focal plane and smooth depth',
    values: {
      activeLineScale: DEFAULT_FOCUS_BEHAVIOR.activeLineScale,
      sizeContrast: DEFAULT_FOCUS_BEHAVIOR.sizeContrast,
      opacityFalloff: DEFAULT_FOCUS_BEHAVIOR.opacityFalloff,
      transitionSpeed: DEFAULT_FOCUS_BEHAVIOR.transitionSpeed,
      fadeDistance: DEFAULT_FOCUS_BEHAVIOR.fadeDistance,
      intensity: DEFAULT_FOCUS_BEHAVIOR.intensity,
    },
  },
  {
    id: 'immersive',
    label: 'Immersive',
    description: 'Pronounced focal spotlight with rapid surrounding fade',
    values: {
      activeLineScale: 1.12,
      sizeContrast: 0.68,
      opacityFalloff: 0.82,
      transitionSpeed: 1.3,
      fadeDistance: 4.5,
      intensity: 1.0,
    },
  },
];

export function matchFocusPreset(focus: Omit<FocusBehaviorSettings, 'preset'>): FocusPresetId {
  const approx = (a: number, b: number) => Math.abs(a - b) < 0.005;
  for (const p of FOCUS_PRESETS) {
    const v = p.values;
    if (
      approx(focus.activeLineScale, v.activeLineScale) &&
      approx(focus.sizeContrast, v.sizeContrast) &&
      approx(focus.opacityFalloff, v.opacityFalloff) &&
      approx(focus.transitionSpeed, v.transitionSpeed) &&
      approx(focus.fadeDistance, v.fadeDistance) &&
      approx(focus.intensity, v.intensity)
    ) {
      return p.id;
    }
  }
  return 'custom';
}

function clampNum(val: unknown, min: number, max: number, fallback: number, decimals?: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  const clamped = Math.max(min, Math.min(max, val));
  if (typeof decimals === 'number') {
    const factor = Math.pow(10, decimals);
    return Math.round(clamped * factor) / factor;
  }
  return clamped;
}

export function normalizeTypographySettings(raw: unknown): TypographySettings {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<TypographySettings>) : {};
  const fontDef = getFontDefinition(obj.fontId);
  const rawWeight =
    typeof obj.fontWeight === 'number' && Number.isFinite(obj.fontWeight)
      ? obj.fontWeight
      : DEFAULT_TYPOGRAPHY.fontWeight;

  return {
    fontId: fontDef.id,
    fontWeight: resolveSupportedFontWeight(fontDef.id, rawWeight),
    letterSpacing: clampNum(obj.letterSpacing, -0.04, 0.08, DEFAULT_TYPOGRAPHY.letterSpacing, 3),
    lineHeight: clampNum(obj.lineHeight, 1.25, 2.1, DEFAULT_TYPOGRAPHY.lineHeight, 2),
  };
}

export function normalizeWritingLayoutSettings(raw: unknown): WritingLayoutSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<WritingLayoutSettings>) : {};
  return {
    writingWidthPct: Math.round(
      clampNum(obj.writingWidthPct, 45, 100, DEFAULT_WRITING_LAYOUT.writingWidthPct)
    ),
    horizontalPaddingPct: Math.round(
      clampNum(obj.horizontalPaddingPct, 2, 18, DEFAULT_WRITING_LAYOUT.horizontalPaddingPct)
    ),
    lineSpacingPx: Math.round(
      clampNum(obj.lineSpacingPx, 0, 20, DEFAULT_WRITING_LAYOUT.lineSpacingPx)
    ),
    paragraphSpacingPx: Math.round(
      clampNum(obj.paragraphSpacingPx, 0, 40, DEFAULT_WRITING_LAYOUT.paragraphSpacingPx)
    ),
    verticalFocalPct: Math.round(
      clampNum(obj.verticalFocalPct, 35, 65, DEFAULT_WRITING_LAYOUT.verticalFocalPct)
    ),
    lockCursorToCenter:
      typeof obj.lockCursorToCenter === 'boolean'
        ? obj.lockCursorToCenter
        : DEFAULT_WRITING_LAYOUT.lockCursorToCenter,
  };
}

export function normalizeFocusBehaviorSettings(raw: unknown): FocusBehaviorSettings {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<FocusBehaviorSettings>) : {};
  const core = {
    activeLineScale: clampNum(obj.activeLineScale, 0.95, 1.3, DEFAULT_FOCUS_BEHAVIOR.activeLineScale, 2),
    sizeContrast: clampNum(obj.sizeContrast, 0, 0.75, DEFAULT_FOCUS_BEHAVIOR.sizeContrast, 2),
    opacityFalloff: clampNum(obj.opacityFalloff, 0, 1, DEFAULT_FOCUS_BEHAVIOR.opacityFalloff, 2),
    transitionSpeed: clampNum(
      obj.transitionSpeed,
      0.35,
      2,
      DEFAULT_FOCUS_BEHAVIOR.transitionSpeed,
      2
    ),
    fadeDistance: clampNum(obj.fadeDistance, 2.5, 14, DEFAULT_FOCUS_BEHAVIOR.fadeDistance, 1),
    intensity: clampNum(obj.intensity, 0, 1, DEFAULT_FOCUS_BEHAVIOR.intensity, 2),
  };
  return {
    preset: matchFocusPreset(core),
    ...core,
  };
}

export function normalizeEditorSettings(raw: unknown): EditorSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      typography: { ...DEFAULT_TYPOGRAPHY },
      layout: { ...DEFAULT_WRITING_LAYOUT },
      focus: { ...DEFAULT_FOCUS_BEHAVIOR },
      goal: { ...DEFAULT_GOAL },
      backupConfig: { ...DEFAULT_BACKUP_CONFIG },
    };
  }

  const obj = raw as Partial<EditorSettings>;
  const theme = normalizeThemeId(obj.theme);
  const cursorColor =
    typeof obj.cursorColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(obj.cursorColor)
      ? obj.cursorColor
      : DEFAULT_SETTINGS.cursorColor;
  const cursorWidth = clampNum(obj.cursorWidth, 1, 4, DEFAULT_SETTINGS.cursorWidth, 1);
  const baseFontSize = Math.round(clampNum(obj.baseFontSize, 18, 36, DEFAULT_SETTINGS.baseFontSize));

  const rawGoal = obj.goal;
  const goal = {
    ...DEFAULT_GOAL,
    ...(rawGoal && typeof rawGoal === 'object' ? rawGoal : {}),
    enabled: Boolean(rawGoal && typeof rawGoal === 'object' ? rawGoal.enabled : DEFAULT_GOAL.enabled),
    type:
      rawGoal &&
      (rawGoal.type === 'days_per_week' ||
        rawGoal.type === 'words_per_entry' ||
        rawGoal.type === 'entries_per_week')
        ? rawGoal.type
        : DEFAULT_GOAL.type,
    target:
      rawGoal && typeof rawGoal.target === 'number' && Number.isFinite(rawGoal.target)
        ? Math.max(1, Math.round(rawGoal.target))
        : DEFAULT_GOAL.target,
  };

  const rawBackup = obj.backupConfig;
  const backupConfig = {
    autoBackupEnabled:
      rawBackup && typeof rawBackup.autoBackupEnabled === 'boolean'
        ? rawBackup.autoBackupEnabled
        : DEFAULT_BACKUP_CONFIG.autoBackupEnabled,
    intervalMinutes: Math.round(
      clampNum(rawBackup?.intervalMinutes, 5, 1440, DEFAULT_BACKUP_CONFIG.intervalMinutes)
    ),
    maxSnapshots: Math.round(
      clampNum(rawBackup?.maxSnapshots, 2, 50, DEFAULT_BACKUP_CONFIG.maxSnapshots)
    ),
  };

  return {
    theme,
    cursorColor,
    cursorWidth,
    baseFontSize,
    caretBlink:
      typeof obj.caretBlink === 'boolean' ? obj.caretBlink : DEFAULT_SETTINGS.caretBlink,
    dimChromeWhileTyping:
      typeof obj.dimChromeWhileTyping === 'boolean'
        ? obj.dimChromeWhileTyping
        : DEFAULT_SETTINGS.dimChromeWhileTyping,
    smoothMotion:
      typeof obj.smoothMotion === 'boolean' ? obj.smoothMotion : DEFAULT_SETTINGS.smoothMotion,
    typography: normalizeTypographySettings(obj.typography),
    layout: normalizeWritingLayoutSettings(obj.layout),
    focus: normalizeFocusBehaviorSettings(obj.focus),
    goal,
    backupConfig,
  };
}

export function applyAppearanceToDocument(settings: EditorSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const themeDef = getThemeDefinition(settings.theme);
  const fontDef = getFontDefinition(settings.typography.fontId);

  root.classList.toggle('dark', themeDef.isDark);
  root.setAttribute('data-theme', themeDef.id);

  root.style.setProperty('--bg-canvas', themeDef.bgCanvas);
  root.style.setProperty('--bg-surface', themeDef.bgSurface);
  root.style.setProperty('--bg-elevated', themeDef.bgElevated);
  root.style.setProperty('--text-primary', themeDef.textPrimary);
  root.style.setProperty('--text-secondary', themeDef.textSecondary);
  root.style.setProperty('--text-muted', themeDef.textMuted);
  root.style.setProperty('--border-hairline', themeDef.borderHairline);
  root.style.setProperty('--border-strong', themeDef.borderStrong);
  root.style.setProperty('--selection-fill', themeDef.selectionFill);
  root.style.setProperty('--cursor-color', settings.cursorColor);
  root.style.setProperty('--editor-font-family', fontDef.fontFamily);

  const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.content = themeDef.bgCanvas;
  }
}

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return null;
}

function channelLuminance(c255: number): number {
  const srgb = c255 / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function getRelativeLuminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0.5;
  return (
    0.2126 * channelLuminance(rgb[0]) +
    0.7152 * channelLuminance(rgb[1]) +
    0.0722 * channelLuminance(rgb[2])
  );
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Ensures custom cursor colours remain unmistakably visible against both dark
 * and light theme backgrounds and text by applying a subtle outline when contrast
 * against the canvas would otherwise be low.
 */
export function resolveVisibleCursorStyle(
  cursorColor: string,
  theme: ThemeId | 'dark' | 'light'
): {
  backgroundColor: string;
  boxShadow?: string;
  lowContrast: boolean;
  contrastRatio: number;
} {
  const themeDef = getThemeDefinition(theme);
  const contrast = getContrastRatio(cursorColor, themeDef.bgCanvas);
  const lowContrast = contrast < 2.6;

  if (!lowContrast) {
    return {
      backgroundColor: cursorColor,
      lowContrast: false,
      contrastRatio: contrast,
    };
  }

  const haloColor = themeDef.isDark
    ? 'rgba(245, 245, 244, 0.72)'
    : 'rgba(20, 20, 19, 0.65)';
  return {
    backgroundColor: cursorColor,
    boxShadow: `0 0 0 1px ${haloColor}`,
    lowContrast: true,
    contrastRatio: contrast,
  };
}
