// FOLDER_SYNC_SECRET: one server secret for cloud-folder sync. It
//  - authenticates the scheduler that calls /api/folders/sync,
//  - signs Google Drive folder verification codes, and
//  - derives the key that encrypts stored Microsoft sign-in tokens.
// Changing it invalidates unused verification codes and stored Microsoft
// connections (users must reconnect), but loses no imported data.
import 'server-only';
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

export class FolderSyncNotConfiguredError extends Error {}

export function syncSecret(): string {
  const secret = process.env.FOLDER_SYNC_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new FolderSyncNotConfiguredError('FOLDER_SYNC_SECRET is missing or shorter than 32 characters');
  }
  return secret;
}

export const isSyncConfigured = () => {
  try { syncSecret(); return true; } catch { return false; }
};

/** True when the request carries the scheduler's shared secret. */
export function isSchedulerRequest(req: Request): boolean {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '');
  if (!match) return false;
  const a = Buffer.from(match[1]);
  const b = Buffer.from(syncSecret());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** HMAC-SHA256 of `message` under the secret, as hex. */
export const signWithSecret = (message: string) => createHmac('sha256', syncSecret()).update(message).digest('hex');

const tokenKey = () => Buffer.from(hkdfSync('sha256', syncSecret(), 'datavault', 'token-encryption-v1', 32));

/** AES-256-GCM; output is "v1.<iv>.<tag>.<ciphertext>" in base64url. */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', tokenKey(), iv);
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return ['v1', iv, cipher.getAuthTag(), ct].map(p => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
}

export function decryptSecret(payload: string): string {
  const [version, iv, tag, ct] = payload.split('.');
  if (version !== 'v1' || !iv || !tag || !ct) throw new Error('Unrecognised encrypted value');
  const decipher = createDecipheriv('aes-256-gcm', tokenKey(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
}
