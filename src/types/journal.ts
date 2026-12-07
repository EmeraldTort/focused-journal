export type EntryKind = 'daily' | 'independent';

export interface JournalEntry {
  id: string;
  kind: EntryKind;
  title?: string;
  dateKey: string | null; // Local YYYY-MM-DD for daily entries; null for independent entries
  content: string;
  wordCount: number;
  characterCount: number;
  createdAt: number;
  updatedAt: number;
  tags?: string[];
  syncVersion: number;
}

export type ThemeId = 'pure-black' | 'warm-charcoal' | 'soft-paper' | 'classic-light';
export type LegacyThemeMode = 'dark' | 'light';
export type ThemeMode = ThemeId;

export type FontCategory = 'sans' | 'serif' | 'mono';

export type EditorFontId =
  | 'plus-jakarta-sans'
  | 'dm-sans'
  | 'manrope'
  | 'lora'
  | 'source-serif-4'
  | 'fraunces'
  | 'jetbrains-mono'
  | 'ibm-plex-mono'
  | 'space-mono';

export interface TypographySettings {
  fontId: EditorFontId;
  fontWeight: number;
  letterSpacing: number; // in em (-0.04 to 0.08)
  lineHeight: number; // multiplier (1.25 to 2.1)
}

export interface WritingLayoutSettings {
  writingWidthPct: number; // 45 to 100 (% of available padded width)
  horizontalPaddingPct: number; // 2 to 18 (% of viewport width)
  lineSpacingPx: number; // 0 to 20 extra px between lines
  paragraphSpacingPx: number; // 0 to 40 extra px between paragraphs
  verticalFocalPct: number; // 35 to 65 (% of viewport height)
  lockCursorToCenter: boolean; // Keep cursor locked at horizontal centre while still wrapping lines to fit the page width
}

export type FocusPresetId = 'subtle' | 'balanced' | 'immersive' | 'custom';

export interface FocusBehaviorSettings {
  preset: FocusPresetId;
  activeLineScale: number; // 0.95 to 1.30
  sizeContrast: number; // 0.00 to 0.75 (reduction from active to distant lines)
  opacityFalloff: number; // 0.00 to 1.00 (opacity reduction of surrounding lines)
  transitionSpeed: number; // 0.35 to 2.00 (focus transition steepness & responsiveness)
  fadeDistance: number; // 2.5 to 14.0 (line distance at which distant lines fade out)
  intensity: number; // 0.00 to 1.00 (overall focus strength)
}

export interface CursorPreset {
  id: string;
  label: string;
  color: string;
}

export const CURSOR_PRESETS: CursorPreset[] = [
  { id: 'red', label: 'Red', color: '#FF3939' },
  { id: 'orange', label: 'Orange', color: '#FF7A2F' },
  { id: 'yellow', label: 'Yellow', color: '#EAB308' },
  { id: 'green', label: 'Green', color: '#22C55E' },
  { id: 'blue', label: 'Blue', color: '#3B82F6' },
  { id: 'purple', label: 'Purple', color: '#A855F7' },
];

export type JournallingGoalType = 'days_per_week' | 'words_per_entry' | 'entries_per_week';

export interface JournallingGoal {
  enabled: boolean;
  type: JournallingGoalType;
  target: number;
}

export const DEFAULT_GOAL: JournallingGoal = {
  enabled: false,
  type: 'days_per_week',
  target: 3,
};

export interface BackupConfig {
  autoBackupEnabled: boolean;
  intervalMinutes: number;
  maxSnapshots: number;
}

export const DEFAULT_BACKUP_CONFIG: BackupConfig = {
  autoBackupEnabled: true,
  intervalMinutes: 30,
  maxSnapshots: 10,
};

export type BackupReason = 'auto' | 'manual' | 'pre-restore' | 'pre-import';

export interface LocalBackupSnapshot {
  id: string;
  createdAt: number;
  reason: BackupReason;
  entryCount: number;
  totalWords: number;
  checksum: string;
  payloadVersion: number;
  entries: JournalEntry[];
  settings: EditorSettings;
}

export const DEFAULT_TYPOGRAPHY: TypographySettings = {
  fontId: 'plus-jakarta-sans',
  fontWeight: 400,
  letterSpacing: -0.01,
  lineHeight: 1.55,
};

export const DEFAULT_WRITING_LAYOUT: WritingLayoutSettings = {
  writingWidthPct: 100,
  horizontalPaddingPct: 6,
  lineSpacingPx: 0,
  paragraphSpacingPx: 0,
  verticalFocalPct: 50,
  lockCursorToCenter: false,
};

export const DEFAULT_FOCUS_BEHAVIOR: FocusBehaviorSettings = {
  preset: 'balanced',
  activeLineScale: 1.0,
  sizeContrast: 0.58,
  opacityFalloff: 0.55,
  transitionSpeed: 1.0,
  fadeDistance: 6.5,
  intensity: 1.0,
};

export interface EditorSettings {
  theme: ThemeMode;
  cursorColor: string;
  cursorWidth: number;
  baseFontSize: number;
  caretBlink: boolean;
  dimChromeWhileTyping: boolean;
  smoothMotion: boolean;
  typography: TypographySettings;
  layout: WritingLayoutSettings;
  focus: FocusBehaviorSettings;
  goal: JournallingGoal;
  backupConfig: BackupConfig;
}

export const DEFAULT_SETTINGS: EditorSettings = {
  theme: 'pure-black',
  cursorColor: '#FF3939',
  cursorWidth: 2,
  baseFontSize: 26,
  caretBlink: true,
  dimChromeWhileTyping: true,
  smoothMotion: true,
  typography: { ...DEFAULT_TYPOGRAPHY },
  layout: { ...DEFAULT_WRITING_LAYOUT },
  focus: { ...DEFAULT_FOCUS_BEHAVIOR },
  goal: { ...DEFAULT_GOAL },
  backupConfig: { ...DEFAULT_BACKUP_CONFIG },
};

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';
