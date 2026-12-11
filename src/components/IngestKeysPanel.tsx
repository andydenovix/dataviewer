"use client";

import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Plus, Trash2, Copy, Check, AlertTriangle } from 'lucide-react';
import { BRAND_COLOR } from '@/lib/constants';
import { IngestKey, Protocol } from '@/types';
import { Lab } from './labService';
import { createIngestKey, revokeIngestKey, subscribeToIngestKeys } from '@/lib/ingestKeyService';

interface Props {
  userId: string;
  labs: Lab[];
  protocols: Protocol[];
  onClose: () => void;
}

const formatTime = (t: any) => {
  if (!t) return 'Never';
  const d = typeof t.toDate === 'function' ? t.toDate() : t instanceof Date ? t : null;
  return d ? d.toLocaleString() : '—';
};

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
      className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50"
    >
      {copied ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

export function IngestKeysPanel({ userId, labs, protocols, onClose }: Props) {
  const [keys, setKeys] = useState<IngestKey[]>([]);
  const [name, setName] = useState('');
  const [labId, setLabId] = useState('');
  const [protocolId, setProtocolId] = useState('');
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => subscribeToIngestKeys(userId, setKeys), [userId]);

  const endpoint = typeof window !== 'undefined' ? `${window.location.origin}/api/ingest` : '/api/ingest';

  const handleCreate = async () => {
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const key = await createIngestKey(userId, { name, labId, protocolId });
      setNewKey(key);
      setName('');
    } catch (e) {
      console.error(e);
      setError('Could not create the key. Check that you are still a member of the selected lab.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (k: IngestKey) => {
    if (!window.confirm(`Revoke "${k.name}"? Instruments or scripts using it will stop importing immediately.`)) return;
    await revokeIngestKey(k.id!);
  };

  const sortedKeys = [...keys].sort((a, b) => a.name.localeCompare(b.name));
  const labName = (id?: string | null) => labs.find(l => l.id === id)?.name;
  const protocolName = (id?: string | null) => protocols.find(p => p.id === id)?.name;

  return (
    <div className="fixed inset-0 z-[200] bg-white flex flex-col">
      <div className="border-b border-slate-200 px-6 py-4 flex items-center gap-3 shrink-0">
        <button onClick={onClose} className="flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-slate-800 transition-colors">
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <div className="w-px h-5 bg-slate-200" />
        <KeyRound className="h-5 w-5" style={{ color: BRAND_COLOR }} />
        <h1 className="text-base font-bold text-slate-900 mr-auto">Instrument API keys</h1>
        <p className="text-xs text-slate-400 hidden sm:block">Let instruments, scripts and sync jobs send results straight into Data Vault</p>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto p-8 space-y-10">

          {newKey && (
            <section className="rounded-xl border border-amber-300 bg-amber-50 p-5 space-y-3">
              <div className="flex items-center gap-2 text-amber-800 font-bold text-sm">
                <AlertTriangle className="h-4 w-4" /> Copy this key now. It will not be shown again.
              </div>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 truncate px-3 py-2 rounded-md bg-white border border-amber-200 font-mono text-sm">{newKey}</code>
                <CopyButton text={newKey} />
              </div>
              <p className="text-xs text-amber-800">Test it by sending an instrument export:</p>
              <div className="flex items-start gap-2">
                <pre className="flex-1 min-w-0 overflow-x-auto px-3 py-2 rounded-md bg-slate-900 text-slate-100 text-xs">{`curl -X POST ${endpoint} \\
  -H "Authorization: Bearer ${newKey}" \\
  -F "file=@export.csv"`}</pre>
                <CopyButton text={`curl -X POST ${endpoint} -H "Authorization: Bearer ${newKey}" -F "file=@export.csv"`} />
              </div>
              <button onClick={() => setNewKey(null)} className="text-xs font-bold text-amber-800 underline">I've saved it</button>
            </section>
          )}

          <section>
            <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-4">New key</label>
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-600 mb-1">Name *</label>
                <input
                  type="text"
                  maxLength={80}
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="e.g. DS-11 bench 3, or Google Drive sync"
                  className="w-full px-3 py-2 border rounded-lg text-sm outline-none focus:ring-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Share imports with lab</label>
                <select value={labId} onChange={e => setLabId(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm bg-white outline-none">
                  <option value="">Don't share (private)</option>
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
                  onClick={handleCreate}
                  disabled={!name.trim() || creating}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-bold text-white disabled:opacity-50"
                  style={{ backgroundColor: BRAND_COLOR }}
                >
                  <Plus className="h-4 w-4" /> {creating ? 'Creating…' : 'Create key'}
                </button>
              </div>
            </div>
            {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
            <p className="mt-3 text-xs text-slate-400">
              Samples sent with a key belong to you, and are shared with the lab and tagged with the protocol you pick here.
            </p>
          </section>

          <section>
            <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-4">Your keys</label>
            {sortedKeys.length === 0 ? (
              <p className="text-sm text-slate-400">No keys yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                {sortedKeys.map(k => (
                  <div key={k.id} className="flex items-center gap-4 px-4 py-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-800 truncate">{k.name}</p>
                      <p className="text-[11px] text-slate-400 font-mono">{k.displayPrefix}…</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {labName(k.labId) ? `Shared with ${labName(k.labId)}` : 'Private'}
                        {protocolName(k.protocolId) ? ` · ${protocolName(k.protocolId)}` : ''}
                        {` · Last used: ${formatTime(k.lastUsedAt)}`}
                      </p>
                    </div>
                    <button
                      onClick={() => handleRevoke(k)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-red-200 text-xs font-bold text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
