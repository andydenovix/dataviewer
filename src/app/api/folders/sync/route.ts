// POST /api/folders/sync — cloud folders (Google Drive and OneDrive/SharePoint)
//
//   Scheduler:  Authorization: Bearer <FOLDER_SYNC_SECRET>
//               Syncs the least recently synced folders until the time budget runs out.
//               Called every 5 minutes by netlify/functions/folder-sync.mts.
//   User:       Authorization: Bearer <Firebase ID token>, body { "sourceId": "<folderId>" }
//               "Sync now" for one folder the user owns.
import { verifyUserRequest } from '@/lib/firebaseAdmin';
import { adminDbOr503, json } from '@/lib/server/routeHelpers';
import { syncDueSources, syncSource } from '@/lib/server/folderSync';
import { FolderSyncNotConfiguredError, isSchedulerRequest } from '@/lib/server/syncSecret';

export const runtime = 'nodejs';

// Stay well inside serverless timeouts (Netlify: 10 s by default). Files that
// don't fit are picked up by the next run.
const BUDGET_MS = 8_000;
const MANUAL_MIN_INTERVAL_MS = 15_000;

export async function POST(req: Request) {
  const started = Date.now();
  const db = adminDbOr503();
  if (db instanceof Response) return db;

  try {
    if (isSchedulerRequest(req)) {
      const results = await syncDueSources(db, started + BUDGET_MS);
      const imported = results.reduce((n, r) => n + r.imported, 0);
      return json({ synced: results.length, imported, results });
    }
  } catch (err) {
    if (err instanceof FolderSyncNotConfiguredError) return json({ error: 'Folder sync is not configured on this server' }, 503);
    throw err;
  }

  const uid = await verifyUserRequest(req);
  if (!uid) return json({ error: 'Unauthorized' }, 401);

  let sourceId: unknown;
  try {
    sourceId = (await req.json())?.sourceId;
  } catch {
    return json({ error: 'Body must be { "sourceId": "..." }' }, 400);
  }
  if (typeof sourceId !== 'string' || !sourceId) return json({ error: 'sourceId is required' }, 400);

  const snap = await db.collection('driveSources').doc(sourceId).get();
  if (!snap.exists || snap.get('userId') !== uid) return json({ error: 'Folder not found' }, 404);

  const last = snap.get('lastSyncAt')?.toMillis?.() ?? 0;
  if (Date.now() - last < MANUAL_MIN_INTERVAL_MS) {
    return json({ error: 'This folder synced a moment ago; try again in a few seconds.' }, 429);
  }

  const result = await syncSource(db, sourceId, started + BUDGET_MS);
  return json(result, result.status === 'failed' ? 502 : 200);
}
