// Pure helpers behind the dashboard: weekly activity, import batches and QC
// alerts, computed from a list of recently added samples.
import type { ImportSource, LabSample, QCViolation } from '@/types';

type TimestampLike = Date | { seconds: number; nanoseconds?: number } | null | undefined;

export function toDate(v: unknown): Date | null {
  if (v instanceof Date) return v;
  const t = v as TimestampLike;
  if (t && typeof t === 'object' && 'seconds' in t) return new Date(t.seconds * 1000 + (t.nanoseconds ?? 0) / 1e6);
  return null;
}

const DAY = 86_400_000;
const WEEK = 7 * DAY;

/** Monday 00:00 local time of the week containing `d`. */
export function startOfWeek(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export interface WeekBucket { start: Date; count: number }

/** Samples added per week for the last `weeks` weeks, oldest first; the last bucket is this week. */
export function addedPerWeek(samples: Pick<LabSample, 'createdAt'>[], weeks: number, now = new Date()): WeekBucket[] {
  const thisWeek = startOfWeek(now).getTime();
  const buckets: WeekBucket[] = Array.from({ length: weeks }, (_, i) => ({
    // Week starts are computed from dates, not by subtracting 7×24h, so DST shifts don't skew them.
    start: startOfWeek(new Date(thisWeek - (weeks - 1 - i) * WEEK + 3 * DAY)),
    count: 0,
  }));
  const first = buckets[0].start.getTime();
  for (const s of samples) {
    const t = toDate(s.createdAt)?.getTime();
    if (t === undefined || t < first) continue;
    let i = buckets.length - 1;
    while (i > 0 && t < buckets[i].start.getTime()) i--;
    buckets[i].count++;
  }
  return buckets;
}

export const addedSince = (samples: Pick<LabSample, 'createdAt'>[], days: number, now = new Date()) =>
  samples.filter(s => (toDate(s.createdAt)?.getTime() ?? 0) >= now.getTime() - days * DAY).length;

/** Mean viability (%) of the `n` most recently measured cell counts, or null. */
export function meanViability(samples: LabSample[], n = 20): { mean: number; count: number } | null {
  const vals = samples
    .filter(s => s.sampleType === 'cell-count' && typeof s.metadata?.cellCountData?.viability === 'number')
    .sort((a, b) => (toDate(b.measuredAt)?.getTime() ?? 0) - (toDate(a.measuredAt)?.getTime() ?? 0))
    .slice(0, n)
    .map(s => s.metadata.cellCountData!.viability);
  if (vals.length === 0) return null;
  return { mean: vals.reduce((a, b) => a + b, 0) / vals.length, count: vals.length };
}

export function latestMeasured(samples: LabSample[]): Date | null {
  let best: Date | null = null;
  for (const s of samples) {
    const d = toDate(s.measuredAt);
    if (d && (!best || d > best)) best = d;
  }
  return best;
}

// ─── Import batches ────────────────────────────────────────────────────────────

export interface ImportBatch {
  key: string;
  source: ImportSource | null;
  /** The newest addition time in the batch. */
  addedAt: Date | null;
  samples: LabSample[];
  cell: number;
  quant: number;
  /** Samples in the batch owned by someone else (shared into a lab). */
  fromOthers: boolean;
  ownerId: string;
}

// Rows written in one go share a server timestamp, but a cloud-folder sync
// can split a file over a few runs, so rows from the same file within this
// window belong to one batch.
const BATCH_WINDOW_MS = 10 * 60_000;

const sourceKey = (s: LabSample) => {
  const src = s.importSource;
  if (!src) return `none:${s.userId}`;
  switch (src.via) {
    case 'upload': return `upload:${s.userId}:${src.fileName}`;
    case 'api': return `api:${src.keyId}:${src.fileName ?? ''}`;
    case 'cloud-folder': return `folder:${src.sourceId}:${src.fileId}`;
  }
};

/** Groups samples (newest added first) into import batches, newest first. */
export function groupImports(samples: LabSample[], myUid: string, maxBatches = 8): ImportBatch[] {
  const sorted = [...samples].sort((a, b) => (toDate(b.createdAt)?.getTime() ?? 0) - (toDate(a.createdAt)?.getTime() ?? 0));
  const batches: ImportBatch[] = [];
  const open = new Map<string, ImportBatch>();
  for (const s of sorted) {
    const t = toDate(s.createdAt);
    const k = sourceKey(s);
    let b = open.get(k);
    // Samples without a source (older manual uploads) only group with the same write.
    const window = s.importSource ? BATCH_WINDOW_MS : 1_000;
    const oldest = b?.samples[b.samples.length - 1];
    const oldestT = oldest ? toDate(oldest.createdAt)?.getTime() : undefined;
    if (!b || !t || oldestT === undefined || oldestT - t.getTime() > window) {
      if (batches.length >= maxBatches) continue;
      b = { key: `${k}@${t?.getTime() ?? 0}`, source: s.importSource ?? null, addedAt: t, samples: [], cell: 0, quant: 0, fromOthers: false, ownerId: s.userId };
      batches.push(b);
      open.set(k, b);
    }
    b.samples.push(s);
    if (s.sampleType === 'cell-count' || s.sampleType === 'image') b.cell++; else b.quant++;
    if (s.userId !== myUid) b.fromOthers = true;
  }
  return batches;
}

// ─── QC alerts ─────────────────────────────────────────────────────────────────

export interface QCAlert {
  sample: LabSample;
  /** Most important first: failures, then warnings, then instrument flags. */
  messages: string[];
  severity: 'fail' | 'warning';
}

/**
 * Samples needing review: QC-limit violations (via `evaluate`, which knows
 * which profile applies to each sample) plus flags the instrument wrote into
 * the export. Newest added first.
 */
export function qcAlerts(samples: LabSample[], evaluate: (s: LabSample) => QCViolation[], max = 6): { alerts: QCAlert[]; total: number; flagged: Set<string> } {
  const all: QCAlert[] = [];
  for (const s of samples) {
    const v = evaluate(s);
    const instrument = (s.alerts ?? []).filter(a => typeof a === 'string' && a.trim());
    if (v.length === 0 && instrument.length === 0) continue;
    const fails = v.filter(x => x.severity === 'fail');
    all.push({
      sample: s,
      messages: [...fails, ...v.filter(x => x.severity !== 'fail')].map(x => x.message).concat(instrument),
      severity: fails.length > 0 ? 'fail' : 'warning',
    });
  }
  all.sort((a, b) => (toDate(b.sample.createdAt)?.getTime() ?? 0) - (toDate(a.sample.createdAt)?.getTime() ?? 0));
  return { alerts: all.slice(0, max), total: all.length, flagged: new Set(all.map(a => a.sample.id!)) };
}

// ─── Formatting ────────────────────────────────────────────────────────────────

export function timeAgo(d: Date | null, now = new Date()): string {
  if (!d) return '';
  const s = Math.round((now.getTime() - d.getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const days = Math.floor(s / 86400);
  if (days < 7) return `${days} d ago`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

/** 1,284 · 12.9K · 4.2M */
export const compact = (n: number) =>
  n < 10_000 ? n.toLocaleString() : new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n);
