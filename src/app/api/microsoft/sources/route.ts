// POST /api/microsoft/sources — connect a OneDrive / SharePoint folder.
//   { link, labId?, protocolId?, timeZone? }
// `link` is the folder's sharing link (Share → Copy link). It is resolved
// with the user's own Microsoft sign-in, so users can only connect folders
// they can open themselves. Each folder can be connected by one Data Vault
// account only. Runs a first sync before returning.
import { FieldValue } from 'firebase-admin/firestore';
import { verifyUserRequest } from '@/lib/firebaseAdmin';
import { adminDbOr503, json } from '@/lib/server/routeHelpers';
import { resolveSharing } from '@/lib/server/ingestCore';
import { syncSource } from '@/lib/server/folderSync';
import { FolderAccessError } from '@/lib/server/folderProvider';
import {
  LinkNotAccessibleError, NotAFolderError, getMicrosoftAccount, isMicrosoftConfigured,
  microsoftSourceId, resolveFolderLink,
} from '@/lib/server/microsoftGraph';
import { isValidTimeZone } from '@/lib/sampleBuilder';

export const runtime = 'nodejs';

const FIRST_SYNC_BUDGET_MS = 7_000;

export async function POST(req: Request) {
  const db = adminDbOr503();
  if (db instanceof Response) return db;
  const uid = await verifyUserRequest(req);
  if (!uid) return json({ error: 'Sign in required' }, 401);
  if (!isMicrosoftConfigured()) return json({ error: 'OneDrive / SharePoint sync is not configured on this server' }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }

  const link = typeof body.link === 'string' ? body.link.trim() : '';
  let url: URL | null = null;
  try { url = new URL(link); } catch { /* handled below */ }
  if (!url || url.protocol !== 'https:') {
    return json({ error: 'Paste the folder\'s sharing link: in OneDrive or SharePoint, choose Share → Copy link.' }, 400);
  }

  const account = await getMicrosoftAccount(db, uid);
  if (!account || account.needsReconnect) return json({ error: 'Connect your Microsoft account first.' }, 409);

  try {
    let folder;
    try {
      folder = await resolveFolderLink(db, uid, link);
    } catch (err) {
      if (err instanceof NotAFolderError) return json({ error: 'That link is to a file. Share the folder instead, then copy its link.' }, 400);
      if (err instanceof LinkNotAccessibleError) {
        return json({ error: `${account.email ?? 'Your Microsoft account'} can't open that link. Check you are signed in with the right account and have access to the folder.` }, 404);
      }
      throw err;
    }

    const labId = typeof body.labId === 'string' && body.labId ? body.labId : null;
    const protocolId = typeof body.protocolId === 'string' && body.protocolId ? body.protocolId : null;
    const sharing = await resolveSharing(db, uid, labId, protocolId);
    if (labId && !sharing.shareWithLabId) return json({ error: 'You are not a member of that lab.' }, 400);
    if (protocolId && !sharing.protocol) return json({ error: 'That protocol was not found.' }, 400);

    const sourceId = microsoftSourceId(folder.driveId, folder.itemId);
    try {
      await db.collection('driveSources').doc(sourceId).create({
        provider: 'microsoft',
        userId: uid,
        folderId: folder.itemId,
        msDriveId: folder.driveId,
        webUrl: folder.webUrl,
        folderName: folder.name,
        labId,
        protocolId,
        timeZone: isValidTimeZone(body.timeZone) ? body.timeZone : null,
        createdAt: FieldValue.serverTimestamp(),
        lastSyncAt: null, // null sorts first, so the scheduler picks new folders up immediately
        lastSuccessAt: null,
        lastError: null,
        lastFileErrors: [],
        lastImportedCount: 0,
        totalImported: 0,
        leaseUntil: null,
      });
    } catch (err) {
      if ((err as { code?: number })?.code === 6) {
        const existing = await db.collection('driveSources').doc(sourceId).get();
        return json({
          error: existing.get('userId') === uid
            ? 'You have already connected this folder.'
            : 'This folder is already connected to another Data Vault account.',
        }, 409);
      }
      throw err;
    }

    const firstSync = await syncSource(db, sourceId, Date.now() + FIRST_SYNC_BUDGET_MS);
    return json({ sourceId, folderName: folder.name, firstSync }, 201);
  } catch (err) {
    if (err instanceof FolderAccessError) return json({ error: err.message }, 409);
    console.error('Connecting Microsoft folder failed:', err);
    return json({ error: 'Could not connect the folder. Try again later.' }, 500);
  }
}
