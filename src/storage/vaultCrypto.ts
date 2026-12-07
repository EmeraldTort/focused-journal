export interface DerivedVaultCredentials {
  normalizedHandle: string;
  vaultId: string;
  authVerifier: string;
  aesKey: CryptoKey;
}

export interface EncryptedVaultRecord {
  id: string;
  iv: string;
  ciphertext: string;
  clientUpdatedAt: number;
  deleted: boolean;
  serverUpdatedAt?: number;
}

const KDF_ITERATIONS = 200_000;
const PASSPHRASE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function sha256Bytes(input: string): Promise<Uint8Array> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return new Uint8Array(digest);
}

export function normalizeSyncHandle(raw: string): string {
  return raw.trim().toLowerCase();
}

export function generateStrongPassphrase(): string {
  const random = new Uint8Array(20);
  crypto.getRandomValues(random);
  const groups: string[] = [];
  for (let g = 0; g < 5; g++) {
    let part = '';
    for (let i = 0; i < 4; i++) {
      const idx = random[g * 4 + i] % PASSPHRASE_ALPHABET.length;
      part += PASSPHRASE_ALPHABET[idx];
    }
    groups.push(part);
  }
  return groups.join('-');
}

export async function deriveVaultCredentials(
  rawHandle: string,
  passphrase: string
): Promise<DerivedVaultCredentials> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Encrypted sync requires a secure browser context (HTTPS or localhost).');
  }

  const normalizedHandle = normalizeSyncHandle(rawHandle);
  if (normalizedHandle.length < 2 || normalizedHandle.length > 200) {
    throw new Error('Enter a sync handle or email (at least 2 characters).');
  }
  if (passphrase.length < 8 || passphrase.length > 512) {
    throw new Error('Passphrase must be at least 8 characters long.');
  }

  const vaultIdBytes = await sha256Bytes(`meridian-vault-id:v1:${normalizedHandle}`);
  const vaultId = bytesToHex(vaultIdBytes);

  const saltBytes = await sha256Bytes(`meridian-kdf-salt:v1:${normalizedHandle}`);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(saltBytes),
      iterations: KDF_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    512
  );

  const allBytes = new Uint8Array(derivedBits);
  const authVerifier = bytesToHex(allBytes.slice(0, 32));
  const encKeyBytes = allBytes.slice(32, 64);

  const aesKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(encKeyBytes),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  return {
    normalizedHandle,
    vaultId,
    authVerifier,
    aesKey,
  };
}

export async function encryptSyncRecord(
  aesKey: CryptoKey,
  id: string,
  clientUpdatedAt: number,
  deleted: boolean,
  payload: unknown
): Promise<Omit<EncryptedVaultRecord, 'serverUpdatedAt'>> {
  const safeUpdatedAt = Math.max(0, Math.floor(clientUpdatedAt));
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);

  const aad = new TextEncoder().encode(`${id}:${safeUpdatedAt}:${deleted ? 1 : 0}`);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));

  const cipherBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(aad),
    },
    aesKey,
    toArrayBuffer(plaintext)
  );

  return {
    id,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    clientUpdatedAt: safeUpdatedAt,
    deleted,
  };
}

export async function decryptSyncRecord<T>(
  aesKey: CryptoKey,
  record: EncryptedVaultRecord
): Promise<T> {
  const iv = base64ToBytes(record.iv);
  const ciphertext = base64ToBytes(record.ciphertext);
  const safeUpdatedAt = Math.max(0, Math.floor(record.clientUpdatedAt));
  const aad = new TextEncoder().encode(`${record.id}:${safeUpdatedAt}:${record.deleted ? 1 : 0}`);

  try {
    const plainBuffer = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(aad),
      },
      aesKey,
      toArrayBuffer(ciphertext)
    );
    const jsonText = new TextDecoder().decode(plainBuffer);
    return JSON.parse(jsonText) as T;
  } catch {
    throw new Error('Unable to decrypt synced vault record. Verify your sync passphrase.');
  }
}
