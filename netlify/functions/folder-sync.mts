// Netlify scheduled function: triggers cloud-folder sync (Google Drive and
// OneDrive/SharePoint) every 5 minutes. The sync itself runs in the Next.js
// route /api/folders/sync; this only calls it
// with the shared secret. Any other scheduler (Cloud Scheduler, cron) can do
// the same POST instead.
//
// Needs FOLDER_SYNC_SECRET in the site's environment. URL is set by Netlify.

export default async function folderSync(): Promise<Response> {
  const siteUrl = process.env.URL;
  const secret = process.env.FOLDER_SYNC_SECRET;
  if (!siteUrl || !secret) {
    console.error('folder-sync: URL or FOLDER_SYNC_SECRET is not set');
    return new Response('not configured', { status: 500 });
  }

  const res = await fetch(`${siteUrl}/api/folders/sync`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}` },
  });
  const body = await res.text();
  if (!res.ok) console.error(`folder-sync: ${res.status} ${body.slice(0, 500)}`);
  else console.log(`folder-sync: ${body.slice(0, 200)}`);
  return new Response(null, { status: 204 });
}

export const config = { schedule: '*/5 * * * *' };
