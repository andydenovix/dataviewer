import 'server-only';
import type { Firestore } from 'firebase-admin/firestore';
import { AdminNotConfiguredError, getAdminDb } from '@/lib/firebaseAdmin';

export const json = (body: unknown, status = 200) => Response.json(body, { status });

/** The Admin Firestore, or a 503 response when server credentials are missing. */
export function adminDbOr503(): Firestore | Response {
  try {
    return getAdminDb();
  } catch (err) {
    if (err instanceof AdminNotConfiguredError) {
      console.error(err.message);
      return json({ error: 'Automatic import is not configured on this server' }, 503);
    }
    throw err;
  }
}
