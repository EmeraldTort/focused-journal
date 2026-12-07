interface KVNamespaceLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

interface PagesFunctionEnv {
  JOURNAL_SYNC_KV?: KVNamespaceLike;
  ALLOWED_SYNC_ORIGINS?: string;
}

interface PagesFunctionContext {
  request: Request;
  env: PagesFunctionEnv;
  params: {
    path?: string | string[];
  };
}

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

const HEX_64_RE = /^[a-f0-9]{64}$/;
const RECORD_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;
const BASE64_IV_RE = /^[A-Za-z0-9+/=]{12,64}$/;
const BASE64_BODY_RE = /^[A-Za-z0-9+/=]{16,900000}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (!HEX_64_RE.test(a) || !HEX_64_RE.test(b) || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function extractBearerVerifier(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const match = header.match(/^Bearer\s+([a-f0-9]{64})$/);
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

function resolveCorsHeaders(request: Request, env: PagesFunctionEnv): Record<string, string> {
  const origin = request.headers.get('Origin');
  if (!origin) return {};

  const allowed = new Set<string>();
  const requestOrigin = new URL(request.url).origin;
  allowed.add(requestOrigin);

  if (env.ALLOWED_SYNC_ORIGINS) {
    for (const part of env.ALLOWED_SYNC_ORIGINS.split(',')) {
      const trimmed = part.trim();
      if (trimmed) allowed.add(trimmed);
    }
  }

  if (!allowed.has(origin)) return {};

  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };
}

function jsonResponse(
  data: unknown,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders,
    },
  });
}

async function readJsonBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed = (await request.json()) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  const { request, env } = context;
  const corsHeaders = resolveCorsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    const allowed = Object.keys(corsHeaders).length > 0 || !request.headers.get('Origin');
    return new Response(null, {
      status: allowed ? 204 : 403,
      headers: corsHeaders,
    });
  }

  const rawPath = context.params.path;
  const action = Array.isArray(rawPath) ? rawPath.join('/') : rawPath ?? '';

  const kv = env.JOURNAL_SYNC_KV;
  if (!kv) {
    return jsonResponse(
      {
        ok: false,
        reason: 'kv-not-bound',
        error:
          'Cloudflare KV namespace JOURNAL_SYNC_KV is not bound to this Pages project yet.',
      },
      503,
      corsHeaders
    );
  }

  if (action === 'status' && request.method === 'GET') {
    return jsonResponse({ ok: true, backend: 'cloudflare-kv' }, 200, corsHeaders);
  }

  if (action === 'register' && request.method === 'POST') {
    const body = await readJsonBody(request);
    const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
    const authVerifier = typeof body?.authVerifier === 'string' ? body.authVerifier : '';

    if (!HEX_64_RE.test(vaultId) || !HEX_64_RE.test(authVerifier)) {
      return jsonResponse({ ok: false, error: 'Invalid sync vault credentials.' }, 400, corsHeaders);
    }

    const kvKey = `vault:${vaultId}`;
    const existing = await kv.get(kvKey);
    if (existing !== null) {
      return jsonResponse(
        {
          ok: false,
          error: 'A sync vault already exists for this handle. Switch to Sign in instead.',
        },
        409,
        corsHeaders
      );
    }

    const saltBytes = new Uint8Array(16);
    crypto.getRandomValues(saltBytes);
    const authSalt = bytesToHex(saltBytes);
    const authHash = await sha256Hex(`${authSalt}:${authVerifier}`);
    const now = Date.now();

    const vault: StoredVault = {
      version: 1,
      vaultId,
      authSalt,
      authHash,
      createdAt: now,
      updatedAt: now,
      entries: {},
      preferences: null,
    };

    await kv.put(kvKey, JSON.stringify(vault));
    return jsonResponse({ ok: true, serverUpdatedAt: now }, 201, corsHeaders);
  }

  if (action === 'pull' && request.method === 'POST') {
    const body = await readJsonBody(request);
    const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
    const authVerifier = extractBearerVerifier(request);

    if (!HEX_64_RE.test(vaultId) || !authVerifier) {
      return jsonResponse({ ok: false, error: 'Authentication required.' }, 401, corsHeaders);
    }

    const rawVault = await kv.get(`vault:${vaultId}`);
    if (!rawVault) {
      return jsonResponse({ ok: false, error: 'No sync vault found for that handle.' }, 404, corsHeaders);
    }

    const vault = JSON.parse(rawVault) as StoredVault;
    const candidateHash = await sha256Hex(`${vault.authSalt}:${authVerifier}`);
    if (!constantTimeHexEqual(candidateHash, vault.authHash)) {
      return jsonResponse({ ok: false, error: 'Incorrect sync handle or passphrase.' }, 401, corsHeaders);
    }

    return jsonResponse(
      {
        ok: true,
        entries: Object.values(vault.entries ?? {}),
        preferences: vault.preferences ?? null,
        serverUpdatedAt: vault.updatedAt,
      },
      200,
      corsHeaders
    );
  }

  if (action === 'push' && request.method === 'POST') {
    const body = await readJsonBody(request);
    const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
    const authVerifier = extractBearerVerifier(request);

    if (!HEX_64_RE.test(vaultId) || !authVerifier) {
      return jsonResponse({ ok: false, error: 'Authentication required.' }, 401, corsHeaders);
    }

    const rawEntries = body?.entries;
    if (rawEntries !== undefined && (!Array.isArray(rawEntries) || rawEntries.length > 500)) {
      return jsonResponse({ ok: false, error: 'Invalid entries batch.' }, 400, corsHeaders);
    }

    const parsedEntries: Array<Omit<EncryptedVaultRecord, 'serverUpdatedAt'>> = [];
    if (Array.isArray(rawEntries)) {
      for (const item of rawEntries) {
        const valid = validateIncomingRecord(item, null);
        if (!valid) {
          return jsonResponse({ ok: false, error: 'Invalid encrypted entry payload.' }, 400, corsHeaders);
        }
        parsedEntries.push(valid);
      }
    }

    let parsedPrefs: Omit<EncryptedVaultRecord, 'serverUpdatedAt'> | null = null;
    if (body?.preferences !== undefined && body?.preferences !== null) {
      parsedPrefs = validateIncomingRecord(body.preferences, 'preferences');
      if (!parsedPrefs) {
        return jsonResponse(
          { ok: false, error: 'Invalid encrypted preferences payload.' },
          400,
          corsHeaders
        );
      }
    }

    const kvKey = `vault:${vaultId}`;
    const rawVault = await kv.get(kvKey);
    if (!rawVault) {
      return jsonResponse({ ok: false, error: 'No sync vault found for that handle.' }, 404, corsHeaders);
    }

    const vault = JSON.parse(rawVault) as StoredVault;
    const candidateHash = await sha256Hex(`${vault.authSalt}:${authVerifier}`);
    if (!constantTimeHexEqual(candidateHash, vault.authHash)) {
      return jsonResponse({ ok: false, error: 'Incorrect sync handle or passphrase.' }, 401, corsHeaders);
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
      return jsonResponse({ ok: false, error: 'Vault entry limit reached.' }, 400, corsHeaders);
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
      await kv.put(
        kvKey,
        JSON.stringify({
          ...vault,
          updatedAt: nextUpdatedAt,
          entries: nextEntries,
          preferences: nextPreferences,
        })
      );
    }

    return jsonResponse(
      {
        ok: true,
        entries: Object.values(nextEntries),
        preferences: nextPreferences,
        serverUpdatedAt: nextUpdatedAt,
      },
      200,
      corsHeaders
    );
  }

  return jsonResponse({ ok: false, error: 'Sync route not found.' }, 404, corsHeaders);
}
