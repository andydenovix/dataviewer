"use client";

// Create, join and delete lab groups, and jump to a lab's shared data.
import React, { useState } from 'react';
import { Plus, Trash2, Users } from 'lucide-react';
import { Sheet } from './ui/Sheet';
import { createLab, joinLab, deleteLab, type Lab } from './labService';
import { useAuth } from '@/lib/AuthContext';
import { useScope } from '@/lib/ScopeContext';

export function LabGroupsPanel({ onClose, onViewLab }: {
  onClose: () => void;
  /** Called after switching the scope to a lab, e.g. to close the panel. */
  onViewLab?: (lab: Lab) => void;
}) {
  const { user } = useAuth();
  const { labs, refreshLabs, setScope, scope, labId } = useScope();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  const run = async (action: () => Promise<unknown>, success: string, failure: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      refreshLabs();
      setMessage({ text: success });
    } catch (err) {
      setMessage({ text: (err as Error)?.message || failure, error: true });
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = () => {
    const name = window.prompt('Name for the new lab group:')?.trim();
    if (name && user) run(() => createLab(name, user.uid), `Created "${name}".`, 'Failed to create the lab group.');
  };

  const handleJoin = () => {
    const code = window.prompt('Enter the 6-character join code:')?.trim();
    if (code && user) run(() => joinLab(code, user.uid), 'Joined the lab group.', 'Failed to join the lab group.');
  };

  const handleDelete = (lab: Lab) => {
    if (!window.confirm(`Permanently delete group "${lab.name}"? Its samples are unshared, not deleted.`)) return;
    run(async () => {
      await deleteLab(lab.id);
      if (scope === 'lab' && labId === lab.id) setScope('all');
    }, `Deleted "${lab.name}".`, 'Failed to delete the lab group.');
  };

  return (
    <Sheet
      title="Lab groups"
      subtitle="Share results with colleagues in a group"
      icon={<Users className="h-5 w-5" />}
      onClose={onClose}
      footer={
        <>
          <button onClick={handleJoin} disabled={busy} className="btn btn-secondary">Join with code</button>
          <button onClick={handleCreate} disabled={busy} className="btn btn-primary"><Plus className="h-4 w-4" /> New group</button>
        </>
      }
    >
      <div className="p-6 space-y-4">
        {message && (
          <p role="status" className={`text-sm ${message.error ? 'text-dead' : 'text-slate-600'}`}>{message.text}</p>
        )}
        {labs.length === 0 ? (
          <div className="py-12 text-center">
            <Users className="h-8 w-8 text-slate-300 mx-auto mb-2" aria-hidden="true" />
            <p className="text-[15px] text-slate-500">You are not in any lab groups yet.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {labs.map(lab => (
              <li key={lab.id} className="rounded-2xl border border-slate-200 p-4 flex items-center gap-4">
                <span className="h-10 w-10 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="flex-1 min-w-0">
                  <h3 className="text-[16px] font-medium text-slate-900 truncate">{lab.name}</h3>
                  <p className="text-sm text-slate-500">
                    {lab.members.length} member{lab.members.length === 1 ? '' : 's'} · code{' '}
                    <code className="px-1.5 py-0.5 rounded-md bg-slate-100 font-mono text-slate-800">{lab.joinCode}</code>
                  </p>
                </div>
                <button
                  className="btn btn-sm btn-soft"
                  onClick={() => { setScope('lab', lab.id); onViewLab?.(lab); }}
                >
                  View data
                </button>
                {lab.creatorId === user?.uid && (
                  <button onClick={() => handleDelete(lab)} disabled={busy} className="icon-btn h-8 w-8 text-slate-400 hover:text-dead" title="Delete group" aria-label={`Delete ${lab.name}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Sheet>
  );
}
