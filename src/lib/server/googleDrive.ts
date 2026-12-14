// Minimal Google Drive v3 client for folder sync, authenticated as a service
// account with read-only scope. Users share a folder with the service
// account's email (Viewer is enough); nothing in Drive is ever modified.
//
// Credentials: GOOGLE_DRIVE_CLIENT_EMAIL / GOOGLE_DRIVE_PRIVATE_KEY if set,
// otherwise the Firebase Admin service account. The Google Drive API must be
// enabled on that service account's Google Cloud project.
import 'server-only';
import { JWT } from 'google-auth-library';
import { getServiceAccountCredentials } from '@/lib/firebaseAdmin';
import { FolderAccessError, type FolderProvider, type RemoteFile } from './folderProvider';
import { isSyncConfigured, signWithSecret } from './syncSecret';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
// Local testing only (ignored in production builds): point at a fake Drive
// server, the way FIRESTORE_EMULATOR_HOST points at the Firestore emulator.
const DRIVE_EMULATOR_URL = process.env.NODE_ENV !== 'production' ? process.env.DRIVE_EMULATOR_URL : undefined;
const SCOPES = ['https://www.googleapis.com/auth/drive.readonly'];
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const MAX_LISTED_FILES = 5000;

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  md5Checksum?: string;
  size?: string;
  modifiedTime: string;
}

/** Drive refused or could not find the item: usually it is not shared with the service account. */
export class DriveAccessError extends FolderAccessError {}

const clean = (val: string | undefined) => val?.replace(/^['"]|['"]$/g, '').trim() || undefined;

function driveCredentials() {
  const email = clean(process.env.GOOGLE_DRIVE_CLIENT_EMAIL);
  const key = clean(process.env.GOOGLE_DRIVE_PRIVATE_KEY)?.replace(/\\n/g, '\n');
  if (email && key) return { email, key };
  const sa = getServiceAccountCredentials();
  return { email: sa.clientEmail, key: sa.privateKey };
}

/** The address users must share their folder with. */
export const driveServiceAccountEmail = () => driveCredentials().email;

let client: JWT | null = null;
const getClient = () => (client ??= new JWT({ ...driveCredentials(), scopes: SCOPES }));

// Drive IDs are URL-safe base64-ish; anything else is rejected before it can
// reach a query string.
const ID_PATTERN = /^[A-Za-z0-9_-]{10,200}$/;
export const isDriveId = (id: string) => ID_PATTERN.test(id);

/** Accepts a folder ID or any common Drive folder URL. */
export function parseFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (isDriveId(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    if (!/(^|\.)google\.com$/.test(url.hostname)) return null;
    const fromPath = /\/folders\/([A-Za-z0-9_-]+)/.exec(url.pathname)?.[1];
    const id = fromPath ?? url.searchParams.get('id');
    return id && isDriveId(id) ? id : null;
  } catch {
    return null;
  }
}

async function driveFetch(path: string, params: Record<string, string>): Promise<Response> {
  const token = DRIVE_EMULATOR_URL ? 'emulator' : (await getClient().getAccessToken()).token;
  const qs = new URLSearchParams({ supportsAllDrives: 'true', ...params });
  const res = await fetch(`${DRIVE_EMULATOR_URL ?? DRIVE_API}/${path}?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 403 || res.status === 404) {
    const body = await res.text();
    // An API-not-enabled 403 is a server misconfiguration, not a sharing problem.
    if (/has not been used|is disabled|accessNotConfigured/i.test(body)) {
      throw new Error('The Google Drive API is not enabled for the Data Vault service account project.');
    }
    throw new DriveAccessError(`Drive returned ${res.status}`);
  }
  if (!res.ok) throw new Error(`Drive API ${path} failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}

export async function getFolder(folderId: string): Promise<{ id: string; name: string }> {
  if (!isDriveId(folderId)) throw new DriveAccessError('Invalid folder ID');
  const res = await driveFetch(`files/${folderId}`, { fields: 'id,name,mimeType,trashed' });
  const f = await res.json();
  if (f.mimeType !== FOLDER_MIME || f.trashed) throw new DriveAccessError('Not a folder');
  return { id: f.id, name: f.name };
}

async function listFiles(q: string): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let pageToken: string | undefined;
  do {
    const res = await driveFetch('files', {
      q,
      includeItemsFromAllDrives: 'true',
      pageSize: '1000',
      fields: 'nextPageToken,files(id,name,mimeType,md5Checksum,size,modifiedTime)',
      ...(pageToken ? { pageToken } : {}),
    });
    const page = await res.json();
    files.push(...(page.files ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken && files.length < MAX_LISTED_FILES);
  return files;
}

/** Files directly inside the folder (not subfolders), excluding trash. */
export function listFolderFiles(folderId: string): Promise<DriveFile[]> {
  if (!isDriveId(folderId)) throw new DriveAccessError('Invalid folder ID');
  return listFiles(`'${folderId}' in parents and trashed = false and mimeType != '${FOLDER_MIME}'`);
}

/** True if the folder holds a file whose name contains `text` (letters, digits and dashes only). */
export async function folderHasFileNamed(folderId: string, text: string): Promise<boolean> {
  if (!isDriveId(folderId) || !/^[a-z0-9-]+$/i.test(text)) return false;
  const files = await listFiles(`'${folderId}' in parents and trashed = false and name contains '${text}'`);
  return files.some(f => f.name.toLowerCase().includes(text.toLowerCase()));
}

export async function downloadFile(fileId: string): Promise<Uint8Array> {
  if (!isDriveId(fileId)) throw new DriveAccessError('Invalid file ID');
  const res = await driveFetch(`files/${fileId}`, { alt: 'media' });
  return new Uint8Array(await res.arrayBuffer());
}

// ─── Folder verification & configuration ───────────────────────────────────────

/** Prefix of verification file names; such files are never imported. */
export const VERIFY_PREFIX = 'datavault-';

/**
 * The code a user must put in a file name inside the folder to prove they
 * control it. Needed because every user shares folders with the same service
 * account. Derived from the secret, the user and the folder, so it needs no
 * storage and cannot be reused for another user or folder.
 */
export const verificationCode = (userId: string, folderId: string) =>
  VERIFY_PREFIX + signWithSecret(`drive-verify:${userId}:${folderId}`).slice(0, 12);

export function driveConfigStatus(): { configured: boolean; serviceAccountEmail: string | null } {
  if (!isSyncConfigured()) return { configured: false, serviceAccountEmail: null };
  try {
    return { configured: true, serviceAccountEmail: driveServiceAccountEmail() };
  } catch {
    return { configured: false, serviceAccountEmail: null };
  }
}

// ─── Sync engine adapter ───────────────────────────────────────────────────────

const lostAccess = () => new DriveAccessError(
  `Data Vault can no longer see this folder. Share it with ${driveServiceAccountEmail()} (Viewer) to resume.`,
);

export function googleFolderProvider(folderId: string): FolderProvider {
  return {
    async listFiles(): Promise<RemoteFile[]> {
      try {
        const files = await listFolderFiles(folderId);
        return files
          // Google Docs/Sheets have no downloadable content to parse.
          .filter(f => !f.mimeType.startsWith('application/vnd.google-apps.'))
          .map(f => ({
            id: f.id,
            name: f.name,
            fingerprint: f.md5Checksum ?? `${f.modifiedTime}:${f.size ?? ''}`,
            size: f.size ? Number(f.size) : undefined,
            modifiedTime: f.modifiedTime,
          }));
      } catch (err) {
        if (err instanceof DriveAccessError) throw lostAccess();
        throw err;
      }
    },
    async download(file: RemoteFile) {
      try {
        return await downloadFile(file.id);
      } catch (err) {
        if (err instanceof DriveAccessError) throw lostAccess();
        throw err;
      }
    },
  };
}
