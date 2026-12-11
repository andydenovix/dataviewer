// Server-only Firebase Admin SDK. Never import this from a client component:
// it uses service-account credentials and bypasses Firestore security rules.
import 'server-only';
import { initializeApp, getApps, cert, App } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';

// Credentials are split across three variables rather than one JSON blob:
// Netlify functions inherit AWS Lambda's 4 KB total env-var limit, and a full
// service-account JSON (plus the other keys) can exceed it.
//   FIREBASE_ADMIN_CLIENT_EMAIL  – service account email
//   FIREBASE_ADMIN_PRIVATE_KEY   – PEM private key; literal "\n" sequences are accepted
//   FIREBASE_ADMIN_PROJECT_ID    – optional; defaults to NEXT_PUBLIC_FIREBASE_PROJECT_ID

const clean = (val: string | undefined) => val?.replace(/^['"]|['"]$/g, '').trim() || undefined;

let cachedDb: Firestore | null = null;

export class AdminNotConfiguredError extends Error {
  constructor(missing: string[]) {
    super(`Firebase Admin is not configured. Missing: ${missing.join(', ')}`);
  }
}

export function getAdminDb(): Firestore {
  if (cachedDb) return cachedDb;

  const projectId = clean(process.env.FIREBASE_ADMIN_PROJECT_ID) ?? clean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  const clientEmail = clean(process.env.FIREBASE_ADMIN_CLIENT_EMAIL);
  const privateKey = clean(process.env.FIREBASE_ADMIN_PRIVATE_KEY)?.replace(/\\n/g, '\n');

  const missing = Object.entries({ projectId, clientEmail, privateKey })
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) throw new AdminNotConfiguredError(missing);

  const app: App = getApps()[0] ?? initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
    projectId,
  });

  const db = getFirestore(app);
  // Match the client SDK setting so optional fields can be left undefined.
  db.settings({ ignoreUndefinedProperties: true });
  cachedDb = db;
  return db;
}
