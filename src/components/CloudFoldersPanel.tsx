"use client";

// Cloud folders: connect Google Drive or OneDrive / SharePoint folders whose
// instrument exports Data Vault imports automatically every few minutes.

import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft, BookOpen, Cloud, RefreshCw, Unlink, ExternalLink, Copy, Check,
  AlertTriangle, CircleCheck, LoaderCircle, LogOut,
} from 'lucide-react';
import { BRAND_COLOR } from '@/lib/constants';
import { DriveSource, FolderProviderId, Protocol } from '@/types';
import { Lab } from './labService';
import { DriveSetupGuide } from './DriveSetupGuide';
import {
  connectDriveFolder, connectMicrosoftFolder, disconnectDriveSource, disconnectMicrosoftAccount,
  getDriveConfig, getMicrosoftStatus, prepareDriveFolder, startMicrosoftSignIn, subscribeToDriveSources,
  syncDriveSourceNow, type DriveConfig, type MicrosoftStatus, type PreparedFolder, type SyncSummary,
} from '@/lib/cloudFolderService';

export const PROVIDER_LABEL: Record<FolderProviderId, string> = {
  google: 'Google Drive',
  microsoft: 'OneDrive / SharePoint',
};

interface Props {
  user: User;
  labs: Lab[];
  protocols: Protocol[];
  onClose: () => void;
  initialProvider?: FolderProviderId;
  /** Outcome of a Microsoft sign-in redirect, if the panel opened because of one. */
  microsoftResult?: { connected?: boolean; error?: string } | null;
}

// ─── Small pieces ──────────────────────────────────────────────────────────────

const toDate = (t: unknown): Date | null => {
  if (!t) return null;
  if (t instanceof Date) return t;
  const maybe = t as { toDate?: () => Date };
  return typeof maybe.toDate === 'function' ? maybe.toDate() : null;
};

const ago = (t: unknown) => {
  const d = toDate(t);
  if (!d) return 'never';
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  return hrs < 24 ? `${hrs} h ago` : d.toLocaleDateString();
};

function CopyText({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex items-center gap-2 max-w-full">
      <code className="min-w-0 truncate px-2 py-1 rounded bg-white border border-slate-200 font-mono text-xs">{text}</code>
      <button
        type="button"
        onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
        className="shrink-0 p-1.5 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-500"
        title="Copy"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </span>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-4">
      <div className="shrink-0 w-7 h-7 rounded-full text-white text-xs font-black flex items-center justify-center" style={{ backgroundColor: BRAND_COLOR }}>{n}</div>
      <div className="flex-1 min-w-0 pb-6">
        <p className="text-sm font-bold text-slate-800 mb-2">{title}</p>
        {children}
      </div>
    </div>
  );
}

function PrimaryButton({ busy, disabled, onClick, children }: { busy?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled || busy}
      className="shrink-0 px-4 py-2 rounded-lg text-sm font-bold text-white disabled:opacity-50 flex items-center justify-center gap-2"
      style={{ backgroundColor: BRAND_COLOR }}
    >
      {busy && <LoaderCircle className="h-4 w-4 animate-spin" />} {children}
    </button>
  );
}

function LabProtocolPicker({ labs, protocols, labId, protocolId, onLab, onProtocol }: {
  labs: Lab[]; protocols: Protocol[]; labId: string; protocolId: string;
  onLab: (v: string) => void; onProtocol: (v: string) => void;
}) {
  return (
    <>
      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">Share imports with lab</label>
        <select value={labId} onChange={e => onLab(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm bg-white outline-none">
          <option value="">Don&apos;t share (private)</option>
          {labs.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </div>
      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">Apply protocol</label>
        <select value={protocolId} onChange={e => onProtocol(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm bg-white outline-none">
          <option value="">No protocol</option>
          {protocols.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
    </>
  );
}

function Message({ error, success }: { error?: string | null; success?: string | null }) {
  if (error) return <p className="text-sm text-red-600 ml-11">{error}</p>;
  if (success) {
    return (
      <p className="ml-11 text-sm text-green-700 flex items-start gap-2">
        <CircleCheck className="h-4 w-4 shrink-0 mt-0.5" /> {success}
      </p>
    );
  }
  return null;
}

const firstSyncText = (folderName: string, s: SyncSummary) =>
  `Connected "${folderName}". ` +
  (s.status === 'failed'
    ? `The first sync hit a problem: ${s.error}`
    : `First sync imported ${s.imported} sample${s.imported === 1 ? '' : 's'}` +
      (s.more ? '; the rest will follow over the next few minutes.' : '.'));

function SetupGuide({ provider, serviceAccountEmail, open }: { provider: FolderProviderId; serviceAccountEmail: string | null; open: boolean }) {
  return (
    <details open={open} className="group rounded-xl border border-slate-200">
      <summary className="cursor-pointer list-none px-4 py-3 flex items-center gap-2 text-sm font-bold text-slate-700">
        <BookOpen className="h-4 w-4" style={{ color: BRAND_COLOR }} />
        Set up your DeNovix instrument to save to {PROVIDER_LABEL[provider]}
        <span className="ml-auto text-xs font-semibold text-slate-400 group-open:hidden">Show steps</span>
        <span className="ml-auto text-xs font-semibold text-slate-400 hidden group-open:inline">Hide</span>
      </summary>
      <div className="px-5 pb-5 pt-1 border-t border-slate-100">
        <DriveSetupGuide provider={provider} serviceAccountEmail={serviceAccountEmail} />
      </div>
    </details>
  );
}

// ─── Google Drive ──────────────────────────────────────────────────────────────

function GoogleConnect({ user, labs, protocols, guideOpen }: { user: User; labs: Lab[]; protocols: Protocol[]; guideOpen: boolean }) {
  const [config, setConfig] = useState<DriveConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [folderInput, setFolderInput] = useState('');
  const [prepared, setPrepared] = useState<PreparedFolder | null>(null);
  const [labId, setLabId] = useState('');
  const [protocolId, setProtocolId] = useState('');
  const [busy, setBusy] = useState<'prepare' | 'connect' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    getDriveConfig(user).then(setConfig).catch(e => setConfigError(e.message));
  }, [user]);

  const handlePrepare = async () => {
    setBusy('prepare'); setError(null); setSuccess(null);
    try {
      setPrepared(await prepareDriveFolder(user, folderInput));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const handleConnect = async () => {
    if (!prepared) return;
    setBusy('connect'); setError(null);
    try {
      const res = await connectDriveFolder(user, { folder: prepared.folderId, labId, protocolId });
      setSuccess(firstSyncText(res.folderName, res.firstSync) + ' You can delete the verification file now.');
      setPrepared(null); setFolderInput(''); setLabId(''); setProtocolId('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (configError) return <p className="text-sm text-red-600">{configError}</p>;
  if (!config) return <p className="text-sm text-slate-400">Loading…</p>;
  if (!config.configured) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
        Google Drive sync isn&apos;t set up on this server yet. Ask your Data Vault administrator to configure it.
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <SetupGuide provider="google" serviceAccountEmail={config.serviceAccountEmail} open={guideOpen} />
      <section>
        <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-5">Connect a Google Drive folder</label>

        <Step n={1} title="Share the folder with Data Vault">
          <p className="text-sm text-slate-500 mb-2">In Google Drive, share the folder your instrument exports to with this address. <b>Viewer</b> access is enough; Data Vault never changes your files.</p>
          {config.serviceAccountEmail && <CopyText text={config.serviceAccountEmail} />}
        </Step>

        <Step n={2} title="Paste the folder link">
          <div className="flex gap-2">
            <input
              type="text"
              value={folderInput}
              onChange={e => { setFolderInput(e.target.value); setPrepared(null); }}
              placeholder="https://drive.google.com/drive/folders/…"
              className="flex-1 min-w-0 px-3 py-2 border rounded-lg text-sm outline-none focus:ring-2"
            />
            <PrimaryButton onClick={handlePrepare} disabled={!folderInput.trim() || busy !== null} busy={busy === 'prepare'}>Check folder</PrimaryButton>
          </div>
        </Step>

        {prepared && (
          <Step n={3} title={`Prove you control "${prepared.folderName}"`}>
            <p className="text-sm text-slate-500 mb-2">
              Create a file in that folder whose name is the code below. For example, choose <i>New → Google Docs</i> and rename it, or save an empty text file into the synced folder on your computer. You can delete it once connected.
            </p>
            <CopyText text={prepared.verificationCode} />
            <div className="grid sm:grid-cols-3 gap-3 mt-5">
              <LabProtocolPicker labs={labs} protocols={protocols} labId={labId} protocolId={protocolId} onLab={setLabId} onProtocol={setProtocolId} />
              <div className="flex items-end">
                <PrimaryButton onClick={handleConnect} disabled={busy !== null} busy={busy === 'connect'}>Connect</PrimaryButton>
              </div>
            </div>
          </Step>
        )}
        <Message error={error} success={success} />
      </section>
    </div>
  );
}

// ─── OneDrive / SharePoint ─────────────────────────────────────────────────────

function MicrosoftConnect({ user, labs, protocols, guideOpen, initialResult }: {
  user: User; labs: Lab[]; protocols: Protocol[]; guideOpen: boolean;
  initialResult?: { connected?: boolean; error?: string } | null;
}) {
  const [status, setStatus] = useState<MicrosoftStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [labId, setLabId] = useState('');
  const [protocolId, setProtocolId] = useState('');
  const [busy, setBusy] = useState<'signin' | 'connect' | 'signout' | null>(null);
  const [error, setError] = useState<string | null>(initialResult?.error ?? null);
  const [success, setSuccess] = useState<string | null>(initialResult?.connected ? 'Microsoft account connected.' : null);

  const refresh = () => getMicrosoftStatus(user).then(setStatus).catch(e => setStatusError(e.message));
  useEffect(() => { refresh(); }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSignIn = async () => {
    setBusy('signin'); setError(null);
    try {
      await startMicrosoftSignIn(user); // navigates away
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const handleSignOut = async () => {
    if (!window.confirm('Disconnect your Microsoft account? Connected OneDrive / SharePoint folders stop syncing until you reconnect. Imported samples are kept.')) return;
    setBusy('signout');
    try {
      await disconnectMicrosoftAccount(user);
      setSuccess(null);
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const handleConnect = async () => {
    setBusy('connect'); setError(null); setSuccess(null);
    try {
      const res = await connectMicrosoftFolder(user, { link, labId, protocolId });
      setSuccess(firstSyncText(res.folderName, res.firstSync));
      setLink(''); setLabId(''); setProtocolId('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (statusError) return <p className="text-sm text-red-600">{statusError}</p>;
  if (!status) return <p className="text-sm text-slate-400">Loading…</p>;
  if (!status.configured) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
        OneDrive / SharePoint sync isn&apos;t set up on this server yet. Ask your Data Vault administrator to configure it.
      </div>
    );
  }

  const account = status.account;
  const signedIn = !!account && !account.needsReconnect;

  return (
    <div className="space-y-8">
      <SetupGuide provider="microsoft" serviceAccountEmail={null} open={guideOpen} />
      <section>
        <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-5">Connect a OneDrive / SharePoint folder</label>

        <Step n={1} title="Connect your Microsoft account">
          {signedIn ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-slate-600 flex items-center gap-2">
                <CircleCheck className="h-4 w-4 text-green-600" />
                Connected as <b>{account.email ?? account.name}</b>
              </p>
              <button onClick={handleSignOut} disabled={busy !== null} className="text-xs font-semibold text-slate-500 hover:text-slate-700 inline-flex items-center gap-1">
                <LogOut className="h-3.5 w-3.5" /> Disconnect
              </button>
            </div>
          ) : (
            <>
              {account?.needsReconnect && (
                <p className="text-sm text-amber-700 mb-2">Your Microsoft sign-in for <b>{account.email}</b> has expired. Reconnect to resume syncing.</p>
              )}
              <p className="text-sm text-slate-500 mb-3">
                Sign in with the work, school or personal Microsoft account that can open the folder. Microsoft will ask you to let Data Vault <b>read your files</b>; Data Vault only reads folders you connect here and never changes anything.
              </p>
              <PrimaryButton onClick={handleSignIn} busy={busy === 'signin'}>
                {account?.needsReconnect ? 'Reconnect Microsoft account' : 'Connect Microsoft account'}
              </PrimaryButton>
            </>
          )}
        </Step>

        {signedIn && (
          <Step n={2} title="Paste the folder's sharing link">
            <p className="text-sm text-slate-500 mb-2">
              In OneDrive or SharePoint, select the folder, choose <i>Share</i> → <i>Copy link</i> (&ldquo;People with existing access&rdquo; is fine) and paste it here.
            </p>
            <input
              type="text"
              value={link}
              onChange={e => setLink(e.target.value)}
              placeholder="https://…sharepoint.com/… or https://1drv.ms/…"
              className="w-full px-3 py-2 border rounded-lg text-sm outline-none focus:ring-2"
            />
            <div className="grid sm:grid-cols-3 gap-3 mt-4">
              <LabProtocolPicker labs={labs} protocols={protocols} labId={labId} protocolId={protocolId} onLab={setLabId} onProtocol={setProtocolId} />
              <div className="flex items-end">
                <PrimaryButton onClick={handleConnect} disabled={!link.trim() || busy !== null} busy={busy === 'connect'}>Connect</PrimaryButton>
              </div>
            </div>
          </Step>
        )}
        <Message error={error} success={success} />
      </section>
    </div>
  );
}

// ─── Connected folders (all providers) ─────────────────────────────────────────

function ConnectedFolders({ user, sources, labs, protocols }: { user: User; sources: DriveSource[]; labs: Lab[]; protocols: Protocol[] }) {
  const [syncing, setSyncing] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<Record<string, string>>({});

  const handleSyncNow = async (s: DriveSource) => {
    setSyncing(m => ({ ...m, [s.id!]: true }));
    try {
      const r = await syncDriveSourceNow(user, s.id!);
      setMessages(m => ({
        ...m,
        [s.id!]: r.status === 'busy' ? 'A sync is already running.' : `Imported ${r.imported} sample${r.imported === 1 ? '' : 's'}${r.more ? '; more to come' : ''}.`,
      }));
    } catch (e) {
      setMessages(m => ({ ...m, [s.id!]: (e as Error).message }));
    } finally {
      setSyncing(m => ({ ...m, [s.id!]: false }));
    }
  };

  const handleDisconnect = async (s: DriveSource) => {
    if (!window.confirm(`Stop syncing "${s.folderName}"? Samples already imported are kept.`)) return;
    await disconnectDriveSource(s.id!);
  };

  const labName = (id?: string | null) => labs.find(l => l.id === id)?.name;
  const protocolName = (id?: string | null) => protocols.find(p => p.id === id)?.name;
  const folderUrl = (s: DriveSource) =>
    s.webUrl ?? ((s.provider ?? 'google') === 'google' ? `https://drive.google.com/drive/folders/${s.folderId}` : null);
  const sorted = [...sources].sort((a, b) => a.folderName.localeCompare(b.folderName));

  return (
    <section>
      <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-4">Connected folders</label>
      {sorted.length === 0 ? (
        <p className="text-sm text-slate-400">No folders connected yet.</p>
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
          {sorted.map(s => {
            const url = folderUrl(s);
            return (
              <div key={s.id} className="px-4 py-3 space-y-1.5">
                <div className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-800 flex items-center gap-2 min-w-0">
                      {url ? (
                        <a href={url} target="_blank" rel="noopener noreferrer" className="hover:underline inline-flex items-center gap-1.5 truncate">
                          {s.folderName} <ExternalLink className="h-3 w-3 text-slate-400 shrink-0" />
                        </a>
                      ) : <span className="truncate">{s.folderName}</span>}
                      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-slate-400 border border-slate-200 rounded px-1.5 py-0.5">
                        {PROVIDER_LABEL[s.provider ?? 'google']}
                      </span>
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {labName(s.labId) ? `Shared with ${labName(s.labId)}` : 'Private'}
                      {protocolName(s.protocolId) ? ` · ${protocolName(s.protocolId)}` : ''}
                      {` · Last checked ${ago(s.lastSyncAt)} · ${s.totalImported ?? 0} imported`}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {s.lastFileReceived
                        ? <>Last file received: <b>{s.lastFileReceived.fileName}</b> ({ago(s.lastFileReceived.at)})</>
                        : 'No files received yet. Try Send Test File on the instrument.'}
                    </p>
                  </div>
                  <button
                    onClick={() => handleSyncNow(s)}
                    disabled={syncing[s.id!]}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncing[s.id!] ? 'animate-spin' : ''}`} /> Sync now
                  </button>
                  <button
                    onClick={() => handleDisconnect(s)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-red-200 text-xs font-bold text-red-600 hover:bg-red-50"
                  >
                    <Unlink className="h-3.5 w-3.5" /> Disconnect
                  </button>
                </div>
                {messages[s.id!] && <p className="text-xs text-slate-500">{messages[s.id!]}</p>}
                {s.lastError && (
                  <p className="text-xs text-red-600 flex items-start gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" /> {s.lastError}
                  </p>
                )}
                {s.lastFileErrors && s.lastFileErrors.length > 0 && (
                  <details className="text-xs text-amber-700">
                    <summary className="cursor-pointer">{s.lastFileErrors.length} file{s.lastFileErrors.length === 1 ? '' : 's'} skipped in the last sync</summary>
                    <ul className="mt-1 ml-4 list-disc">
                      {s.lastFileErrors.map((f, i) => <li key={i}><b>{f.fileName}</b>: {f.error}</li>)}
                    </ul>
                  </details>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-3 text-xs text-slate-400">
        Only files directly inside a folder are imported (.csv, .txt, .tsv, .xlsx, .xls, up to 4.5 MB). When a file changes, only its new rows are added. Folders are checked every 5 minutes.
      </p>
    </section>
  );
}

// ─── Panel ─────────────────────────────────────────────────────────────────────

export function CloudFoldersPanel({ user, labs, protocols, onClose, initialProvider = 'google', microsoftResult }: Props) {
  const [provider, setProvider] = useState<FolderProviderId>(initialProvider);
  const [sources, setSources] = useState<DriveSource[]>([]);
  useEffect(() => subscribeToDriveSources(user.uid, setSources), [user.uid]);

  const guideOpen = !sources.some(s => (s.provider ?? 'google') === provider);

  return (
    <div className="fixed inset-0 z-[200] bg-white flex flex-col">
      <div className="border-b border-slate-200 px-6 py-4 flex items-center gap-3 shrink-0">
        <button onClick={onClose} className="flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-slate-800 transition-colors">
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <div className="w-px h-5 bg-slate-200" />
        <Cloud className="h-5 w-5" style={{ color: BRAND_COLOR }} />
        <h1 className="text-base font-bold text-slate-900 mr-auto">Cloud folders</h1>
        <p className="text-xs text-slate-400 hidden sm:block">Instrument exports saved to a cloud folder are imported automatically every few minutes</p>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto p-8 space-y-10">
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-white">
            {(['google', 'microsoft'] as const).map(p => (
              <button
                key={p}
                onClick={() => setProvider(p)}
                className={`px-4 py-1.5 rounded-md text-sm font-bold transition-colors ${provider === p ? 'text-white' : 'text-slate-500 hover:text-slate-700'}`}
                style={provider === p ? { backgroundColor: BRAND_COLOR } : {}}
              >
                {PROVIDER_LABEL[p]}
              </button>
            ))}
          </div>

          {provider === 'google'
            ? <GoogleConnect user={user} labs={labs} protocols={protocols} guideOpen={guideOpen} />
            : <MicrosoftConnect user={user} labs={labs} protocols={protocols} guideOpen={guideOpen} initialResult={microsoftResult} />}

          <ConnectedFolders user={user} sources={sources} labs={labs} protocols={protocols} />
        </div>
      </div>
    </div>
  );
}
