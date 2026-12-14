// POST /api/microsoft/connect — starts Microsoft sign-in for the signed-in
// user. Returns the URL to send the browser to; Microsoft then redirects to
// /api/microsoft/callback.
import { verifyUserRequest } from '@/lib/firebaseAdmin';
import { adminDbOr503, json } from '@/lib/server/routeHelpers';
import { createAuthorizeUrl, isMicrosoftConfigured, microsoftRedirectUri } from '@/lib/server/microsoftGraph';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const db = adminDbOr503();
  if (db instanceof Response) return db;
  const uid = await verifyUserRequest(req);
  if (!uid) return json({ error: 'Sign in required' }, 401);
  if (!isMicrosoftConfigured()) return json({ error: 'OneDrive / SharePoint sync is not configured on this server' }, 503);
  return json({ authorizeUrl: await createAuthorizeUrl(db, uid, microsoftRedirectUri(req)) });
}
