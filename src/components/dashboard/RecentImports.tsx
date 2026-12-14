"use client";

import React from 'react';
import Link from 'next/link';
import { ChevronRight, Clock, FolderSync, KeyRound, UploadCloud, Users } from 'lucide-react';
import { HUB_PATH } from '@/lib/HubContext';
import { timeAgo, type ImportBatch } from '@/lib/dashboardStats';

function describe(b: ImportBatch): { icon: React.ElementType; title: string; via: string } {
  const src = b.source;
  if (!src) return { icon: Clock, title: b.samples[0]?.sampleName ?? 'Samples', via: 'Added' };
  switch (src.via) {
    case 'upload':
      return { icon: UploadCloud, title: src.fileName, via: 'Uploaded' };
    case 'api':
      return { icon: KeyRound, title: src.fileName || `Results from ${src.keyName}`, via: `Instrument key · ${src.keyName}` };
    case 'cloud-folder':
      return {
        icon: FolderSync,
        title: src.fileName,
        via: `${src.provider === 'microsoft' ? 'OneDrive' : 'Google Drive'} · ${src.folderName}`,
      };
  }
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function RecentImports({ batches, loading, approximate }: {
  batches: ImportBatch[];
  loading: boolean;
  /** Sorted by measurement date because the "date added" index isn't ready. */
  approximate: boolean;
}) {
  return (
    <section className="v2-card overflow-hidden" aria-labelledby="recent-imports">
      <header className="px-5 pt-5 pb-3">
        <h2 id="recent-imports" className="text-[20px] leading-7 font-semibold text-slate-900">Recently imported</h2>
        <p className="text-sm text-slate-500">
          {approximate ? 'Newest measurements first while the database index builds' : 'Newest first, by upload, folder sync or instrument'}
        </p>
      </header>
      {loading ? (
        <div className="px-5 pb-5 space-y-3">
          {[0, 1, 2].map(i => <div key={i} className="h-14 rounded-xl bg-slate-50 animate-pulse" />)}
        </div>
      ) : batches.length === 0 ? (
        <p className="px-5 pb-6 text-[15px] text-slate-500">Nothing imported yet.</p>
      ) : (
        <ul className="divide-y divide-slate-200 border-t border-slate-200">
          {batches.map(b => {
            const { icon: Icon, title, via } = describe(b);
            const hub = b.cell >= b.quant ? 'cell' : 'quant';
            const parts = [
              b.cell > 0 && plural(b.cell, 'cell count', 'cell counts'),
              b.quant > 0 && plural(b.quant, 'quantification sample', 'quantification samples'),
            ].filter(Boolean).join(' · ');
            return (
              <li key={b.key}>
                <Link href={HUB_PATH[hub]} className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50 transition-colors">
                  <span className="h-10 w-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] font-medium text-slate-900 truncate">{title}</span>
                    <span className="block text-[13px] text-slate-500 truncate">
                      {parts} · {via}
                      {b.fromOthers && <> · <Users className="inline h-3.5 w-3.5 -mt-0.5" aria-hidden="true" /> shared by a colleague</>}
                    </span>
                  </span>
                  <span className="text-[13px] text-slate-500 whitespace-nowrap">{timeAgo(b.addedAt)}</span>
                  <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
