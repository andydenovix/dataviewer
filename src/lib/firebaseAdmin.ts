// Server-only Firebase Admin SDK. Never import this from a client component:
// it uses service-account credentials and bypasses Firestore security rules.
import 'server-only';
import { initializeApp, getApps, cert, App } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';
import { getAuth, Auth } from 'firebase-admin/auth';

// Credentials are split across variables rather than one JSON blob:
// Netlify functions inherit AWS Lambda's 4 KB total env-var limit, and a full
// service-account JSON (plus the other keys) can exceed it.
//   FIREBASE_ADMIN_CLIENT_EMAIL  – service account email
//   FIREBASE_ADMIN_PRIVATE_KEY   – PEM private key; literal "\n" sequences are accepted
//   FIREBASE_ADMIN_PROJECT_ID    – optional; defaults to NEXT_PUBLIC_FIREBASE_PROJECT_ID

const clean = (val: string | undefined) => val?.replace(/^['"]|['"]$/g, '').trim() || undefined;

export class AdminNotConfiguredError extends Error {
  constructor(missing: string[]) {
    super(`Firebase Admin is not configured. Missing: ${missing.join(', ')}`);
  }
}

export interface ServiceAccountCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/** The service account used for Firestore (and, by default, Google Drive). */
export function getServiceAccountCredentials(): ServiceAccountCredentials {
  const projectId = clean(process.env.FIREBASE_ADMIN_PROJECT_ID) ?? clean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  const clientEmail = clean(process.env.FIREBASE_ADMIN_CLIENT_EMAIL);
  const privateKey = clean(process.env.FIREBASE_ADMIN_PRIVATE_KEY)?.replace(/\\n/g, '\n');

  const missing = Object.entries({ projectId, clientEmail, privateKey })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) throw new AdminNotConfiguredError(missing);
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
