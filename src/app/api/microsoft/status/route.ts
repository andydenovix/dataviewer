// GET /api/microsoft/status — is OneDrive/SharePoint sync available, and which
// Microsoft account (if any) the signed-in user has connected.
import { verifyUserRequest } from '@/lib/firebaseAdmin';
import { adminDbOr503, json } from '@/lib/server/routeHelpers';
import { getMicrosoftAccount, isMicrosoftConfigured } from '@/lib/server/microsoftGraph';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const db = adminDbOr503();
  if (db instanceof Response) return json({ configured: false, account: null });
  const uid = await verifyUserRequest(req);
  if (!uid) return json({ error: 'Sign in required' }, 401);
  if (!isMicrosoftConfigured()) return json({ configured: false, account: null });
  return json({ configured: true, account: await getMicrosoftAccount(db, uid) });
}
