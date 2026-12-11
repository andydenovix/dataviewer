"use client";

import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { DriveSetupGuide } from './DriveSetupGuide';
import { ArrowLeft, BookOpen, FolderSync, RefreshCw, Unlink, ExternalLink, Copy, Check, AlertTriangle, CircleCheck, LoaderCircle } from 'lucide-react';
import { BRAND_COLOR } from '@/lib/constants';
import { DriveSource, Protocol } from '@/types';
import { Lab } from './labService';
import {
  connectDriveFolder, disconnectDriveSource, getDriveConfig, prepareDriveFolder,
  subscribeToDriveSources, syncDriveSourceNow, type DriveConfig, type PreparedFolder,
} from '@/lib/driveSourceService';

interface Props {
  user: User;
  labs: Lab[];
  protocols: Protocol[];
  onClose: () => void;
}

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

export function DriveSourcesPanel({ user, labs, protocols, onClose }: Props) {
  const [config, setConfig] = useState<DriveConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [sources, setSources] = useState<DriveSource[]>([]);

  const [folderInput, setFolderInput] = useState('');
  const [prepared, setPrepared] = useState<PreparedFolder | null>(null);
  const [labId, setLabId] = useState('');
  const [protocolId, setProtocolId] = useState('');
  const [busy, setBusy] = useState<'prepare' | 'connect' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<Record<string, boolean>>({});
  const [syncMessages, setSyncMessages] = useState<Record<string, string>>({});

  useEffect(() => {
    getDriveConfig(user).then(setConfig).catch(e => setConfigError(e.message));
  }, [user]);
  useEffect(() => subscribeToDriveSources(user.uid, setSources), [user.uid]);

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
      const s = res.firstSync;
      setSuccess(
        `Connected "${res.folderName}". ` +
        (s.status === 'failed' ? `The first sync hit a problem: ${s.error}` :
          `First sync imported ${s.imported} sample${s.imported === 1 ? '' : 's'}` +
          (s.more ? '; the rest will follow over the next few minutes.' : '.')) +
        ' You can delete the verification file now.'
      );
      setPrepared(null); setFolderInput(''); setLabId(''); setProtocolId('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const handleSyncNow = async (s: DriveSource) => {
    setSyncing(m => ({ ...m, [s.id!]: true }));
    try {
      const r = await syncDriveSourceNow(user, s.id!);
      setSyncMessages(m => ({
        ...m,
        [s.id!]: r.status === 'busy' ? 'A sync is already running.' : `Imported ${r.imported} sample${r.imported === 1 ? '' : 's'}${r.more ? '; more to come' : ''}.`,
      }));
    } catch (e) {
      setSyncMessages(m => ({ ...m, [s.id!]: (e as Error).message }));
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
  const sorted = [...sources].sort((a, b) => a.folderName.localeCompare(b.folderName));

  return (
    <div className="fixed inset-0 z-[200] bg-white flex flex-col">
      <div className="border-b border-slate-200 px-6 py-4 flex items-center gap-3 shrink-0">
        <button onClick={onClose} className="flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-slate-800 transition-colors">
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <div className="w-px h-5 bg-slate-200" />
        <FolderSync className="h-5 w-5" style={{ color: BRAND_COLOR }} />
        <h1 className="text-base font-bold text-slate-900 mr-auto">Google Drive folders</h1>
        <p className="text-xs text-slate-400 hidden sm:block">Instrument exports saved to a folder are imported automatically every few minutes</p>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto p-8 space-y-10">

          {configError && <p className="text-sm text-red-600">{configError}</p>}
          {config && !config.configured && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800">
              Google Drive sync isn&apos;t set up on this server yet. Ask your Data Vault administrator to configure it.
            </div>
          )}

          {config?.configured && (
            <details open={sources.length === 0} className="group rounded-xl border border-slate-200">
              <summary className="cursor-pointer list-none px-4 py-3 flex items-center gap-2 text-sm font-bold text-slate-700">
                <BookOpen className="h-4 w-4" style={{ color: BRAND_COLOR }} />
                Set up your DeNovix instrument to save to Google Drive
                <span className="ml-auto text-xs font-semibold text-slate-400 group-open:hidden">Show steps</span>
                <span className="ml-auto text-xs font-semibold text-slate-400 hidden group-open:inline">Hide</span>
              </summary>
              <div className="px-5 pb-5 pt-1 border-t border-slate-100">
                <DriveSetupGuide serviceAccountEmail={config.serviceAccountEmail} />
              </div>
            </details>
          )}

          {config?.configured && (
            <section>
              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-5">Connect a folder</label>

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
                  <button
                    onClick={handlePrepare}
                    disabled={!folderInput.trim() || busy !== null}
                    className="shrink-0 px-4 py-2 rounded-lg text-sm font-bold text-white disabled:opacity-50 flex items-center gap-2"
                    style={{ backgroundColor: BRAND_COLOR }}
                  >
                    {busy === 'prepare' && <LoaderCircle className="h-4 w-4 animate-spin" />} Check folder
                  </button>
                </div>
              </Step>

              {prepared && (
                <Step n={3} title={`Prove you control "${prepared.folderName}"`}>
                  <p className="text-sm text-slate-500 mb-2">
                    Create a file in that folder whose name is the code below. For example, choose <i>New → Google Docs</i> and rename it, or upload an empty text file. You can delete it once connected.
                  </p>
                  <CopyText text={prepared.verificationCode} />
                  <div className="grid sm:grid-cols-3 gap-3 mt-5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Share imports with lab</label>
                      <select value={labId} onChange={e => setLabId(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm bg-white outline-none">
                        <option value="">Don&apos;t share (private)</option>
                        {labs.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Apply protocol</label>
                      <select value={protocolId} onChange={e => setProtocolId(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm bg-white outline-none">
                        <option value="">No protocol</option>
                        {protocols.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </div>
                    <div className="flex items-end">
                      <button
                        onClick={handleConnect}
                        disabled={busy !== null}
                        className="w-full px-4 py-2 rounded-lg text-sm font-bold text-white disabled:opacity-50 flex items-center justify-center gap-2"
                        style={{ backgroundColor: BRAND_COLOR }}
                      >
                        {busy === 'connect' && <LoaderCircle className="h-4 w-4 animate-spin" />} Connect
                      </button>
                    </div>
                  </div>
                </Step>
              )}

              {error && <p className="text-sm text-red-600 ml-11">{error}</p>}
              {success && (
                <p className="ml-11 text-sm text-green-700 flex items-start gap-2">
                  <CircleCheck className="h-4 w-4 shrink-0 mt-0.5" /> {success}
                </p>
              )}
            </section>
          )}

          <section>
            <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-4">Connected folders</label>
            {sorted.length === 0 ? (
              <p className="text-sm text-slate-400">No folders connected yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {sorted.map(s => (
                  <div key={s.id} className="px-4 py-3 space-y-1.5">
                    <div className="flex items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <a
                          href={`https://drive.google.com/drive/folders/${s.folderId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-semibold text-slate-800 hover:underline inline-flex items-center gap-1.5"
                        >
                          {s.folderName} <ExternalLink className="h-3 w-3 text-slate-400" />
                        </a>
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
                    {syncMessages[s.id!] && <p className="text-xs text-slate-500">{syncMessages[s.id!]}</p>}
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
                ))}
              </div>
            )}
            <p className="mt-3 text-xs text-slate-400">
              Only files directly inside the folder are imported (.csv, .txt, .tsv, .xlsx, .xls, up to 4.5 MB). When a file changes, only its new rows are added.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
