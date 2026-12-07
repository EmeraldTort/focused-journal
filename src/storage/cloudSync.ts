import { EditorSettings, JournalEntry } from '../types/journal';
import { normalizeEditorSettings } from '../utils/editorAppearance';
import { normalizeJournalEntry } from '../utils/entryDisplay';
import {
  EncryptedVaultRecord,
  decryptSyncRecord,
  deriveVaultCredentials,
  encryptSyncRecord,
} from './vaultCrypto';

const TOMBSTONES_STORAGE_KEY = 'meridian_deleted_tombstones_v1';
const SETTINGS_UPDATED_AT_KEY = 'meridian_settings_updated_at_v1';
const LAST_CLOUD_SYNC_AT_KEY = 'meridian_last_cloud_sync_at_v1';
const LAST_SYNC_HANDLE_KEY = 'meridian_last_sync_handle_v1';
const CUSTOM_ENDPOINT_KEY = 'meridian_sync_endpoint_v1';

const SESSION_DB_NAME = 'meridian_vault_session_db';
const SESSION_DB_VERSION = 1;
const SESSION_STORE_NAME = 'session';
const SESSION_RECORD_KEY = 'active';
const HEX_64_RE = /^[a-f0-9]{64}$/;

export type CloudSyncStatus =
  | 'signed-out'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error';

export type SyncBackendKind =
  | 'checking'
  | 'local-server'
  | 'cloudflare-kv'
  | 'kv-not-bound'
  | 'unavailable';

export interface CloudSyncUser {
  uid: string;
  email: string;
  displayName: string;
}

export interface RemoteJournalDoc {
  id: string;
  kind: 'daily' | 'independent';
  title: string;
  dateKey: string | null;
  content: string;
  wordCount: number;
  characterCount: number;
  tags: string[];
  syncVersion: number;
  deleted: boolean;
  clientCreatedAt: number;
  clientUpdatedAt: number;
}

export interface RemotePreferencesDoc {
  clientUpdatedAt: number;
  settings: EditorSettings;
}

export interface ActiveVaultSession {
  user: CloudSyncUser;
  authVerifier: string;
  aesKey: CryptoKey;
}

interface StoredVaultSessionRecord {
  key: string;
  user: CloudSyncUser;
  authVerifier: string;
  aesKey: CryptoKey;
  rememberedAt: number;
}

class SyncHttpError extends Error {
  status: number;
  reason?: string;

  constructor(message: string, status: number, reason?: string) {
    super(message);
    this.name = 'SyncHttpError';
    this.status = status;
    this.reason = reason;
  }
}

let activeSession: ActiveVaultSession | null = null;
let sessionEpoch = 0;
let restorePromise: Promise<CloudSyncUser | null> | null = null;
const authListeners = new Set<(user: CloudSyncUser | null) => void>();

function notifyAuthListeners(): void {
  const current = activeSession?.user ?? null;
  for (const listener of authListeners) {
    listener(current);
  }
}

function isValidAesCryptoKey(value: unknown): value is CryptoKey {
  if (!value || typeof value !== 'object') return false;
  if (typeof CryptoKey !== 'undefined' && !(value instanceof CryptoKey)) {
    return false;
  }
  const key = value as CryptoKey;
  return (
    key.type === 'secret' &&
    key.algorithm?.name === 'AES-GCM' &&
    Array.isArray(key.usages) &&
    key.usages.includes('encrypt') &&
    key.usages.includes('decrypt')
  );
}

function isValidStoredSessionRecord(raw: unknown): raw is StoredVaultSessionRecord {
  if (!raw || typeof raw !== 'object') return false;
  const rec = raw as Record<string, unknown>;
  const user = rec.user as Record<string, unknown> | undefined;
  if (
    !user ||
    typeof user !== 'object' ||
    typeof user.uid !== 'string' ||
    !HEX_64_RE.test(user.uid) ||
    typeof user.email !== 'string' ||
    user.email.length < 2 ||
    typeof user.displayName !== 'string'
  ) {
    return false;
  }
  if (typeof rec.authVerifier !== 'string' || !HEX_64_RE.test(rec.authVerifier)) {
    return false;
  }
  return isValidAesCryptoKey(rec.aesKey);
}

function openSessionDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(SESSION_DB_NAME, SESSION_DB_VERSION);
    } catch {
      resolve(null);
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SESSION_STORE_NAME)) {
        db.createObjectStore(SESSION_STORE_NAME, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
      };
      resolve(db);
    };

    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

async function persistVaultSession(session: ActiveVaultSession): Promise<void> {
  const db = await openSessionDatabase();
  if (!db) return;

  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SESSION_STORE_NAME, 'readwrite');
      const store = tx.objectStore(SESSION_STORE_NAME);
      const record: StoredVaultSessionRecord = {
        key: SESSION_RECORD_KEY,
        user: {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
        },
        authVerifier: session.authVerifier,
        aesKey: session.aesKey,
        rememberedAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    // Ignore storage restriction errors (e.g. private browsing); active memory session still works
  } finally {
    db.close();
  }
}

async function loadPersistedVaultSession(): Promise<ActiveVaultSession | null> {
  const db = await openSessionDatabase();
  if (!db) return null;

  try {
    const raw = await new Promise<unknown>((resolve) => {
      const tx = db.transaction(SESSION_STORE_NAME, 'readonly');
      const store = tx.objectStore(SESSION_STORE_NAME);
      const req = store.get(SESSION_RECORD_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      tx.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    });

    if (!raw) return null;
    if (!isValidStoredSessionRecord(raw)) {
      await clearPersistedVaultSession();
      return null;
    }

    return {
      user: {
        uid: raw.user.uid,
        email: raw.user.email,
        displayName: raw.user.displayName,
      },
      authVerifier: raw.authVerifier,
      aesKey: raw.aesKey,
    };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

async function clearPersistedVaultSession(): Promise<void> {
  const db = await openSessionDatabase();
  if (!db) return;

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(SESSION_STORE_NAME, 'readwrite');
      const store = tx.objectStore(SESSION_STORE_NAME);
      store.delete(SESSION_RECORD_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Ignore storage cleanup errors
  } finally {
    db.close();
  }
}

export async function restoreEncryptedSyncSession(): Promise<CloudSyncUser | null> {
  if (activeSession) {
    return activeSession.user;
  }
  if (restorePromise) {
    return restorePromise;
  }

  const startEpoch = sessionEpoch;
  restorePromise = (async () => {
    try {
      const restored = await loadPersistedVaultSession();
      const current = getActiveSyncSession();
      if (sessionEpoch !== startEpoch || current) {
        return current?.user ?? null;
      }
      if (!restored) {
        return null;
      }
      activeSession = restored;
      notifyAuthListeners();
      return restored.user;
    } finally {
      restorePromise = null;
    }
  })();

  return restorePromise;
}

export function getActiveSyncSession(): ActiveVaultSession | null {
  return activeSession;
}

export function subscribeAuthChanges(
  callback: (user: CloudSyncUser | null) => void
): () => void {
  authListeners.add(callback);
  callback(activeSession?.user ?? null);
  return () => {
    authListeners.delete(callback);
  };
}

export function getSavedSyncHandleHint(): string {
  try {
    return window.localStorage.getItem(LAST_SYNC_HANDLE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveSyncHandleHint(handle: string): void {
  try {
    const trimmed = handle.trim();
    if (!trimmed) {
      window.localStorage.removeItem(LAST_SYNC_HANDLE_KEY);
    } else {
      window.localStorage.setItem(LAST_SYNC_HANDLE_KEY, trimmed);
    }
  } catch {
    // Ignore storage errors
  }
}

export function validateCustomSyncEndpoint(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid Worker URL starting with https://');
  }
  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('Custom sync URL must use https:// (or http://localhost for local testing).');
  }
  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '').replace(/\/api\/sync$/, '');
}

export function getCustomSyncEndpoint(): string {
  try {
    const raw = window.localStorage.getItem(CUSTOM_ENDPOINT_KEY) ?? '';
    return raw ? validateCustomSyncEndpoint(raw) : '';
  } catch {
    return '';
  }
}

export function saveCustomSyncEndpoint(rawUrl: string): string {
  const normalized = validateCustomSyncEndpoint(rawUrl);
  try {
    if (!normalized) {
      window.localStorage.removeItem(CUSTOM_ENDPOINT_KEY);
    } else {
      window.localStorage.setItem(CUSTOM_ENDPOINT_KEY, normalized);
    }
  } catch {
    // Ignore storage errors
  }
  return normalized;
}

function getSyncApiBaseUrl(): string {
  const custom = getCustomSyncEndpoint();
  return custom || '/api/sync';
}

export function readLocalTombstones(): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(TOMBSTONES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const clean: Record<string, number> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [id, ts] of Object.entries(parsed)) {
        if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
          clean[id] = ts;
        }
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeLocalTombstones(map: Record<string, number>): void {
  try {
    if (Object.keys(map).length === 0) {
      window.localStorage.removeItem(TOMBSTONES_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(TOMBSTONES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function recordLocalEntryDeletion(id: string, deletedAt: number = Date.now()): void {
  const map = readLocalTombstones();
  map[id] = Math.max(map[id] ?? 0, deletedAt);
  writeLocalTombstones(map);
}

export function clearLocalEntryDeletion(id: string): void {
  const map = readLocalTombstones();
  if (map[id]) {
    delete map[id];
    writeLocalTombstones(map);
  }
}

export function getLocalSettingsUpdatedAt(): number {
  try {
    const raw = window.localStorage.getItem(SETTINGS_UPDATED_AT_KEY);
    if (!raw) return 0;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function recordLocalSettingsUpdatedAt(timestamp: number = Date.now()): void {
  try {
    window.localStorage.setItem(SETTINGS_UPDATED_AT_KEY, String(Math.max(0, Math.floor(timestamp))));
  } catch {
    // Ignore storage errors
  }
}

export function getLastCloudSyncAt(): number | null {
  try {
    const raw = window.localStorage.getItem(LAST_CLOUD_SYNC_AT_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function recordLastCloudSyncAt(timestamp: number = Date.now()): void {
  try {
    window.localStorage.setItem(LAST_CLOUD_SYNC_AT_KEY, String(Math.floor(timestamp)));
  } catch {
    // Ignore
  }
}

export function toExactSettingsPayload(settings: EditorSettings): EditorSettings {
  const s = normalizeEditorSettings(settings);
  return {
    theme: s.theme,
    cursorColor: s.cursorColor,
    cursorWidth: s.cursorWidth,
    baseFontSize: s.baseFontSize,
    caretBlink: s.caretBlink,
    dimChromeWhileTyping: s.dimChromeWhileTyping,
    smoothMotion: s.smoothMotion,
    typography: {
      fontId: s.typography.fontId,
      fontWeight: s.typography.fontWeight,
      letterSpacing: s.typography.letterSpacing,
      lineHeight: s.typography.lineHeight,
    },
    layout: {
      writingWidthPct: s.layout.writingWidthPct,
      horizontalPaddingPct: s.layout.horizontalPaddingPct,
      lineSpacingPx: s.layout.lineSpacingPx,
      paragraphSpacingPx: s.layout.paragraphSpacingPx,
      verticalFocalPct: s.layout.verticalFocalPct,
      lockCursorToCenter: s.layout.lockCursorToCenter,
    },
    focus: {
      preset: s.focus.preset,
      activeLineScale: s.focus.activeLineScale,
      sizeContrast: s.focus.sizeContrast,
      opacityFalloff: s.focus.opacityFalloff,
      transitionSpeed: s.focus.transitionSpeed,
      fadeDistance: s.focus.fadeDistance,
      intensity: s.focus.intensity,
    },
    goal: {
      enabled: s.goal.enabled,
      type: s.goal.type,
      target: s.goal.target,
    },
    backupConfig: {
      autoBackupEnabled: s.backupConfig.autoBackupEnabled,
      intervalMinutes: s.backupConfig.intervalMinutes,
      maxSnapshots: s.backupConfig.maxSnapshots,
    },
  };
}

export function entryToRemoteFields(
  entry: JournalEntry,
  deleted: boolean = false
): RemoteJournalDoc {
  const norm = normalizeJournalEntry(entry);
  const content = deleted ? '' : norm.content.slice(0, 400000);
  const title = deleted ? '' : (norm.title ?? '').slice(0, 300);
  const wordCount = deleted ? 0 : Math.min(200000, Math.max(0, norm.wordCount));
  const characterCount = deleted ? 0 : Math.min(400000, Math.max(0, norm.characterCount));
  const tags = deleted
    ? []
    : (norm.tags ?? [])
        .filter((t) => typeof t === 'string')
        .slice(0, 20)
        .map((t) => t.slice(0, 64));

  return {
    id: norm.id,
    kind: norm.kind,
    title,
    dateKey: norm.kind === 'daily' ? norm.dateKey : null,
    content,
    wordCount,
    characterCount,
    tags,
    syncVersion: Math.max(1, Math.min(10000000, Math.floor(norm.syncVersion || 1))),
    deleted,
    clientCreatedAt: Math.max(0, Math.floor(norm.createdAt)),
    clientUpdatedAt: Math.max(0, Math.floor(norm.updatedAt)),
  };
}

export function remoteDocToJournalEntry(remote: RemoteJournalDoc): JournalEntry {
  return normalizeJournalEntry({
    id: remote.id,
    kind: remote.kind,
    title: remote.title || undefined,
    dateKey: remote.dateKey,
    content: remote.content,
    wordCount: remote.wordCount,
    characterCount: remote.characterCount,
    tags: Array.isArray(remote.tags) && remote.tags.length > 0 ? remote.tags : undefined,
    syncVersion: remote.syncVersion,
    createdAt: remote.clientCreatedAt,
    updatedAt: remote.clientUpdatedAt,
  });
}

export function getEntrySignature(entry: JournalEntry, deleted: boolean = false): string {
  return `${deleted ? 'D' : 'A'}:${entry.kind}:${entry.dateKey ?? ''}:${entry.title ?? ''}:${entry.updatedAt}:${entry.syncVersion}:${entry.content.length}`;
}

export function getSettingsSignature(settings: EditorSettings): string {
  return JSON.stringify(toExactSettingsPayload(settings));
}

export function isOfflineSyncError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!err || typeof err !== 'object') return false;
  if (err instanceof TypeError) return true;
  const msg =
    'message' in err && typeof (err as { message?: unknown }).message === 'string'
      ? (err as { message: string }).message.toLowerCase()
      : '';
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('offline')
  );
}

export function formatCloudSyncError(err: unknown): string {
  if (isOfflineSyncError(err)) {
    return 'Offline — changes remain safely saved on this device and will sync when back online.';
  }
  if (err instanceof SyncHttpError) {
    if (err.reason === 'kv-not-bound') {
      return 'Cloudflare KV (JOURNAL_SYNC_KV) is not connected yet. Bind JOURNAL_SYNC_KV in Cloudflare Pages or enter a custom Worker URL below.';
    }
    return err.message;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return 'Unable to reach encrypted cloud sync right now.';
}

async function syncApiFetch<T>(
  path: string,
  options: {
    method: 'GET' | 'POST';
    authVerifier?: string;
    body?: unknown;
  }
): Promise<T> {
  const baseUrl = getSyncApiBaseUrl();
  const headers: Record<string, string> = {};
  if (options.method === 'POST') {
    headers['Content-Type'] = 'application/json';
  }
  if (options.authVerifier) {
    headers['Authorization'] = `Bearer ${options.authVerifier}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json().catch(() => null)) as
    | ({ ok?: boolean; error?: string; reason?: string } & T)
    | null;

  if (!res.ok || !data || data.ok === false) {
    throw new SyncHttpError(
      data?.error ?? `Sync request failed (${res.status}).`,
      res.status,
      data?.reason
    );
  }

  return data;
}

export async function checkSyncEndpointStatus(): Promise<{
  backend: SyncBackendKind;
  error?: string;
}> {
  try {
    const res = await syncApiFetch<{ backend?: string }>('/status', { method: 'GET' });
    if (res.backend === 'cloudflare-kv') {
      return { backend: 'cloudflare-kv' };
    }
    return { backend: 'local-server' };
  } catch (err) {
    if (err instanceof SyncHttpError && err.reason === 'kv-not-bound') {
      return { backend: 'kv-not-bound', error: err.message };
    }
    return {
      backend: 'unavailable',
      error: formatCloudSyncError(err),
    };
  }
}

export async function createEncryptedSyncAccount(
  handle: string,
  passphrase: string,
  options: { rememberOnDevice?: boolean } = {}
): Promise<CloudSyncUser> {
  const rememberOnDevice = options.rememberOnDevice ?? true;
  const creds = await deriveVaultCredentials(handle, passphrase);
  await syncApiFetch<{ serverUpdatedAt: number }>('/register', {
    method: 'POST',
    body: {
      vaultId: creds.vaultId,
      authVerifier: creds.authVerifier,
    },
  });

  const user: CloudSyncUser = {
    uid: creds.vaultId,
    email: creds.normalizedHandle,
    displayName: handle.trim() || creds.normalizedHandle,
  };

  sessionEpoch += 1;
  activeSession = {
    user,
    authVerifier: creds.authVerifier,
    aesKey: creds.aesKey,
  };
  saveSyncHandleHint(handle.trim());
  if (rememberOnDevice) {
    await persistVaultSession(activeSession);
  } else {
    await clearPersistedVaultSession();
  }
  notifyAuthListeners();
  return user;
}

export async function signInEncryptedSyncAccount(
  handle: string,
  passphrase: string,
  options: { rememberOnDevice?: boolean } = {}
): Promise<CloudSyncUser> {
  const rememberOnDevice = options.rememberOnDevice ?? true;
  const creds = await deriveVaultCredentials(handle, passphrase);

  await syncApiFetch<{
    entries: EncryptedVaultRecord[];
    preferences: EncryptedVaultRecord | null;
    serverUpdatedAt: number;
  }>('/pull', {
    method: 'POST',
    authVerifier: creds.authVerifier,
    body: { vaultId: creds.vaultId },
  });

  const user: CloudSyncUser = {
    uid: creds.vaultId,
    email: creds.normalizedHandle,
    displayName: handle.trim() || creds.normalizedHandle,
  };

  sessionEpoch += 1;
  activeSession = {
    user,
    authVerifier: creds.authVerifier,
    aesKey: creds.aesKey,
  };
  saveSyncHandleHint(handle.trim());
  if (rememberOnDevice) {
    await persistVaultSession(activeSession);
  } else {
    await clearPersistedVaultSession();
  }
  notifyAuthListeners();
  return user;
}

export async function signOutEncryptedSyncAccount(): Promise<void> {
  sessionEpoch += 1;
  activeSession = null;
  notifyAuthListeners();
  await clearPersistedVaultSession();
}

export async function pullAndDecryptVault(session: ActiveVaultSession): Promise<{
  entries: RemoteJournalDoc[];
  preferences: RemotePreferencesDoc | null;
  serverUpdatedAt: number;
}> {
  const raw = await syncApiFetch<{
    entries: EncryptedVaultRecord[];
    preferences: EncryptedVaultRecord | null;
    serverUpdatedAt: number;
  }>('/pull', {
    method: 'POST',
    authVerifier: session.authVerifier,
    body: { vaultId: session.user.uid },
  });

  const decryptedEntries: RemoteJournalDoc[] = [];
  for (const record of raw.entries ?? []) {
    const doc = await decryptSyncRecord<RemoteJournalDoc>(session.aesKey, record);
    decryptedEntries.push({
      ...doc,
      id: record.id,
      deleted: record.deleted,
      clientUpdatedAt: record.clientUpdatedAt,
    });
  }

  let decryptedPreferences: RemotePreferencesDoc | null = null;
  if (raw.preferences) {
    const prefs = await decryptSyncRecord<RemotePreferencesDoc>(session.aesKey, raw.preferences);
    decryptedPreferences = {
      clientUpdatedAt: raw.preferences.clientUpdatedAt,
      settings: normalizeEditorSettings(prefs.settings),
    };
  }

  return {
    entries: decryptedEntries,
    preferences: decryptedPreferences,
    serverUpdatedAt: raw.serverUpdatedAt,
  };
}

export async function encryptAndPushVault(
  session: ActiveVaultSession,
  options: {
    entries?: Array<{ entry: JournalEntry; deleted: boolean }>;
    settingsUpdate?: { settings: EditorSettings; clientUpdatedAt: number };
  }
): Promise<{
  entries: RemoteJournalDoc[];
  preferences: RemotePreferencesDoc | null;
  serverUpdatedAt: number;
}> {
  const encryptedEntries: Array<Omit<EncryptedVaultRecord, 'serverUpdatedAt'>> = [];

  for (const item of options.entries ?? []) {
    const fields = entryToRemoteFields(item.entry, item.deleted);
    const enc = await encryptSyncRecord(
      session.aesKey,
      fields.id,
      fields.clientUpdatedAt,
      fields.deleted,
      fields
    );
    encryptedEntries.push(enc);
  }

  let encryptedPreferences: Omit<EncryptedVaultRecord, 'serverUpdatedAt'> | undefined;
  if (options.settingsUpdate) {
    const exactSettings = toExactSettingsPayload(options.settingsUpdate.settings);
    const updatedAt = Math.max(0, Math.floor(options.settingsUpdate.clientUpdatedAt));
    encryptedPreferences = await encryptSyncRecord(
      session.aesKey,
      'preferences',
      updatedAt,
      false,
      {
        clientUpdatedAt: updatedAt,
        settings: exactSettings,
      }
    );
  }

  const raw = await syncApiFetch<{
    entries: EncryptedVaultRecord[];
    preferences: EncryptedVaultRecord | null;
    serverUpdatedAt: number;
  }>('/push', {
    method: 'POST',
    authVerifier: session.authVerifier,
    body: {
      vaultId: session.user.uid,
      entries: encryptedEntries,
      ...(encryptedPreferences ? { preferences: encryptedPreferences } : {}),
    },
  });

  const decryptedEntries: RemoteJournalDoc[] = [];
  for (const record of raw.entries ?? []) {
    const doc = await decryptSyncRecord<RemoteJournalDoc>(session.aesKey, record);
    decryptedEntries.push({
      ...doc,
      id: record.id,
      deleted: record.deleted,
      clientUpdatedAt: record.clientUpdatedAt,
    });
  }

  let decryptedPreferences: RemotePreferencesDoc | null = null;
  if (raw.preferences) {
    const prefs = await decryptSyncRecord<RemotePreferencesDoc>(session.aesKey, raw.preferences);
    decryptedPreferences = {
      clientUpdatedAt: raw.preferences.clientUpdatedAt,
      settings: normalizeEditorSettings(prefs.settings),
    };
  }

  return {
    entries: decryptedEntries,
    preferences: decryptedPreferences,
    serverUpdatedAt: raw.serverUpdatedAt,
  };
}
