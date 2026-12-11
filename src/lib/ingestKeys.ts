// Instrument API keys for POST /api/ingest.
//
// A key looks like `dvk_<43 base64url chars>` (256 bits of randomness). Only
// its SHA-256 hash is stored, as the document ID in `ingestKeys/{hash}`, so a
// database leak does not expose usable keys and the plaintext is shown once.
// Uses Web Crypto only, so it runs in both the browser and Node.

export const INGEST_KEY_PREFIX = 'dvk_';
const KEY_PATTERN = /^dvk_[A-Za-z0-9_-]{43}$/;

export const isWellFormedIngestKey = (key: string) => KEY_PATTERN.test(key);

const toBase64Url = (bytes: Uint8Array) => {
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export function generateIngestKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return INGEST_KEY_PREFIX + toBase64Url(bytes);
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export const hashIngestKey = (key: string) => sha256Hex(key);

/** Short, non-secret label shown in the UI so users can tell keys apart. */
export const ingestKeyDisplayPrefix = (key: string) => key.slice(0, 10);
