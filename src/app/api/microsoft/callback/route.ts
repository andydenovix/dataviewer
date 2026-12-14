// GET /api/microsoft/callback — Microsoft redirects here after sign-in. The
// user is identified by the one-time `state` created in /api/microsoft/connect
// (this is a top-level browser navigation, so there is no Firebase token).
// Always redirects back to the app with the outcome in the query string.
import { adminDbOr503 } from '@/lib/server/routeHelpers';
import { MicrosoftAuthError, completeAuthorization } from '@/lib/server/microsoftGraph';

export const runtime = 'nodejs';

const back = (req: Request, params: Record<string, string>) => {
  const url = new URL('/', req.url);
  url.searchParams.set('autoImport', 'microsoft');
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return Response.redirect(url, 303);
};

/** Short, user-facing explanations for Microsoft's common sign-in refusals. */
function explain(code: string, description: string): string {
  if (/AADSTS65001|AADSTS90094|consent|admin/i.test(`${code} ${description}`)) {
    return 'Your organisation requires an administrator to approve Data Vault before you can connect. Ask your IT team to grant consent, then try again.';
  }
  if (code === 'access_denied') return 'Microsoft sign-in was cancelled, or access was not granted.';
  if (code === 'invalid_state') return description;
  return 'Microsoft sign-in did not complete. Please try again.';
}

export async function GET(req: Request) {
  const db = adminDbOr503();
  if (db instanceof Response) return back(req, { msError: 'Automatic import is not configured on this server.' });

  const q = new URL(req.url).searchParams;
  const error = q.get('error');
  if (error) {
    console.warn('Microsoft sign-in refused:', error, q.get('error_description')?.slice(0, 300));
    return back(req, { msError: explain(error, q.get('error_description') ?? '') });
  }
  const state = q.get('state');
  const code = q.get('code');
  if (!state || !code) return back(req, { msError: 'Microsoft sign-in did not complete. Please try again.' });

  try {
    await completeAuthorization(db, state, code);
    return back(req, { msConnected: '1' });
  } catch (err) {
    if (err instanceof MicrosoftAuthError) {
      console.warn('Microsoft token exchange failed:', err.code, err.message.slice(0, 300));
      return back(req, { msError: explain(err.code, err.message) });
    }
    console.error('Microsoft sign-in failed:', err);
    return back(req, { msError: 'Microsoft sign-in did not complete. Please try again.' });
  }
}
