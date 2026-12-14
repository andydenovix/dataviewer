// POST /api/microsoft/disconnect — forgets the user's Microsoft sign-in.
// Folders already connected stay listed but stop syncing until reconnected;
// imported samples are kept.
import { verifyUserRequest } from '@/lib/firebaseAdmin';
import { adminDbOr503, json } from '@/lib/server/routeHelpers';
import { disconnectMicrosoft } from '@/lib/server/microsoftGraph';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const db = adminDbOr503();
  if (db instanceof Response) return db;
  const uid = await verifyUserRequest(req);
  if (!uid) return json({ error: 'Sign in required' }, 401);
  await disconnectMicrosoft(db, uid);
  return json({ ok: true });
}
