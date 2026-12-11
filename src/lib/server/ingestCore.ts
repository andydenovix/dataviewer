// Server-side import pipeline shared by every automatic source:
// POST /api/ingest (API keys) and Google Drive folder sync.
import 'server-only';
import { createHash } from 'node:crypto';
import { FieldValue, type Firestore, type WriteBatch } from 'firebase-admin/firestore';
import type { ImportSource, Protocol } from '@/types';
import type { NewSample } from '@/lib/sampleBuilder';

/** Firestore allows 500 writes per batch; leave room for log and bookkeeping writes. */
export const MAX_SAMPLES_PER_BATCH = 480;

export type ProtocolRef = Pick<Protocol, 'id' | 'name' | 'application'>;

/** Who owns imported samples and how they are tagged. Built from a key or a Drive source. */
export interface IngestTarget {
  userId: string;
  importSource: ImportSource;
  protocol: ProtocolRef | null;
  shareWithLabId: string | null;
  /** IANA zone for instrument timestamps that carry none. */
  timeZone: string;
}

export const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

/**
 * Checks, at import time, that the protocol still belongs to the user and that
 * the user is still a member of the lab. Anything that fails is dropped rather
 * than trusted, so a stale setting can never write into someone else's data.
 */
export async function resolveSharing(
  db: Firestore,
  userId: string,
  labId: string | null | undefined,
  protocolId: string | null | undefined,
): Promise<{ protocol: ProtocolRef | null; shareWithLabId: string | null }> {
  let protocol: ProtocolRef | null = null;
  if (protocolId) {
    const p = await db.collection('protocols').doc(protocolId).get();
    if (p.exists && p.get('userId') === userId) {
      protocol = { id: p.id, name: p.get('name'), application: p.get('application') };
    }
  }

  let shareWithLabId: string | null = null;
  if (labId) {
    const lab = await db.collection('labs').doc(labId).get();
    const members: unknown = lab.exists ? lab.get('members') : [];
    if (Array.isArray(members) && members.includes(userId)) shareWithLabId = labId;
  }

  return { protocol, shareWithLabId };
}

export type WriteOutcome =
  | { status: 'imported'; sampleIds: string[] }
  | { status: 'duplicate'; sampleIds: string[] };

/**
 * Writes samples atomically together with an ingestLog entry keyed by
 * owner + content hash. If that entry already exists the whole batch fails
 * and the earlier import is reported as a duplicate, so retries never
 * duplicate samples. `extraWrites` adds bookkeeping to the same batch.
 */
export async function writeSamples(
  db: Firestore,
  target: IngestTarget,
  contentHash: string,
  samples: NewSample[],
  extraWrites?: (batch: WriteBatch) => void,
): Promise<WriteOutcome> {
  if (samples.length > MAX_SAMPLES_PER_BATCH) {
    throw new Error(`writeSamples: ${samples.length} samples exceeds ${MAX_SAMPLES_PER_BATCH}`);
  }
  const logRef = db.collection('ingestLog').doc(sha256(`${target.userId}:${contentHash}`));

  const batch = db.batch();
  const sampleIds: string[] = [];
  for (const sample of samples) {
    const ref = db.collection('samples').doc();
    sampleIds.push(ref.id);
    batch.set(ref, {
      ...sample,
      ...(target.shareWithLabId ? { sharedWithLabId: target.shareWithLabId } : {}),
      importSource: target.importSource,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  batch.create(logRef, {
    userId: target.userId,
    importSource: target.importSource,
    contentHash,
    sampleIds,
    createdAt: FieldValue.serverTimestamp(),
  });
  extraWrites?.(batch);

  try {
    await batch.commit();
    return { status: 'imported', sampleIds };
  } catch (err: unknown) {
    // gRPC 6 = ALREADY_EXISTS: this exact content was imported before.
    if ((err as { code?: number })?.code === 6) {
      const prior = await logRef.get();
      return { status: 'duplicate', sampleIds: prior.get('sampleIds') ?? [] };
    }
    throw err;
  }
}
