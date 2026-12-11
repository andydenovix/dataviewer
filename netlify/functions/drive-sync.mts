// Netlify scheduled function: triggers Google Drive folder sync every 5 minutes.
// The sync itself runs in the Next.js route /api/drive/sync; this only calls it
// with the shared secret. Any other scheduler (Cloud Scheduler, cron) can do
// the same POST instead.
//
// Needs DRIVE_SYNC_SECRET in the site's environment. URL is set by Netlify.

export default async function driveSync(): Promise<Response> {
  const siteUrl = process.env.URL;
  const secret = process.env.DRIVE_SYNC_SECRET;
  if (!siteUrl || !secret) {
    console.error('drive-sync: URL or DRIVE_SYNC_SECRET is not set');
    return new Response('not configured', { status: 500 });
  }

  const res = await fetch(`${siteUrl}/api/drive/sync`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}` },
  });
  const body = await res.text();
  if (!res.ok) console.error(`drive-sync: ${res.status} ${body.slice(0, 500)}`);
  else console.log(`drive-sync: ${body.slice(0, 200)}`);
  return new Response(null, { status: 204 });
}

export const config = { schedule: '*/5 * * * *' };
