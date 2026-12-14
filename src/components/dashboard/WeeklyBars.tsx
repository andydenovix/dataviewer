"use client";

// Samples added per week: one series, so no legend. Past weeks in the
// de-emphasis grey, this week in brand blue. Each column is its own hover
// and focus target; the same numbers are in a screen-reader table.
import React, { useState } from 'react';
import type { WeekBucket } from '@/lib/dashboardStats';

const weekLabel = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export function WeeklyBars({ buckets, noun }: { buckets: WeekBucket[]; noun: [string, string] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...buckets.map(b => b.count));
  const total = buckets.reduce((n, b) => n + b.count, 0);
  const label = (b: WeekBucket) => `${b.count.toLocaleString()} ${b.count === 1 ? noun[0] : noun[1]}`;

  return (
    <div>
      <div className="relative h-20 flex items-end gap-[2px] border-b border-slate-200" onPointerLeave={() => setActive(null)}>
        {buckets.map((b, i) => {
          const isCurrent = i === buckets.length - 1;
          const h = b.count === 0 ? 0 : Math.max(4, (b.count / max) * 100);
          return (
            <div
              key={b.start.getTime()}
              tabIndex={0}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              aria-label={`Week of ${weekLabel(b.start)}: ${label(b)}`}
              className="relative flex-1 h-full flex items-end rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
            >
              <div
                className={`w-full rounded-t ${isCurrent ? 'bg-brand' : active === i ? 'bg-slate-400' : 'bg-slate-300'}`}
                style={{ height: `${h}%` }}
              />
            </div>
          );
        })}
        {active !== null && (
          <div
            role="status"
            className="absolute -top-2 pointer-events-none z-10 whitespace-nowrap rounded-lg bg-surface-inverse px-2.5 py-1.5 text-xs text-white shadow-lg"
            style={{ left: `${((active + 0.5) / buckets.length) * 100}%`, transform: 'translate(-50%, -100%)' }}
          >
            <span className="font-semibold">{label(buckets[active])}</span>
            <span className="text-slate-300"> · week of {weekLabel(buckets[active].start)}</span>
          </div>
        )}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-slate-500 tabular-nums" aria-hidden="true">
        <span>{weekLabel(buckets[0].start)}</span>
        <span>This week</span>
      </div>
      <table className="sr-only">
        <caption>{noun[1]} added per week, {total} in total</caption>
        <tbody>
          {buckets.map(b => (
            <tr key={b.start.getTime()}><th scope="row">Week of {weekLabel(b.start)}</th><td>{b.count}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
