// POST /api/drive/sources — connect a Google Drive folder (signed-in users).
//
//   { action: "prepare", folder }  → checks Data Vault can see the folder and
//                                     returns its name and a verification code
//   { action: "connect", folder, labId?, protocolId?, timeZone? }
//                                  → requires a file whose name contains the
//                                     code to exist in the folder, then creates
//                                     driveSources/{folderId} and runs a first sync
//
// Why the code: every user shares folders with the same service account, so
// being able to see a folder proves nothing about who connected it. Adding a
// file to the folder proves the user controls it, and the code is bound to
// this user and folder. Each folder can be connected by one account only.
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { verifyUserRequest } from '@/lib/firebaseAdmin';
import { adminDbOr503, json } from '@/lib/server/routeHelpers';
import { resolveSharing } from '@/lib/server/ingestCore';
import { DriveAccessError, driveConfigStatus, folderHasFileNamed, getFolder, parseFolderId, verificationCode } from '@/lib/server/googleDrive';
import { syncSource } from '@/lib/server/folderSync';
import { FolderSyncNotConfiguredError } from '@/lib/server/syncSecret';
import { isValidTimeZone } from '@/lib/sampleBuilder';

export const runtime = 'nodejs';

const FIRST_SYNC_BUDGET_MS = 7_000;

async function checkFolder(db: Firestore, uid: string, folderInput: unknown) {
  const folderId = typeof folderInput === 'string' ? parseFolderId(folderInput) : null;
  if (!folderId) return json({ error: 'That doesn\'t look like a Google Drive folder link.' }, 400);

  let folder: { id: string; name: string };
  try {
    folder = await getFolder(folderId);
  } catch (err) {
    if (err instanceof DriveAccessError) {
      const { serviceAccountEmail } = driveConfigStatus();
      return json({ error: `Data Vault can't see that folder yet. Share it with ${serviceAccountEmail} (Viewer is enough), then try again.` }, 404);
    }
    throw err;
  }

  const existing = await db.collection('driveSources').doc(folder.id).get();
  if (existing.exists) {
    return json({
      error: existing.get('userId') === uid
        ? 'You have already connected this folder.'
        : 'This folder is already connected to another Data Vault account.',
    }, 409);
  }
  return folder;
}

export async function POST(req: Request) {
  const db = adminDbOr503();
  if (db instanceof Response) return db;
  const uid = await verifyUserRequest(req);
  if (!uid) return json({ error: 'Sign in required' }, 401);
  if (!driveConfigStatus().configured) return json({ error: 'Google Drive sync is not configured on this server' }, 503);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }

  try {
    const folder = await checkFolder(db, uid, body.folder);
    if (folder instanceof Response) return folder;
    const code = verificationCode(uid, folder.id);

    if (body.action === 'prepare') {
      return json({ folderId: folder.id, folderName: folder.name, verificationCode: code });
    }
    if (body.action !== 'connect') return json({ error: 'action must be "prepare" or "connect"' }, 400);

    if (!(await folderHasFileNamed(folder.id, code))) {
      return json({ error: `No file named "${code}" found in "${folder.name}" yet. Drive can take a few seconds to show new files; try again shortly.` }, 403);
    }

    const labId = typeof body.labId === 'string' && body.labId ? body.labId : null;
    const protocolId = typeof body.protocolId === 'string' && body.protocolId ? body.protocolId : null;
    const sharing = await resolveSharing(db, uid, labId, protocolId);
    if (labId && !sharing.shareWithLabId) return json({ error: 'You are not a member of that lab.' }, 400);
    if (protocolId && !sharing.protocol) return json({ error: 'That protocol was not found.' }, 400);

    try {
      await db.collection('driveSources').doc(folder.id).create({
        provider: 'google',
        userId: uid,
        folderId: folder.id,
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
      if ((err as { code?: number })?.code === 6) return json({ error: 'This folder was just connected by another request.' }, 409);
      throw err;
    }

    const firstSync = await syncSource(db, folder.id, Date.now() + FIRST_SYNC_BUDGET_MS);
    return json({ sourceId: folder.id, folderName: folder.name, firstSync }, 201);
  } catch (err) {
    if (err instanceof FolderSyncNotConfiguredError) return json({ error: 'Google Drive sync is not configured on this server' }, 503);
    console.error('Connecting Drive folder failed:', err);
    return json({ error: (err as Error).message?.startsWith('The Google Drive API') ? (err as Error).message : 'Could not connect the folder. Try again later.' }, 500);
  }
}
