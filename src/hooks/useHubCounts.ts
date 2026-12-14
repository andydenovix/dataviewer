"use client";

// Exact sample totals per hub for a data scope, from Firestore count queries
// (one read per 1,000 samples counted), so the dashboard can show totals
// without loading every sample.
//
// A sample is shared with at most one lab, so per-lab totals never overlap.
// "Shared with me" is a lab's total minus my own samples in it; "All" is my
// total plus everyone else's samples in my labs.
import { useEffect, useState } from 'react';
import { collection, getCountFromServer, query, where, type QueryConstraint } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { DataScope } from '@/lib/ScopeContext';
import { HUB_SAMPLE_TYPES, type Hub } from '@/lib/HubContext';

export type HubCounts = Record<Hub, number>;

async function countHubs(...constraints: QueryConstraint[]): Promise<HubCounts> {
  const col = collection(db, 'samples');
  const [total, cell] = await Promise.all([
    getCountFromServer(query(col, ...constraints)),
    getCountFromServer(query(col, ...constraints, where('sampleType', 'in', HUB_SAMPLE_TYPES.cell))),
  ]);
  const c = cell.data().count;
  return { cell: c, quant: total.data().count - c };
}

const add = (a: HubCounts, b: HubCounts, sign = 1): HubCounts =>
  ({ cell: a.cell + sign * b.cell, quant: a.quant + sign * b.quant });
const ZERO: HubCounts = { cell: 0, quant: 0 };

async function othersInLab(uid: string, labId: string): Promise<HubCounts> {
  const [all, mine] = await Promise.all([
    countHubs(where('sharedWithLabId', '==', labId)),
    countHubs(where('sharedWithLabId', '==', labId), where('userId', '==', uid)),
  ]);
  return add(all, mine, -1);
}

/**
 * @param refreshKey change it to recount (e.g. when the live sample list changes).
 * @returns null while counting, or if counting failed.
 */
export function useHubCounts(
  uid: string | null,
  scope: DataScope,
  labId: string | null,
  labIds: string[],
  ready: boolean,
  refreshKey: unknown,
): HubCounts | null {
  const labKey = labIds.join(',');
  const key = `${uid}|${scope}|${labId}|${labKey}`;
  // Tagged with the scope they were counted for, so another scope's totals never show.
  const [result, setResult] = useState<{ key: string; counts: HubCounts | null } | null>(null);

  useEffect(() => {
    if (!uid || !ready) return;
    let cancelled = false;
    const ids = labKey ? labKey.split(',') : [];

    const run = async (): Promise<HubCounts> => {
      switch (scope) {
        case 'mine':
          return countHubs(where('userId', '==', uid));
        case 'lab':
          return labId ? countHubs(where('sharedWithLabId', '==', labId)) : ZERO;
        case 'shared':
          return (await Promise.all(ids.map(id => othersInLab(uid, id)))).reduce((a, b) => add(a, b), ZERO);
        case 'all': {
          const [mine, ...labs] = await Promise.all([
            countHubs(where('userId', '==', uid)),
            ...ids.map(id => othersInLab(uid, id)),
          ]);
          return labs.reduce((a, b) => add(a, b), mine);
        }
      }
    };

    run()
      .then(c => { if (!cancelled) setResult({ key, counts: c }); })
      .catch(err => {
        console.error('Failed to count samples', err);
        if (!cancelled) setResult({ key, counts: null });
      });
    return () => { cancelled = true; };
    // key covers uid, scope, labId and labKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, refreshKey]);

  return result?.key === key ? result.counts : null;
}
