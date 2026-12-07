import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  DocumentReference,
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from '../firebase';
import { EditorSettings, JournalEntry } from '../types/journal';
import { normalizeEditorSettings } from '../utils/editorAppearance';
import { normalizeJournalEntry } from '../utils/entryDisplay';

const TOMBSTONES_STORAGE_KEY = 'meridian_deleted_tombstones_v1';
const SETTINGS_UPDATED_AT_KEY = 'meridian_settings_updated_at_v1';
const LAST_CLOUD_SYNC_AT_KEY = 'meridian_last_cloud_sync_at_v1';
const QUERY_PAGE_SIZE = 500;

export type CloudSyncStatus =
  | 'signed-out'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error';

export interface CloudSyncUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
}

export interface RemoteJournalDoc {
  id: string;
  ownerId: string;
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
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface RemotePreferencesDoc {
  ownerId: string;
  clientUpdatedAt: number;
  settings: EditorSettings;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export function mapFirebaseUser(user: User | null): CloudSyncUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? user.email ?? 'Google Account',
    photoURL: user.photoURL ?? null,
  };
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
    // Ignore storage quota errors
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
  uid: string,
  deleted: boolean = false
): Omit<RemoteJournalDoc, 'createdAt' | 'updatedAt'> {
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
    ownerId: uid,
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
    tags: remote.tags.length > 0 ? remote.tags : undefined,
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

export function isOfflineFirebaseError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg =
    'message' in err && typeof (err as { message?: unknown }).message === 'string'
      ? (err as { message: string }).message.toLowerCase()
      : '';
  const code =
    'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code.toLowerCase()
      : '';
  return (
    code === 'unavailable' ||
    code === 'network-request-failed' ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch')
  );
}

export function formatCloudSyncError(err: unknown): string {
  if (isOfflineFirebaseError(err)) {
    return 'Offline — changes remain safely saved on this device and will sync when back online.';
  }
  if (err && typeof err === 'object') {
    const code =
      'code' in err && typeof (err as { code?: unknown }).code === 'string'
        ? (err as { code: string }).code
        : '';
    if (code === 'auth/popup-closed-by-user') {
      return 'Google sign-in was cancelled.';
    }
    if (code === 'auth/popup-blocked') {
      return 'Sign-in popup was blocked by the browser. Allow popups for this site and try again.';
    }
    if (code === 'auth/network-request-failed') {
      return 'Network error while connecting to Google. Please check your connection.';
    }
    if (err instanceof Error) {
      if (err.message.startsWith('{')) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          if (parsed.error?.toLowerCase().includes('permission')) {
            return 'Cloud sync access was denied. Try signing out and back in with Google.';
          }
          return parsed.error ?? 'Cloud sync failed.';
        } catch {
          return 'Cloud sync failed.';
        }
      }
      return err.message;
    }
  }
  return 'Unable to reach cloud sync right now.';
}

async function writePreservingCreatedAt(
  docRef: DocumentReference,
  path: string,
  payloadBuilder: (existingCreatedAt: Timestamp | null) => Record<string, unknown>,
  knownCreatedAt?: Timestamp | null
): Promise<Timestamp | null> {
  let createdAtToUse: Timestamp | null = knownCreatedAt ?? null;
  let isCreate = knownCreatedAt === undefined;

  if (knownCreatedAt === undefined) {
    try {
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = snap.data() as { createdAt?: Timestamp };
        createdAtToUse = data?.createdAt ?? null;
        isCreate = false;
      } else {
        createdAtToUse = null;
        isCreate = true;
      }
    } catch (error) {
      if (isOfflineFirebaseError(error)) throw error;
      handleFirestoreError(error, OperationType.GET, path);
    }
  }

  try {
    const payload = payloadBuilder(isCreate ? null : createdAtToUse);
    await setDoc(docRef, payload);
    if (createdAtToUse) return createdAtToUse;
    const afterSnap = await getDoc(docRef);
    const afterData = afterSnap.data() as { createdAt?: Timestamp } | undefined;
    return afterData?.createdAt ?? null;
  } catch (error) {
    if (isOfflineFirebaseError(error)) throw error;
    handleFirestoreError(
      error,
      isCreate ? OperationType.CREATE : OperationType.UPDATE,
      path
    );
  }
}

export async function signInWithGoogleAccount(): Promise<CloudSyncUser> {
  const credential = await signInWithPopup(auth, googleProvider);
  const mapped = mapFirebaseUser(credential.user);
  if (!mapped) {
    throw new Error('Google sign-in did not return an account.');
  }
  return mapped;
}

export async function signOutFromGoogleAccount(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuthChanges(
  callback: (user: CloudSyncUser | null) => void
): () => void {
  return onAuthStateChanged(auth, (fbUser) => {
    callback(mapFirebaseUser(fbUser));
  });
}

export async function ensureCloudUserProfile(user: CloudSyncUser): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    if (isOfflineFirebaseError(error)) throw error;
    handleFirestoreError(error, OperationType.GET, path);
  }

  const email = user.email.slice(0, 320);
  const displayName = (user.displayName || user.email || 'Meridian Writer').slice(0, 200);

  if (!snap.exists()) {
    try {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      if (isOfflineFirebaseError(error)) throw error;
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    return;
  }

  const existing = snap.data() as {
    email?: string;
    displayName?: string;
    createdAt?: Timestamp;
  };
  if (existing.email === email && existing.displayName === displayName) {
    return;
  }

  try {
    await setDoc(ref, {
      uid: user.uid,
      email,
      displayName,
      createdAt: existing.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isOfflineFirebaseError(error)) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchAllCloudEntries(uid: string): Promise<{
  entries: RemoteJournalDoc[];
  createdAtMap: Map<string, Timestamp>;
}> {
  const path = `users/${uid}/entries`;
  const colRef = collection(db, 'users', uid, 'entries');
  const results: RemoteJournalDoc[] = [];
  const createdAtMap = new Map<string, Timestamp>();

  let lastDoc: unknown = null;
  let hasMore = true;

  while (hasMore) {
    const q = lastDoc
      ? query(
          colRef,
          orderBy('clientUpdatedAt', 'desc'),
          startAfter(lastDoc),
          limit(QUERY_PAGE_SIZE)
        )
      : query(colRef, orderBy('clientUpdatedAt', 'desc'), limit(QUERY_PAGE_SIZE));

    let snap;
    try {
      snap = await getDocs(q);
    } catch (error) {
      if (isOfflineFirebaseError(error)) throw error;
      handleFirestoreError(error, OperationType.LIST, path);
    }

    for (const d of snap.docs) {
      const data = d.data() as RemoteJournalDoc;
      if (data && typeof data.id === 'string') {
        results.push(data);
        if (data.createdAt instanceof Timestamp) {
          createdAtMap.set(data.id, data.createdAt);
        }
      }
    }

    if (snap.docs.length < QUERY_PAGE_SIZE) {
      hasMore = false;
    } else {
      lastDoc = snap.docs[snap.docs.length - 1];
    }
  }

  return { entries: results, createdAtMap };
}

export async function fetchCloudPreferences(
  uid: string
): Promise<RemotePreferencesDoc | null> {
  const path = `users/${uid}/settings/preferences`;
  const ref = doc(db, 'users', uid, 'settings', 'preferences');
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const raw = snap.data() as RemotePreferencesDoc;
    return {
      ...raw,
      settings: normalizeEditorSettings(raw.settings),
    };
  } catch (error) {
    if (isOfflineFirebaseError(error)) throw error;
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function pushEntryToCloud(
  uid: string,
  entry: JournalEntry,
  options: { deleted?: boolean; knownCreatedAt?: Timestamp | null } = {}
): Promise<Timestamp | null> {
  const deleted = Boolean(options.deleted);
  const path = `users/${uid}/entries/${entry.id}`;
  const ref = doc(db, 'users', uid, 'entries', entry.id);
  const fields = entryToRemoteFields(entry, uid, deleted);

  return writePreservingCreatedAt(
    ref,
    path,
    (existingCreatedAt) => ({
      ...fields,
      createdAt: existingCreatedAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    options.knownCreatedAt
  );
}

export async function pushSettingsToCloud(
  uid: string,
  settings: EditorSettings,
  clientUpdatedAt: number,
  knownCreatedAt?: Timestamp | null
): Promise<Timestamp | null> {
  const path = `users/${uid}/settings/preferences`;
  const ref = doc(db, 'users', uid, 'settings', 'preferences');
  const exactSettings = toExactSettingsPayload(settings);

  return writePreservingCreatedAt(
    ref,
    path,
    (existingCreatedAt) => ({
      ownerId: uid,
      clientUpdatedAt: Math.max(0, Math.floor(clientUpdatedAt)),
      settings: exactSettings,
      createdAt: existingCreatedAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    knownCreatedAt
  );
}

export function subscribeToCloudEntries(
  uid: string,
  onDocs: (docs: RemoteJournalDoc[], createdAtMap: Map<string, Timestamp>) => void,
  onError: (err: unknown) => void
): () => void {
  const path = `users/${uid}/entries`;
  const q = query(
    collection(db, 'users', uid, 'entries'),
    orderBy('updatedAt', 'desc'),
    limit(QUERY_PAGE_SIZE)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      if (snapshot.metadata.hasPendingWrites) return;
      const docs: RemoteJournalDoc[] = [];
      const createdAtMap = new Map<string, Timestamp>();
      for (const docSnap of snapshot.docs) {
        const data = docSnap.data() as RemoteJournalDoc;
        if (data && typeof data.id === 'string') {
          docs.push(data);
          if (data.createdAt instanceof Timestamp) {
            createdAtMap.set(data.id, data.createdAt);
          }
        }
      }
      onDocs(docs, createdAtMap);
    },
    (error) => {
      onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Already reported via onError callback
      }
    }
  );
}

export function subscribeToCloudPreferences(
  uid: string,
  onPrefs: (prefs: RemotePreferencesDoc) => void,
  onError: (err: unknown) => void
): () => void {
  const path = `users/${uid}/settings/preferences`;
  const ref = doc(db, 'users', uid, 'settings', 'preferences');

  return onSnapshot(
    ref,
    (snapshot) => {
      if (snapshot.metadata.hasPendingWrites || !snapshot.exists()) return;
      const raw = snapshot.data() as RemotePreferencesDoc;
      onPrefs({
        ...raw,
        settings: normalizeEditorSettings(raw.settings),
      });
    },
    (error) => {
      onError(error);
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Already reported via onError callback
      }
    }
  );
}
