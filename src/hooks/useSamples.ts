"use client";

// Live sample lists for a data scope (see ScopeContext). A scope can span
// several Firestore queries (my samples plus one per lab: sharing is checked
// per lab by the security rules, so labs can't be combined into one 'in'
// query), which are merged, de-duplicated and sorted here.
import { useState, useEffect, useCallback, useMemo } from 'react';
import { User } from 'firebase/auth';
import { collection, query, onSnapshot, orderBy, where, limit, type Query, type DocumentData } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { LabSample } from '@/types';
import type { DataScope } from '@/lib/ScopeContext';
import type { Hub } from '@/lib/HubContext';
import { toDate } from '@/lib/dashboardStats';

export const PAGE_SIZE = 100;
export const SAMPLE_LIMIT = PAGE_SIZE; // retained for existing import compatibility

export type SampleOrder = 'measuredAt' | 'createdAt';

export interface SampleScopeQuery {
  scope: DataScope;
  labId: string | null;
  /** Every lab the user is in. */
  labIds: string[];
  /** False until the user's labs have loaded; no queries run before then. */
  ready: boolean;
}

interface UseSamplesOptions {
  /** Newest first by this field. Default measuredAt. */
  order?: SampleOrder;
  /** Rows per page (per query). Default PAGE_SIZE. */
  pageSize?: number;
  /** Only this hub's sample types, filtered in the query so every page is full. */
  hub?: Hub;
}

// Every sampleType belongs to exactly one hub (see hubOfSample).
const HUB_TYPES: Record<Hub, string[]> = {
  cell: ['cell-count'],
  quant: ['spectro', 'fluor', 'image'],
};

interface UseSamplesResult {
  samples: LabSample[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  atLimit: boolean;
  hasMore: boolean;
  loadMore: () => void;
  /** The order actually used: createdAt falls back to measuredAt while its index is missing. */
  order: SampleOrder;
  /**
   * True when the query itself filtered by hub. False while the hub index is
   * missing: then rows of every type load and the caller filters them.
   */
  hubFiltered: boolean;
}

function mapDoc(id: string, data: any): LabSample {
  return {
    id,
    userId: data.userId,
    sampleName: data.sampleName,
    sampleType: data.sampleType,
    application: data.application,
    projectId: data.projectId,
    replicateGroupId: data.replicateGroupId,
    pairedId: data.pairedId,
    pairName: data.pairName,
    sharedWithLabId: data.sharedWithLabId,
    qcMatchScore: data.qcMatchScore,
    concentration: data.concentration,
    rfu: data.rfu,
    stockConcentration: data.stockConcentration,
    dilutionFactor: data.dilutionFactor,
    curveType: data.curveType,
    ratios: data.ratios,
    alerts: data.alerts,
    measuredAt: data.measuredAt,
    createdAt: data.createdAt || new Date(),
    lastModifiedBy: data.lastModifiedBy,
    lastModifiedAt: data.lastModifiedAt,
    protocolId: data.protocolId,
    isDemo: data.isDemo ?? false,
    importSource: data.importSource,
    data: data.data || undefined,
    images: data.images || {},
    metadata: data.metadata || { unit: '' },
  } as LabSample;
}

interface QuerySpec {
  key: string;
  field: 'userId' | 'sharedWithLabId';
  value: string;
}

/** The queries a scope needs, and which rows to keep from them. */
function querySpecs(uid: string, s: SampleScopeQuery): { specs: QuerySpec[]; keep: (x: LabSample) => boolean } {
  const mine: QuerySpec = { key: `u:${uid}`, field: 'userId', value: uid };
  const lab = (id: string): QuerySpec => ({ key: `l:${id}`, field: 'sharedWithLabId', value: id });
  switch (s.scope) {
    case 'mine': return { specs: [mine], keep: () => true };
    case 'lab': return { specs: s.labId ? [lab(s.labId)] : [], keep: () => true };
    case 'shared': return { specs: s.labIds.map(lab), keep: x => x.userId !== uid };
    case 'all': return { specs: [mine, ...s.labIds.map(lab)], keep: () => true };
  }
}

const millis = (v: unknown) => toDate(v)?.getTime() ?? 0;

const isIndexError = (err: { code?: string; message: string }) =>
  err.code === 'failed-precondition' || /requires an index|index is (currently )?building/i.test(err.message);

interface QueryResult {
  rows: LabSample[];
  /** The limit these rows were fetched with. */
  limit: number;
}

export function useSamples(
  user: User | null,
  scopeQuery: SampleScopeQuery,
  options: UseSamplesOptions = {},
): UseSamplesResult {
  const pageSize = options.pageSize ?? PAGE_SIZE;
  const uid = user?.uid ?? null;
  const labKey = scopeQuery.labIds.join(',');
  const { specs, keep } = useMemo(
    () => (uid ? querySpecs(uid, { ...scopeQuery, labIds: labKey ? labKey.split(',') : [] }) : { specs: [], keep: () => true }),
    // Keyed by content: labIds is a fresh array on each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, scopeQuery.scope, scopeQuery.labId, labKey],
  );
  const specKey = specs.map(s => s.key).join('|');

  // Set from Firestore callbacks only; everything else is derived from it, so
  // switching scope never shows the previous scope's rows or state.
  const [indexMissing, setIndexMissing] = useState(false);
  const order: SampleOrder = options.order === 'createdAt' && !indexMissing ? 'createdAt' : 'measuredAt';
  const [hubIndexMissing, setHubIndexMissing] = useState(false);
  const hub = options.hub && !hubIndexMissing ? options.hub : null;
  const queryKey = `${uid}|${specKey}|${order}|${hub ?? 'any'}`;
  const [paging, setPaging] = useState({ key: queryKey, limit: pageSize });
  const currentLimit = paging.key === queryKey ? paging.limit : pageSize;
  const [results, setResults] = useState<Record<string, QueryResult>>({});
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);

  const active = !!uid && scopeQuery.ready && specs.length > 0;

  useEffect(() => {
    if (!active) return;
    const col = collection(db, 'samples');
    const unsubs = specs.map(spec => {
      const q: Query<DocumentData> = query(
        col,
        where(spec.field, '==', spec.value),
        ...(hub ? [HUB_TYPES[hub].length === 1 ? where('sampleType', '==', HUB_TYPES[hub][0]) : where('sampleType', 'in', HUB_TYPES[hub])] : []),
        orderBy(order, 'desc'),
        limit(currentLimit),
      );
      const resultKey = `${queryKey}#${spec.key}`;
      return onSnapshot(
        q,
        snap => setResults(prev => {
          // Keep only this scope's results.
          const next: Record<string, QueryResult> = {};
          for (const [k, v] of Object.entries(prev)) if (k.startsWith(`${queryKey}#`)) next[k] = v;
          next[resultKey] = { rows: snap.docs.map(d => mapDoc(d.id, d.data())), limit: currentLimit };
          return next;
        }),
        err => {
          if (hub && isIndexError(err)) {
            // The per-hub index isn't deployed yet: load every type and let
            // the caller filter, as before.
            console.warn('samples by sampleType needs an index; loading all types');
            setHubIndexMissing(true);
            return;
          }
          if (order === 'createdAt' && isIndexError(err)) {
            // The "newest added" index isn't deployed yet: use measured date.
            console.warn('samples by createdAt needs an index; falling back to measuredAt');
            setIndexMissing(true);
            return;
          }
          console.error('Error fetching samples:', err);
          setFailure({
            key: queryKey,
            message: isIndexError(err)
              ? 'Database index is building. Please wait a few minutes and refresh.'
              : 'Failed to fetch samples.',
          });
        },
      );
    });
    return () => unsubs.forEach(u => u());
    // specs is keyed by specKey (part of queryKey).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, queryKey, currentLimit]);

  const error = failure?.key === queryKey ? failure.message : null;
  const current = specs.map(spec => results[`${queryKey}#${spec.key}`]);
  const allReceived = current.every(Boolean);
  const loading = !!uid && (!scopeQuery.ready || (specs.length > 0 && !allReceived && !error));
  const loadingMore = !loading && !error && current.some(r => r && r.limit < currentLimit);

  const { samples, anyFull } = useMemo(() => {
    const seen = new Map<string, LabSample>();
    let full = false;
    if (active) {
      for (const r of current) {
        if (!r) continue;
        if (r.rows.length >= r.limit) full = true;
        for (const row of r.rows) if (keep(row)) seen.set(row.id!, row);
      }
    }
    const merged = [...seen.values()].sort((a, b) => millis(b[order]) - millis(a[order]));
    return { samples: merged.slice(0, currentLimit), anyFull: full || merged.length > currentLimit };
    // current is derived from results + queryKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, results, queryKey, keep, currentLimit, order]);

  const loadMore = useCallback(() => {
    setPaging({ key: queryKey, limit: currentLimit + pageSize });
  }, [queryKey, currentLimit, pageSize]);

  return {
    samples,
    loading,
    loadingMore,
    error,
    atLimit: anyFull,
    hasMore: anyFull,
    loadMore,
    order,
    hubFiltered: !!hub,
  };
}
