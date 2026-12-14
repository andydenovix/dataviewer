"use client";

import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, FolderSync } from 'lucide-react';
import { subscribeToDriveSources } from '@/lib/cloudFolderService';
import { timeAgo, toDate } from '@/lib/dashboardStats';
import type { DriveSource } from '@/types';

function status(s: DriveSource): { icon: React.ElementType; tone: string; text: string } {
  if (s.lastError) return { icon: AlertCircle, tone: 'text-dead', text: `Sync failed: ${s.lastError}` };
  const fileErrors = s.lastFileErrors?.length ?? 0;
  if (fileErrors > 0) {
    return { icon: AlertTriangle, tone: 'text-amber-600', text: `${fileErrors} file${fileErrors === 1 ? '' : 's'} could not be imported` };
  }
  const at = toDate(s.lastSuccessAt ?? s.lastSyncAt);
  return { icon: CheckCircle2, tone: 'text-live', text: at ? `Synced ${timeAgo(at)}` : 'Waiting for first sync' };
}

export function CloudFoldersCard({ userId, onManage }: { userId: string; onManage: () => void }) {
  const [sources, setSources] = useState<DriveSource[] | null>(null);

  useEffect(() => subscribeToDriveSources(userId, setSources), [userId]);

  return (
    <section className="v2-card overflow-hidden" aria-labelledby="cloud-folders">
      <header className="px-5 pt-5 pb-3 flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h2 id="cloud-folders" className="text-[20px] leading-7 font-semibold text-slate-900">Cloud folders</h2>
          <p className="text-sm text-slate-500">Automatic import from Google Drive and OneDrive</p>
        </div>
        <button onClick={onManage} className="btn btn-sm btn-secondary shrink-0">
          {sources && sources.length === 0 ? 'Connect' : 'Manage'}
        </button>
      </header>

      {sources === null ? (
        <div className="px-5 pb-5"><div className="h-12 rounded-xl bg-slate-50 animate-pulse" /></div>
      ) : sources.length === 0 ? (
        <p className="px-5 pb-5 text-[15px] text-slate-500">No folders connected. Connect one to import instrument exports automatically.</p>
      ) : (
        <ul className="divide-y divide-slate-200 border-t border-slate-200">
          {sources.map(s => {
            const st = status(s);
            const Icon = st.icon;
            return (
              <li key={s.id} className="flex items-start gap-3 px-5 py-3">
                <FolderSync className="h-5 w-5 mt-0.5 text-slate-500 shrink-0" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-medium text-slate-900 truncate">
                    {s.folderName}
                    <span className="ml-2 text-xs font-normal text-slate-500">{s.provider === 'microsoft' ? 'OneDrive' : 'Google Drive'}</span>
                  </div>
                  <div className="flex items-start gap-1.5 text-[13px] text-slate-600">
                    <Icon className={`h-4 w-4 mt-px shrink-0 ${st.tone}`} aria-hidden="true" />
                    <span className="line-clamp-2">{st.text}</span>
                  </div>
                </div>
                <span className="text-[13px] text-slate-500 whitespace-nowrap tabular-nums">{(s.totalImported ?? 0).toLocaleString()} imported</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
