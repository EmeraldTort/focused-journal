import express, { NextFunction, Request, Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

interface EncryptedVaultRecord {
  id: string;
  iv: string;
  ciphertext: string;
  clientUpdatedAt: number;
  deleted: boolean;
  serverUpdatedAt: number;
}

interface StoredVault {
  version: 1;
  vaultId: string;
  authSalt: string;
  authHash: string;
  createdAt: number;
  updatedAt: number;
  entries: Record<string, EncryptedVaultRecord>;
  preferences: EncryptedVaultRecord | null;
}

const PORT = Number(process.env.PORT || 3000);
const VAULT_BASE_DIR = path.resolve(process.cwd(), '.meridian-sync');
const HEX_64_RE = /^[a-f0-9]{64}$/;
const RECORD_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;
const BASE64_IV_RE = /^[A-Za-z0-9+/=]{12,64}$/;
const BASE64_BODY_RE = /^[A-Za-z0-9+/=]{16,900000}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const vaultWriteLocks = new Map<string, Promise<void>>();

function withVaultLock<T>(vaultId: string, fn: () => Promise<T>): Promise<T> {
  const prev = vaultWriteLocks.get(vaultId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => current);
  vaultWriteLocks.set(vaultId, chained);

  return prev.then(fn).finally(() => {
    release();
    if (vaultWriteLocks.get(vaultId) === chained) {
      vaultWriteLocks.delete(vaultId);
    }
  });
}

function resolveVaultFilePath(vaultId: string): string | null {
  if (!HEX_64_RE.test(vaultId)) return null;
  const resolved = path.resolve(VAULT_BASE_DIR, `${vaultId}.json`);
  if (!resolved.startsWith(VAULT_BASE_DIR + path.sep)) return null;
  return resolved;
}

function hashAuthVerifier(salt: string, verifier: string): string {
  return crypto.createHash('sha256').update(`${salt}:${verifier}`).digest('hex');
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (!HEX_64_RE.test(a) || !HEX_64_RE.test(b)) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractBearerVerifier(req: Request): string | null {
  const rawHeader = req.headers.authorization;
  if (typeof rawHeader !== 'string') return null;
  const match = rawHeader.match(/^Bearer\s+([a-f0-9]{64})$/);
  return match ? match[1] : null;
}

function validateIncomingRecord(
  raw: unknown,
  requireRecordId: string | null = null
): Omit<EncryptedVaultRecord, 'serverUpdatedAt'> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;

  const id = typeof rec.id === 'string' ? rec.id : '';
  if (!RECORD_ID_RE.test(id) || FORBIDDEN_KEYS.has(id)) return null;
  if (requireRecordId !== null && id !== requireRecordId) return null;

  const iv = typeof rec.iv === 'string' ? rec.iv : '';
  const ciphertext = typeof rec.ciphertext === 'string' ? rec.ciphertext : '';
  if (!BASE64_IV_RE.test(iv) || !BASE64_BODY_RE.test(ciphertext)) return null;

  const clientUpdatedAt = rec.clientUpdatedAt;
  if (
    typeof clientUpdatedAt !== 'number' ||
    !Number.isFinite(clientUpdatedAt) ||
    clientUpdatedAt < 0
  ) {
    return null;
  }

  return {
    id,
    iv,
    ciphertext,
    clientUpdatedAt: Math.floor(clientUpdatedAt),
    deleted: Boolean(rec.deleted),
  };
}

async function readVault(vaultId: string): Promise<StoredVault | null> {
  const filePath = resolveVaultFilePath(vaultId);
  if (!filePath) return null;
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as StoredVault;
    if (
      !parsed ||
      parsed.version !== 1 ||
      parsed.vaultId !== vaultId ||
      typeof parsed.authSalt !== 'string' ||
      typeof parsed.authHash !== 'string'
    ) {
      return null;
    }
    return parsed;
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'ENOENT') return null;
    throw err;
  }
}

async function writeVault(vault: StoredVault): Promise<void> {
  const filePath = resolveVaultFilePath(vault.vaultId);
  if (!filePath) {
    throw new Error('Invalid vault path');
  }
  await fs.mkdir(VAULT_BASE_DIR, { recursive: true });
  const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify(vault), 'utf8');
  await fs.rename(tempPath, filePath);
}

function getAllowedSyncOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  const envOrigins = process.env.ALLOWED_SYNC_ORIGINS ?? '';
  for (const item of envOrigins.split(',')) {
    const trimmed = item.trim();
    if (trimmed) allowed.add(trimmed);
  }
  const host = req.headers.host;
  if (host) {
    const proto =
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto'].split(',')[0].trim()
        : 'http';
    allowed.add(`${proto}://${host}`);
  }
  return allowed;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  const syncRouter = express.Router();
  syncRouter.use(express.json({ limit: '10mb' }));

  syncRouter.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError) {
      res.status(400).json({ ok: false, error: 'Malformed JSON request body.' });
      return;
    }
    next(err);
  });

  syncRouter.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin) {
      const allowed = getAllowedSyncOrigins(req);
      if (allowed.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      }
      if (req.method === 'OPTIONS') {
        res.status(allowed.has(origin) ? 204 : 403).end();
        return;
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  syncRouter.get('/status', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      backend: 'local-server',
    });
  });

  syncRouter.post('/register', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
    const authVerifier = typeof body?.authVerifier === 'string' ? body.authVerifier : '';

    if (!HEX_64_RE.test(vaultId) || !HEX_64_RE.test(authVerifier)) {
      res.status(400).json({ ok: false, error: 'Invalid sync vault credentials.' });
      return;
    }

    try {
      const result = await withVaultLock(vaultId, async () => {
        const existing = await readVault(vaultId);
        if (existing) {
          return { conflict: true as const };
        }
        const now = Date.now();
        const authSalt = crypto.randomBytes(16).toString('hex');
        const authHash = hashAuthVerifier(authSalt, authVerifier);
        const vault: StoredVault = {
          version: 1,
          vaultId,
          authSalt,
          authHash,
          createdAt: now,
          updatedAt: now,
          entries: Object.create(null) as Record<string, EncryptedVaultRecord>,
          preferences: null,
        };
        await writeVault(vault);
        return { conflict: false as const, updatedAt: now };
      });

      if (result.conflict) {
        res.status(409).json({
          ok: false,
          error: 'A sync vault already exists for this handle. Switch to Sign in instead.',
        });
        return;
      }

      res.status(201).json({
        ok: true,
        serverUpdatedAt: result.updatedAt,
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Unable to create sync vault.' });
    }
  });

  syncRouter.post('/pull', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
    const authVerifier = extractBearerVerifier(req);

    if (!HEX_64_RE.test(vaultId) || !authVerifier) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }

    try {
      const vault = await readVault(vaultId);
      if (!vault) {
        res.status(404).json({ ok: false, error: 'No sync vault found for that handle.' });
        return;
      }

      const candidateHash = hashAuthVerifier(vault.authSalt, authVerifier);
      if (!constantTimeHexEqual(candidateHash, vault.authHash)) {
        res.status(401).json({ ok: false, error: 'Incorrect sync handle or passphrase.' });
        return;
      }

      res.json({
        ok: true,
        entries: Object.values(vault.entries ?? {}),
        preferences: vault.preferences ?? null,
        serverUpdatedAt: vault.updatedAt,
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Unable to read sync vault.' });
    }
  });

  syncRouter.post('/push', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
    const authVerifier = extractBearerVerifier(req);

    if (!HEX_64_RE.test(vaultId) || !authVerifier) {
      res.status(401).json({ ok: false, error: 'Authentication required.' });
      return;
    }

    const rawEntries = body?.entries;
    if (rawEntries !== undefined && (!Array.isArray(rawEntries) || rawEntries.length > 500)) {
      res.status(400).json({ ok: false, error: 'Invalid entries batch.' });
      return;
    }

    const parsedEntries: Array<Omit<EncryptedVaultRecord, 'serverUpdatedAt'>> = [];
    if (Array.isArray(rawEntries)) {
      for (const item of rawEntries) {
        const valid = validateIncomingRecord(item, null);
        if (!valid) {
          res.status(400).json({ ok: false, error: 'Invalid encrypted entry payload.' });
          return;
        }
        parsedEntries.push(valid);
      }
    }

    let parsedPrefs: Omit<EncryptedVaultRecord, 'serverUpdatedAt'> | null = null;
    if (body?.preferences !== undefined && body?.preferences !== null) {
      parsedPrefs = validateIncomingRecord(body.preferences, 'preferences');
      if (!parsedPrefs) {
        res.status(400).json({ ok: false, error: 'Invalid encrypted preferences payload.' });
        return;
      }
    }

    try {
      const result = await withVaultLock(vaultId, async () => {
        const vault = await readVault(vaultId);
        if (!vault) {
          return { status: 404 as const, error: 'No sync vault found for that handle.' };
        }

        const candidateHash = hashAuthVerifier(vault.authSalt, authVerifier);
        if (!constantTimeHexEqual(candidateHash, vault.authHash)) {
          return { status: 401 as const, error: 'Incorrect sync handle or passphrase.' };
        }

        const now = Date.now();
        const nextEntries: Record<string, EncryptedVaultRecord> = Object.assign(
          Object.create(null),
          vault.entries ?? {}
        );

        let mutated = false;
        for (const incoming of parsedEntries) {
          const existing = nextEntries[incoming.id];
          if (!existing || incoming.clientUpdatedAt >= existing.clientUpdatedAt) {
            nextEntries[incoming.id] = {
              ...incoming,
              serverUpdatedAt: now,
            };
            mutated = true;
          }
        }

        if (Object.keys(nextEntries).length > 10000) {
          return { status: 400 as const, error: 'Vault entry limit reached.' };
        }

        let nextPreferences = vault.preferences ?? null;
        if (parsedPrefs) {
          if (!nextPreferences || parsedPrefs.clientUpdatedAt >= nextPreferences.clientUpdatedAt) {
            nextPreferences = {
              ...parsedPrefs,
              serverUpdatedAt: now,
            };
            mutated = true;
          }
        }

        const nextUpdatedAt = mutated ? now : vault.updatedAt;
        if (mutated) {
          await writeVault({
            ...vault,
            updatedAt: nextUpdatedAt,
            entries: nextEntries,
            preferences: nextPreferences,
          });
        }

        return {
          status: 200 as const,
          entries: Object.values(nextEntries),
          preferences: nextPreferences,
          serverUpdatedAt: nextUpdatedAt,
        };
      });

      if (result.status !== 200) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }

      res.json({
        ok: true,
        entries: result.entries,
        preferences: result.preferences,
        serverUpdatedAt: result.serverUpdatedAt,
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Unable to update sync vault.' });
    }
  });

  app.use('/api/sync', syncRouter);
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ ok: false, error: 'API route not found.' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
