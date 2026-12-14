"use client";

import React from 'react';
import Link from 'next/link';
import { AlertCircle, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { HUB_LABEL, HUB_PATH, hubOfSample } from '@/lib/HubContext';
import { timeAgo, toDate, type QCAlert } from '@/lib/dashboardStats';

export function QcAlertsCard({ alerts, total, hasProfile, loading, onSetLimits }: {
  alerts: QCAlert[];
  total: number;
  /** False when no QC limits are set for me or any of my labs. */
  hasProfile: boolean;
  loading: boolean;
  onSetLimits: () => void;
}) {
  return (
    <section className="v2-card overflow-hidden" aria-labelledby="qc-alerts">
      <header className="px-5 pt-5 pb-3 flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <h2 id="qc-alerts" className="text-[20px] leading-7 font-semibold text-slate-900">Needs review</h2>
          <p className="text-sm text-slate-500">Recent samples outside QC limits or flagged by the instrument</p>
        </div>
        {total > 0 && <span className="badge bg-red-50 text-dead mt-1">{total}</span>}
      </header>

      {loading ? (
        <div className="px-5 pb-5 space-y-3">
          {[0, 1].map(i => <div key={i} className="h-12 rounded-xl bg-slate-50 animate-pulse" />)}
        </div>
      ) : alerts.length === 0 ? (
        <div className="px-5 pb-5 text-[15px] text-slate-500 space-y-3">
          <p className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-live shrink-0" aria-hidden="true" />
            Nothing to review in recent samples.
          </p>
          {!hasProfile && (
            <p className="text-sm">
              No QC limits are set, so only instrument flags are checked.{' '}
              <button onClick={onSetLimits} className="text-brand font-medium hover:underline">Set QC limits</button>
            </p>
          )}
        </div>
      ) : (
        <ul className="divide-y divide-slate-200 border-t border-slate-200">
          {alerts.map(({ sample, messages, severity }) => {
            const hub = hubOfSample(sample);
            const Icon = severity === 'fail' ? AlertCircle : AlertTriangle;
            return (
              <li key={sample.id}>
                <Link
                  href={`${HUB_PATH[hub]}?sample=${encodeURIComponent(sample.id!)}`}
                  className="flex items-start gap-3 px-5 py-3 hover:bg-slate-50 transition-colors"
                >
                  <Icon className={`h-5 w-5 mt-0.5 shrink-0 ${severity === 'fail' ? 'text-dead' : 'text-amber-600'}`} aria-hidden="true" />
                  <span className="flex-1 min-w-0">
                    <span className="flex items-baseline gap-2">
                      <span className="text-[15px] font-medium text-slate-900 truncate">{sample.sampleName}</span>
                      <span className="text-xs font-medium text-slate-500 shrink-0">{severity === 'fail' ? 'Fail' : 'Check'}</span>
                    </span>
                    <span className="block text-[13px] text-slate-600 truncate">
                      {messages[0]}{messages.length > 1 && ` (+${messages.length - 1} more)`}
                    </span>
                    <span className="block text-xs text-slate-500">{HUB_LABEL[hub]} · added {timeAgo(toDate(sample.createdAt))}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
