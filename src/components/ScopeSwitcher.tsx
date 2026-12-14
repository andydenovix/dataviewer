"use client";

// All data · My data · Lab ▾ · Shared with me
import React from 'react';
import { useScope, SCOPE_LABEL, type DataScope } from '@/lib/ScopeContext';

export function ScopeSwitcher({ className = '', fullWidth = false }: { className?: string; fullWidth?: boolean }) {
  const { scope, labId, setScope, labs } = useScope();
  const seg = fullWidth ? 'segment flex-1 px-3' : 'segment px-3 text-sm sm:px-4 sm:text-[15px]';
  const simple: DataScope[] = ['all', 'mine'];

  return (
    <div className={`flex flex-wrap items-center gap-2 ${fullWidth ? 'w-full' : ''} ${className}`}>
      <div className={`segmented ${fullWidth ? 'w-full' : ''}`} role="group" aria-label="Whose data">
        {simple.map(s => (
          <button key={s} className={seg} aria-pressed={scope === s} onClick={() => setScope(s)}>
            {SCOPE_LABEL[s]}
          </button>
        ))}
        {labs.length > 0 && (
          <>
            <button
              className={seg}
              aria-pressed={scope === 'lab'}
              onClick={() => setScope('lab', labId ?? labs[0].id)}
            >
              Lab
            </button>
            <button className={seg} aria-pressed={scope === 'shared'} onClick={() => setScope('shared')}>
              {fullWidth ? 'Shared' : <><span className="sm:hidden">Shared</span><span className="hidden sm:inline">{SCOPE_LABEL.shared}</span></>}
            </button>
          </>
        )}
      </div>
      {scope === 'lab' && labs.length > 1 && (
        <select
          className={`field h-10 rounded-full pl-4 text-sm ${fullWidth ? 'w-full' : 'w-auto'}`}
          value={labId ?? ''}
          onChange={e => setScope('lab', e.target.value)}
          aria-label="Lab"
        >
          {labs.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      )}
    </div>
  );
}
