export const CLOUDFLARE_WORKER_SYNC_TEMPLATE = `// Standalone Cloudflare Worker for Meridian Encrypted Vault Sync
// 1. In Cloudflare Dashboard -> Workers & Pages -> Create Worker -> Deploy, paste this code.
// 2. Bind a KV Namespace variable named JOURNAL_SYNC_KV in Worker Settings -> Bindings.
// 3. Optional: add ALLOWED_ORIGINS (comma-separated URLs) in Worker Settings -> Variables
//    if you connect from another domain besides https://focused-journal.pages.dev.

const HEX_64_RE = /^[a-f0-9]{64}$/;
const RECORD_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;
const BASE64_IV_RE = /^[A-Za-z0-9+/=]{12,64}$/;
const BASE64_BODY_RE = /^[A-Za-z0-9+/=]{16,900000}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return bytesToHex(new Uint8Array(digest));
}

function constantTimeHexEqual(a, b) {
  if (!HEX_64_RE.test(a) || !HEX_64_RE.test(b) || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function extractBearer(request) {
  const header = request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\\s+([a-f0-9]{64})$/);
  return match ? match[1] : null;
}

function validateRecord(raw, requireId = null) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id : '';
  if (!RECORD_ID_RE.test(id) || FORBIDDEN_KEYS.has(id)) return null;
  if (requireId !== null && id !== requireId) return null;
  if (typeof raw.iv !== 'string' || !BASE64_IV_RE.test(raw.iv)) return null;
  if (typeof raw.ciphertext !== 'string' || !BASE64_BODY_RE.test(raw.ciphertext)) return null;
  if (typeof raw.clientUpdatedAt !== 'number' || !Number.isFinite(raw.clientUpdatedAt) || raw.clientUpdatedAt < 0) {
    return null;
  }
  return {
    id,
    iv: raw.iv,
    ciphertext: raw.ciphertext,
    clientUpdatedAt: Math.floor(raw.clientUpdatedAt),
    deleted: Boolean(raw.deleted),
  };
}

function isAllowedOrigin(origin, env) {
  if (!origin) return false;
  const defaults = ['https://focused-journal.pages.dev', 'http://localhost:3000'];
  const extra = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (defaults.includes(origin) || extra.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.endsWith('.focused-journal.pages.dev')
    );
  } catch {
    return false;
  }
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin || !isAllowedOrigin(origin, env)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      const allowed = Object.keys(headers).length > 0 || !request.headers.get('Origin');
      return new Response(null, { status: allowed ? 204 : 403, headers });
    }

    const kv = env.JOURNAL_SYNC_KV;
    if (!kv) {
      return json(
        { ok: false, reason: 'kv-not-bound', error: 'JOURNAL_SYNC_KV binding missing.' },
        503,
        headers
      );
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/^\\/(?:api\\/sync\\/?)?/, '').replace(/^\\/+/, '');

    if (path === 'status' && request.method === 'GET') {
      return json({ ok: true, backend: 'cloudflare-kv' }, 200, headers);
    }

    let body = null;
    try {
      body = await request.json();
    } catch {
      body = null;
    }

    if (path === 'register' && request.method === 'POST') {
      const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
      const authVerifier = typeof body?.authVerifier === 'string' ? body.authVerifier : '';
      if (!HEX_64_RE.test(vaultId) || !HEX_64_RE.test(authVerifier)) {
        return json({ ok: false, error: 'Invalid sync vault credentials.' }, 400, headers);
      }
      if ((await kv.get(\`vault:\${vaultId}\`)) !== null) {
        return json({ ok: false, error: 'Sync vault already exists for this handle.' }, 409, headers);
      }
      const salt = new Uint8Array(16);
      crypto.getRandomValues(salt);
      const authSalt = bytesToHex(salt);
      const authHash = await sha256Hex(\`\${authSalt}:\${authVerifier}\`);
      const now = Date.now();
      await kv.put(
        \`vault:\${vaultId}\`,
        JSON.stringify({
          version: 1,
          vaultId,
          authSalt,
          authHash,
          createdAt: now,
          updatedAt: now,
          entries: {},
          preferences: null,
        })
      );
      return json({ ok: true, serverUpdatedAt: now }, 201, headers);
    }

    if (path === 'pull' && request.method === 'POST') {
      const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
      const verifier = extractBearer(request);
      if (!HEX_64_RE.test(vaultId) || !verifier) {
        return json({ ok: false, error: 'Authentication required.' }, 401, headers);
      }
      const raw = await kv.get(\`vault:\${vaultId}\`);
      if (!raw) return json({ ok: false, error: 'No sync vault found.' }, 404, headers);
      const vault = JSON.parse(raw);
      const hash = await sha256Hex(\`\${vault.authSalt}:\${verifier}\`);
      if (!constantTimeHexEqual(hash, vault.authHash)) {
        return json({ ok: false, error: 'Incorrect sync handle or passphrase.' }, 401, headers);
      }
      return json(
        {
          ok: true,
          entries: Object.values(vault.entries || {}),
          preferences: vault.preferences || null,
          serverUpdatedAt: vault.updatedAt,
        },
        200,
        headers
      );
    }

    if (path === 'push' && request.method === 'POST') {
      const vaultId = typeof body?.vaultId === 'string' ? body.vaultId : '';
      const verifier = extractBearer(request);
      if (!HEX_64_RE.test(vaultId) || !verifier) {
        return json({ ok: false, error: 'Authentication required.' }, 401, headers);
      }
      const rawEntries = body?.entries;
      if (rawEntries !== undefined && (!Array.isArray(rawEntries) || rawEntries.length > 500)) {
        return json({ ok: false, error: 'Invalid entries batch.' }, 400, headers);
      }
      const entries = [];
      if (Array.isArray(rawEntries)) {
        for (const item of rawEntries) {
          const valid = validateRecord(item, null);
          if (!valid) return json({ ok: false, error: 'Invalid entry payload.' }, 400, headers);
          entries.push(valid);
        }
      }
      let prefs = null;
      if (body?.preferences !== undefined && body?.preferences !== null) {
        prefs = validateRecord(body.preferences, 'preferences');
        if (!prefs) return json({ ok: false, error: 'Invalid preferences payload.' }, 400, headers);
      }
      const raw = await kv.get(\`vault:\${vaultId}\`);
      if (!raw) return json({ ok: false, error: 'No sync vault found.' }, 404, headers);
      const vault = JSON.parse(raw);
      const hash = await sha256Hex(\`\${vault.authSalt}:\${verifier}\`);
      if (!constantTimeHexEqual(hash, vault.authHash)) {
        return json({ ok: false, error: 'Incorrect sync handle or passphrase.' }, 401, headers);
      }
      const now = Date.now();
      const nextEntries = Object.assign(Object.create(null), vault.entries || {});
      let mutated = false;
      for (const incoming of entries) {
        const existing = nextEntries[incoming.id];
        if (!existing || incoming.clientUpdatedAt >= existing.clientUpdatedAt) {
          nextEntries[incoming.id] = { ...incoming, serverUpdatedAt: now };
          mutated = true;
        }
      }
      let nextPrefs = vault.preferences || null;
      if (prefs && (!nextPrefs || prefs.clientUpdatedAt >= nextPrefs.clientUpdatedAt)) {
        nextPrefs = { ...prefs, serverUpdatedAt: now };
        mutated = true;
      }
      const updatedAt = mutated ? now : vault.updatedAt;
      if (mutated) {
        await kv.put(
          \`vault:\${vaultId}\`,
          JSON.stringify({ ...vault, updatedAt, entries: nextEntries, preferences: nextPrefs })
        );
      }
      return json(
        { ok: true, entries: Object.values(nextEntries), preferences: nextPrefs, serverUpdatedAt: updatedAt },
        200,
        headers
      );
    }

    return json({ ok: false, error: 'Sync route not found.' }, 404, headers);
  },
};
`;
