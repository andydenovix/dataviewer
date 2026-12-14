"use client";

// One analytical hub on the dashboard: totals, recent activity, a headline
// quality figure, and the way into the hub's sample list.
import React from 'react';
import Link from 'next/link';
import { ArrowRight, Beaker, Microscope } from 'lucide-react';
import { HUB_LABEL, HUB_PATH, type Hub } from '@/lib/HubContext';
import { addedPerWeek, addedSince, compact, meanViability, timeAgo, toDate } from '@/lib/dashboardStats';
import type { LabSample } from '@/types';
import { WeeklyBars } from './WeeklyBars';

const HUB_META: Record<Hub, { icon: React.ElementType; caption: string; noun: [string, string] }> = {
  quant: { icon: Beaker, caption: 'UV-Vis and fluorescence', noun: ['sample', 'samples'] },
  cell: { icon: Microscope, caption: 'Cell counts and viability', noun: ['count', 'counts'] },
};

function Tile({ label, value, caption, loading }: { label: string; value: React.ReactNode; caption?: string; loading?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-sm leading-5 text-slate-500">{label}</div>
      {loading
        ? <div className="mt-1.5 h-7 w-14 rounded-md bg-slate-100 animate-pulse" />
        : <div className="mt-0.5 text-[28px] leading-9 font-semibold text-slate-900 truncate">{value}</div>}
      {/* Always a caption line, so tiles and the chart below line up across cards. */}
      <div className="text-xs text-slate-500 truncate">{caption ?? '\u00a0'}</div>
    </div>
  );
}

export function HubCard({ hub, total, samples, needsReview, loading, truncated }: {
  hub: Hub;
  /** Exact total for the scope, or null while counting. */
  total: number | null;
  /** This hub's recently added samples. */
  samples: LabSample[];
  needsReview: number;
  loading: boolean;
  /** The recent list was capped, so "last 30 days" may be a lower bound. */
  truncated: boolean;
}) {
  const meta = HUB_META[hub];
  const Icon = meta.icon;
  const weeks = addedPerWeek(samples, 12);
  const recent = addedSince(samples, 30);
  // samples are newest added first.
  const lastAdded = samples.length ? toDate(samples[0].createdAt) : null;
  const viability = hub === 'cell' ? meanViability(samples) : null;

  return (
    <section className="v2-card p-5 flex flex-col gap-5" aria-labelledby={`hub-${hub}`}>
      <header className="flex items-start gap-3">
        <span className="h-11 w-11 rounded-xl bg-brand-soft text-brand flex items-center justify-center shrink-0">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="flex-1 min-w-0">
          <h2 id={`hub-${hub}`} className="text-[20px] leading-7 font-semibold text-slate-900">{HUB_LABEL[hub]}</h2>
          <p className="text-sm text-slate-500">{meta.caption}</p>
        </div>
        <Link href={HUB_PATH[hub]} className="btn btn-sm btn-soft shrink-0">
          Open <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </header>

      <div className="grid grid-cols-3 gap-4">
        <Tile label={`Total ${meta.noun[1]}`} value={total === null ? '–' : compact(total)} loading={total === null && loading} />
        <Tile label="Added, 30 days" value={`${compact(recent)}${truncated && recent > 0 ? '+' : ''}`} loading={loading} />
        {hub === 'cell' ? (
          <Tile
            label="Mean viability"
            value={viability ? `${viability.mean.toFixed(1)}%` : '–'}
            caption={viability ? `last ${viability.count} ${viability.count === 1 ? 'count' : 'counts'}` : undefined}
            loading={loading}
          />
        ) : (
          <Tile label="Needs review" value={compact(needsReview)} caption="recent samples" loading={loading} />
        )}
      </div>

      <div>
        <div className="flex items-baseline justify-between mb-2">
          <h3 className="text-sm font-medium text-slate-700">Added per week</h3>
          <span className="text-xs text-slate-500">last 12 weeks</span>
        </div>
        {loading ? <div className="h-[100px] rounded-lg bg-slate-50 animate-pulse" /> : <WeeklyBars buckets={weeks} noun={meta.noun} />}
      </div>

      <footer className="mt-auto pt-3 border-t border-slate-200 text-sm text-slate-500">
        {loading ? ' ' : lastAdded ? <>Last added {timeAgo(lastAdded)}</> : <>No {meta.noun[1]} yet</>}
      </footer>
    </section>
  );
}
