// GET /api/drive/config — tells the signed-in user whether Drive sync is set
// up on this server and which service-account email to share folders with.
import { verifyUserRequest } from '@/lib/firebaseAdmin';
import { adminDbOr503, json } from '@/lib/server/routeHelpers';
import { driveConfigStatus } from '@/lib/server/driveSync';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const db = adminDbOr503();
  if (db instanceof Response) return json({ configured: false, serviceAccountEmail: null });
  if (!(await verifyUserRequest(req))) return json({ error: 'Sign in required' }, 401);

  const status = driveConfigStatus();
  if (!status.configured) console.error('Drive sync not configured:', status.problem);
  return json({ configured: status.configured, serviceAccountEmail: status.serviceAccountEmail });
}
