// Server-only Firebase Admin SDK. Never import this from a client component:
// it uses service-account credentials and bypasses Firestore security rules.
import 'server-only';
import { createPrivateKey } from 'node:crypto';
import { initializeApp, getApps, cert, App } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';
import { getAuth, Auth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';

// Credentials are split across variables rather than one JSON blob:
// Netlify functions inherit AWS Lambda's 4 KB total env-var limit, and a full
// service-account JSON (plus the other keys) can exceed it.
//   FIREBASE_ADMIN_CLIENT_EMAIL  – service account email
//   FIREBASE_ADMIN_PRIVATE_KEY   – PEM private key. Tolerates the usual copy/paste damage:
//                                  surrounding quotes, literal or double-escaped "\n",
//                                  line breaks turned into spaces, CRLF, or the whole
//                                  service-account JSON file pasted in.
//   FIREBASE_ADMIN_PROJECT_ID    – optional; defaults to NEXT_PUBLIC_FIREBASE_PROJECT_ID
//   FIREBASE_ADMIN_STORAGE_BUCKET – optional; defaults to NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET

const clean = (val: string | undefined) => val?.replace(/^['"]|['"]$/g, '').trim() || undefined;

export class AdminNotConfiguredError extends Error {
  constructor(missing: string[], detail?: string) {
    super(detail ?? `Firebase Admin is not configured. Missing: ${missing.join(', ')}`);
  }
}

/**
 * Rebuilds a PEM private key from however it was pasted into an environment
 * variable. Returns the input unchanged if no PEM block can be found.
 */
export function normalizePrivateKey(raw: string): { key: string; clientEmail?: string } {
  let text = raw.trim();
  let clientEmail: string | undefined;
  if (text.startsWith('{')) {
    try {
      const json = JSON.parse(text) as { private_key?: string; client_email?: string };
      if (json.private_key) { text = json.private_key; clientEmail = json.client_email; }
    } catch { /* not JSON after all */ }
  }
  text = text.replace(/^['"]+|['"]+$/g, '').replace(/\\\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r/g, '');
  const m = /-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/.exec(text);
  if (!m) return { key: text, clientEmail };
  const body = m[2].replace(/[^A-Za-z0-9+/=]/g, '');
  const lines = body.match(/.{1,64}/g) ?? [];
  return { key: `-----BEGIN ${m[1]}-----\n${lines.join('\n')}\n-----END ${m[1]}-----\n`, clientEmail };
}

export interface ServiceAccountCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/** The service account used for Firestore (and, by default, Google Drive). */
export function getServiceAccountCredentials(): ServiceAccountCredentials {
  const projectId = clean(process.env.FIREBASE_ADMIN_PROJECT_ID) ?? clean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  const rawKey = process.env.FIREBASE_ADMIN_PRIVATE_KEY?.trim() || undefined;
  const normalized = rawKey ? normalizePrivateKey(rawKey) : undefined;
  const privateKey = normalized?.key;
  const clientEmail = clean(process.env.FIREBASE_ADMIN_CLIENT_EMAIL) ?? normalized?.clientEmail;

  const missing = Object.entries({ projectId, clientEmail, privateKey })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) throw new AdminNotConfiguredError(missing);

  try {
    createPrivateKey(privateKey!);
  } catch {
    // Never log the key itself.
    throw new AdminNotConfiguredError([], 'Firebase Admin is not configured: FIREBASE_ADMIN_PRIVATE_KEY is not a valid PEM private key. Paste the "private_key" value from the service-account JSON file.');
  }
  return { projectId: projectId!, clientEmail: clientEmail!, privateKey: privateKey! };
}

// Cached on globalThis, not in module variables: Next.js bundles each route
// separately, so module state is per route while the Admin SDK's own state is
// per process. Two routes in one process would otherwise both try to apply
// Firestore settings, and the second would throw.
const cache = globalThis as typeof globalThis & { __dvAdminApp?: App; __dvAdminDb?: Firestore };

function getAdminApp(): App {
  if (cache.__dvAdminApp) return cache.__dvAdminApp;
  const { projectId, clientEmail, privateKey } = getServiceAccountCredentials();
  cache.__dvAdminApp = getApps()[0] ?? initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    projectId,
  });
  return cache.__dvAdminApp;
}

export function getAdminDb(): Firestore {
  if (cache.__dvAdminDb) return cache.__dvAdminDb;
  const db = getFirestore(getAdminApp());
  // Match the client SDK setting so optional fields can be left undefined.
  db.settings({ ignoreUndefinedProperties: true });
  cache.__dvAdminDb = db;
  return db;
}

export function getAdminAuth(): Auth {
  return getAuth(getAdminApp());
}

/** The app's Cloud Storage bucket (the one the browser uploads sample images to). */
export function getAdminBucket() {
  const name = clean(process.env.FIREBASE_ADMIN_STORAGE_BUCKET) ?? clean(process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET);
  if (!name) throw new AdminNotConfiguredError(['storageBucket']);
  return getStorage(getAdminApp()).bucket(name);
}

/**
 * Verifies the Firebase ID token in `Authorization: Bearer <token>` (sent by
 * the signed-in browser) and returns the user's UID, or null.
 */
export async function verifyUserRequest(req: Request): Promise<string | null> {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '');
  if (!match) return null;
  try {
    const decoded = await getAdminAuth().verifyIdToken(match[1]);
    return decoded.uid;
  } catch {
    return null;
  }
}
