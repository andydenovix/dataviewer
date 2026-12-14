// OneDrive / SharePoint folder sync through Microsoft Graph.
//
// Access model: delegated. Each user signs in with their own Microsoft
// account (work/school or personal) and consents to read-only file access
// (Files.Read.All). Data Vault stores an encrypted refresh token per user in
// msConnections/{uid} (server-only) and syncs with the user's own
// permissions, so a user can only ever connect folders they can open
// themselves. That is also why no folder verification step is needed, unlike
// Google Drive's shared service account.
//
// Configuration (Microsoft Entra app registration, "Accounts in any
// organizational directory and personal Microsoft accounts"):
//   MS_CLIENT_ID, MS_CLIENT_SECRET    from the app registration
//   MS_REDIRECT_URI                   optional; defaults to <site>/api/microsoft/callback
// plus FOLDER_SYNC_SECRET, which derives the token-encryption key.
import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { FolderAccessError, type FolderProvider, type RemoteFile } from './folderProvider';
import { decryptSecret, encryptSecret, isSyncConfigured } from './syncSecret';
import type { DriveSource } from '@/types';

// Local testing only (ignored in production builds): a fake login + Graph server.
const EMULATOR = process.env.NODE_ENV !== 'production' ? process.env.MS_EMULATOR_URL : undefined;
const LOGIN_BASE = EMULATOR ? `${EMULATOR}/login` : 'https://login.microsoftonline.com/common/oauth2/v2.0';
const GRAPH_BASE = EMULATOR ? `${EMULATOR}/graph` : 'https://graph.microsoft.com/v1.0';

export const MS_SCOPES = 'openid profile offline_access User.Read Files.Read.All';
const STATE_TTL_MS = 10 * 60_000;
const TOKEN_EARLY_REFRESH_MS = 2 * 60_000;

const clean = (val: string | undefined) => val?.replace(/^['"]|['"]$/g, '').trim() || undefined;

function msConfig() {
  const clientId = clean(process.env.MS_CLIENT_ID);
  const clientSecret = clean(process.env.MS_CLIENT_SECRET);
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export const isMicrosoftConfigured = () => !!msConfig() && isSyncConfigured();

export function microsoftRedirectUri(req: Request): string {
  return clean(process.env.MS_REDIRECT_URI) ?? `${new URL(req.url).origin}/api/microsoft/callback`;
}

/** Microsoft's sign-in service refused; `code` is its OAuth error code. */
export class MicrosoftAuthError extends Error {
  constructor(public code: string, description: string) {
    super(description);
  }
}

const b64url = (buf: Buffer) => buf.toString('base64url');

// ─── OAuth ─────────────────────────────────────────────────────────────────────

/** Starts sign-in: stores a one-time state with a PKCE verifier and returns Microsoft's sign-in URL. */
export async function createAuthorizeUrl(db: Firestore, uid: string, redirectUri: string): Promise<string> {
  const cfg = msConfig();
  if (!cfg) throw new Error('Microsoft sign-in is not configured');
  const state = b64url(randomBytes(24));
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash('sha256').update(verifier).digest());

  await db.collection('oauthStates').doc(state).set({
    provider: 'microsoft',
    uid,
    codeVerifier: verifier,
    redirectUri,
    expiresAt: Timestamp.fromMillis(Date.now() + STATE_TTL_MS),
  });

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    response_mode: 'query',
    scope: MS_SCOPES,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return `${LOGIN_BASE}/authorize?${params}`;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  id_token?: string;
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const cfg = msConfig();
  if (!cfg) throw new Error('Microsoft sign-in is not configured');
  const res = await fetch(`${LOGIN_BASE}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: MS_SCOPES, ...params }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new MicrosoftAuthError(body.error ?? `http_${res.status}`, body.error_description ?? 'Token request failed');
  }
  return body as TokenResponse;
}

/** Claims from the ID token Microsoft just returned to us over TLS (not re-verified). */
function idTokenClaims(idToken: string | undefined): Record<string, string> {
  try {
    return JSON.parse(Buffer.from(idToken!.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return {};
  }
}

async function saveTokens(db: Firestore, uid: string, tokens: TokenResponse, extra: Record<string, unknown> = {}) {
  await db.collection('msConnections').doc(uid).set({
    ...(tokens.refresh_token ? { refreshToken: encryptSecret(tokens.refresh_token) } : {}),
    accessToken: encryptSecret(tokens.access_token),
    accessTokenExpiresAt: Timestamp.fromMillis(Date.now() + tokens.expires_in * 1000),
    needsReconnect: false,
    ...extra,
  }, { merge: true });
}

/**
 * Finishes sign-in: consumes the one-time state, exchanges the code and
 * stores the connection. Returns the Data Vault user it belongs to.
 */
export async function completeAuthorization(db: Firestore, state: string, code: string): Promise<{ uid: string }> {
  const stateRef = db.collection('oauthStates').doc(state);
  const saved = await db.runTransaction(async tx => {
    const snap = await tx.get(stateRef);
    if (!snap.exists) return null;
    tx.delete(stateRef); // one use only
    return snap.data() as { uid: string; codeVerifier: string; redirectUri: string; expiresAt: Timestamp };
  });
  if (!saved || saved.expiresAt.toMillis() < Date.now()) {
    throw new MicrosoftAuthError('invalid_state', 'This sign-in link has expired. Please try connecting again.');
  }

  const tokens = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: saved.redirectUri,
    code_verifier: saved.codeVerifier,
  });
  if (!tokens.refresh_token) {
    throw new MicrosoftAuthError('no_refresh_token', 'Microsoft did not grant offline access, so background sync is not possible.');
  }
  const claims = idTokenClaims(tokens.id_token);
  await saveTokens(db, saved.uid, tokens, {
    accountName: claims.name ?? null,
    accountEmail: claims.preferred_username ?? claims.email ?? null,
    tenantId: claims.tid ?? null,
    connectedAt: FieldValue.serverTimestamp(),
  });
  return { uid: saved.uid };
}

export interface MicrosoftAccount { name: string | null; email: string | null; needsReconnect: boolean }

export async function getMicrosoftAccount(db: Firestore, uid: string): Promise<MicrosoftAccount | null> {
  const snap = await db.collection('msConnections').doc(uid).get();
  if (!snap.exists) return null;
  return { name: snap.get('accountName') ?? null, email: snap.get('accountEmail') ?? null, needsReconnect: !!snap.get('needsReconnect') };
}

export const disconnectMicrosoft = (db: Firestore, uid: string) => db.collection('msConnections').doc(uid).delete();

const RECONNECT = 'Reconnect your Microsoft account in Data Vault (Cloud folders → OneDrive / SharePoint) to resume.';

async function accessTokenFor(db: Firestore, uid: string, forceRefresh = false): Promise<string> {
  const ref = db.collection('msConnections').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new FolderAccessError(`Your Microsoft account is no longer connected. ${RECONNECT}`);
  if (snap.get('needsReconnect')) throw new FolderAccessError(`Your Microsoft sign-in has expired or was revoked. ${RECONNECT}`);

  const expires = (snap.get('accessTokenExpiresAt') as Timestamp | undefined)?.toMillis() ?? 0;
  if (!forceRefresh && expires - TOKEN_EARLY_REFRESH_MS > Date.now()) {
    return decryptSecret(snap.get('accessToken'));
  }

  try {
    const tokens = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decryptSecret(snap.get('refreshToken')) });
    await saveTokens(db, uid, tokens); // Microsoft may rotate the refresh token
    return tokens.access_token;
  } catch (err) {
    if (err instanceof MicrosoftAuthError && err.code === 'invalid_grant') {
      await ref.update({ needsReconnect: true });
      throw new FolderAccessError(`Your Microsoft sign-in has expired or was revoked. ${RECONNECT}`);
    }
    throw err;
  }
}

// ─── Graph ─────────────────────────────────────────────────────────────────────

/** Graph said the item is gone or not accessible to this user. */
class GraphNoAccessError extends Error {}

async function graphFetch(db: Firestore, uid: string, pathOrUrl: string): Promise<Response> {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${GRAPH_BASE}${pathOrUrl}`;
  // nextLink URLs come from Graph itself; never send the token anywhere else.
  if (!url.startsWith(GRAPH_BASE)) throw new Error('Refusing to call a non-Graph URL');

  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await accessTokenFor(db, uid, attempt > 0);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401 && attempt === 0) continue; // token revoked early: refresh once
    if (res.status === 403 || res.status === 404) throw new GraphNoAccessError(`Graph ${res.status}`);
    if (!res.ok) throw new Error(`Microsoft Graph ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res;
  }
  throw new FolderAccessError(`Microsoft rejected Data Vault's sign-in. ${RECONNECT}`);
}

/** Graph's encoding for /shares/{id}: "u!" + unpadded base64url of the link. */
const shareId = (link: string) => 'u!' + Buffer.from(link, 'utf8').toString('base64url');

export interface ResolvedFolder { driveId: string; itemId: string; name: string; webUrl: string | null }

export class NotAFolderError extends Error {}
export class LinkNotAccessibleError extends Error {}

/** Turns a OneDrive/SharePoint sharing link into the folder it points to, using the user's own access. */
export async function resolveFolderLink(db: Firestore, uid: string, link: string): Promise<ResolvedFolder> {
  let item: { id?: string; name?: string; folder?: unknown; webUrl?: string; parentReference?: { driveId?: string } };
  try {
    const res = await graphFetch(db, uid, `/shares/${shareId(link)}/driveItem?$select=id,name,folder,webUrl,parentReference`);
    item = await res.json();
  } catch (err) {
    if (err instanceof GraphNoAccessError) throw new LinkNotAccessibleError('Not found or no access');
    throw err;
  }
  if (!item.folder) throw new NotAFolderError('That link is to a file, not a folder');
  const driveId = item.parentReference?.driveId;
  if (!item.id || !driveId) throw new Error('Graph returned an incomplete item');
  return { driveId, itemId: item.id, name: item.name ?? 'Folder', webUrl: item.webUrl ?? null };
}

/** Document ID for a Microsoft folder: stable, Firestore-safe, one per folder. */
export const microsoftSourceId = (driveId: string, itemId: string) =>
  'ms_' + createHash('sha256').update(`${driveId}:${itemId}`).digest('hex').slice(0, 40);

// ─── Sync engine adapter ───────────────────────────────────────────────────────

interface GraphItem {
  id: string;
  name: string;
  size?: number;
  cTag?: string;
  lastModifiedDateTime: string;
  file?: { hashes?: { quickXorHash?: string; sha1Hash?: string; sha256Hash?: string } };
}

export async function microsoftFolderProvider(db: Firestore, source: DriveSource): Promise<FolderProvider> {
  const { userId, msDriveId, folderId } = source;
  const account = (await getMicrosoftAccount(db, userId))?.email;
  const lostAccess = () => new FolderAccessError(
    `Data Vault can no longer open this folder${account ? ` as ${account}` : ''}. Check that it still exists and that the account can open it.`,
  );
  const itemPath = (itemId: string) => `/drives/${encodeURIComponent(msDriveId ?? '')}/items/${encodeURIComponent(itemId)}`;

  return {
    async listFiles(): Promise<RemoteFile[]> {
      const files: RemoteFile[] = [];
      let next: string | undefined = `${itemPath(folderId)}/children?$select=id,name,size,file,cTag,lastModifiedDateTime&$top=200`;
      try {
        while (next && files.length < 5000) {
          const page: { value?: GraphItem[]; '@odata.nextLink'?: string } = await (await graphFetch(db, userId, next)).json();
          for (const it of page.value ?? []) {
            if (!it.file) continue; // subfolders, OneNote notebooks, etc.
            const h = it.file.hashes;
            files.push({
              id: it.id,
              name: it.name,
              fingerprint: h?.quickXorHash ?? h?.sha256Hash ?? h?.sha1Hash ?? it.cTag ?? `${it.lastModifiedDateTime}:${it.size ?? ''}`,
              size: it.size,
              modifiedTime: it.lastModifiedDateTime,
            });
          }
          next = page['@odata.nextLink'];
        }
      } catch (err) {
        if (err instanceof GraphNoAccessError) throw lostAccess();
        throw err;
      }
      return files;
    },
    async download(file: RemoteFile) {
      try {
        // Graph answers with a redirect to a short-lived pre-authenticated URL;
        // fetch follows it and drops the Authorization header cross-origin.
        const res = await graphFetch(db, userId, `${itemPath(file.id)}/content`);
        return new Uint8Array(await res.arrayBuffer());
      } catch (err) {
        if (err instanceof GraphNoAccessError) throw lostAccess();
        throw err;
      }
    },
  };
}
