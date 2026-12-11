// Google Drive folder sync.
//
// Each connected folder (driveSources/{folderId}) is polled: the folder is
// listed, and any supported export whose content fingerprint (md5) differs
// from the last one imported is downloaded and parsed. Only rows not already
// imported from that file are written, so instruments that append to one
// export file over the day work too.
//
// We do not use Drive's modifiedTime as a cursor: Drive for desktop can keep
// a file's original local modification time, so a late-syncing file could be
// older than the cursor and be missed. Fingerprints catch every file.
//
// Bookkeeping, all server-only:
//   driveSources/{folderId}/seen/{uid}_{shard}   { f: { fileId: md5 } }   which file versions are done
//   driveSources/{folderId}/files/{uid}_{fileId} { rowHashes: [...] }     which rows of a file are imported
// Bookkeeping is written in the same batch as the samples, so a crash or
// timeout never loses or duplicates rows; the next run carries on.
import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { FieldValue, Timestamp, type DocumentReference, type Firestore, type WriteBatch } from 'firebase-admin/firestore';
import { parseExportContents, isSupportedExport } from '@/lib/parsers';
import { buildSampleFromRow, isValidRow, isValidTimeZone } from '@/lib/sampleBuilder';
import { MAX_SAMPLES_PER_BATCH, resolveSharing, sha256, writeSamples, type IngestTarget } from './ingestCore';
import { DriveAccessError, downloadFile, listFolderFiles, driveServiceAccountEmail, type DriveFile } from './googleDrive';
import type { DriveSource } from '@/types';

const MAX_FILE_BYTES = 4.5 * 1024 * 1024;
const LEASE_MS = 90_000;
const SEEN_SHARDS = 16;
const MAX_FILE_ERRORS = 10;
export const VERIFY_PREFIX = 'datavault-';

// ─── Configuration & verification ──────────────────────────────────────────────

export class DriveSyncNotConfiguredError extends Error {}

function syncSecret(): string {
  const secret = process.env.DRIVE_SYNC_SECRET?.trim();
  if (!secret || secret.length < 32) {
    throw new DriveSyncNotConfiguredError('DRIVE_SYNC_SECRET is missing or shorter than 32 characters');
  }
  return secret;
}

/** True when the request carries the scheduler's shared secret. */
export function isSchedulerRequest(req: Request): boolean {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '');
  if (!match) return false;
  const a = Buffer.from(match[1]);
  const b = Buffer.from(syncSecret());
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The code a user must put in a file name inside the folder to prove they
 * control it. Derived from the secret, the user and the folder, so it needs
 * no storage and cannot be reused for another user or folder.
 */
export function verificationCode(userId: string, folderId: string): string {
  const mac = createHmac('sha256', syncSecret()).update(`drive-verify:${userId}:${folderId}`).digest('hex');
  return VERIFY_PREFIX + mac.slice(0, 12);
}

export function driveConfigStatus(): { configured: boolean; serviceAccountEmail: string | null; problem?: string } {
  try {
    syncSecret();
    return { configured: true, serviceAccountEmail: driveServiceAccountEmail() };
  } catch (err) {
    return { configured: false, serviceAccountEmail: null, problem: (err as Error).message };
  }
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

const shardOf = (fileId: string) => {
  let h = 0;
  for (let i = 0; i < fileId.length; i++) h = (h * 31 + fileId.charCodeAt(i)) >>> 0;
  return h % SEEN_SHARDS;
};

/** md5 for uploaded files; Google-native files have none, so fall back to time + size. */
const fingerprint = (f: DriveFile) => f.md5Checksum ?? `${f.modifiedTime}:${f.size ?? ''}`;

const isImportable = (f: DriveFile) =>
  !f.mimeType.startsWith('application/vnd.google-apps.') &&
  !f.name.toLowerCase().startsWith(VERIFY_PREFIX) &&
  isSupportedExport(f.name);

/** Stable per-row keys; repeated identical rows get distinct keys by occurrence. */
function rowKeys(rows: { rawRow?: unknown }[]): string[] {
  const counts = new Map<string, number>();
  return rows.map(r => {
    const h = sha256(JSON.stringify(r.rawRow ?? r)).slice(0, 20);
    const n = (counts.get(h) ?? 0) + 1;
    counts.set(h, n);
    return `${h}#${n}`;
  });
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 300);

// ─── One file ──────────────────────────────────────────────────────────────────

interface FileOutcome { imported: number; error?: string }

async function importDriveFile(
  db: Firestore,
  sourceRef: DocumentReference,
  source: DriveSource,
  baseTarget: Omit<IngestTarget, 'importSource'>,
  file: DriveFile,
): Promise<FileOutcome> {
  const seenRef = sourceRef.collection('seen').doc(`${source.userId}_${shardOf(file.id)}`);
  const fileRef = sourceRef.collection('files').doc(`${source.userId}_${file.id}`);
  const markSeen = (batch: WriteBatch) =>
    batch.set(seenRef, { f: { [file.id]: fingerprint(file) } }, { merge: true });
  const markSeenNow = async (error?: string): Promise<FileOutcome> => {
    const b = db.batch();
    markSeen(b);
    await b.commit();
    return { imported: 0, error };
  };

  if (Number(file.size ?? 0) > MAX_FILE_BYTES) return markSeenNow('File is larger than 4.5 MB');

  const bytes = await downloadFile(file.id);
  let rows: ReturnType<typeof parseExportContents>;
  try {
    rows = parseExportContents(file.name, bytes);
  } catch {
    return markSeenNow('File could not be parsed');
  }
  if (rows.length === 0) return markSeenNow();

  const keys = rowKeys(rows);
  const valid = rows.map((row, i) => ({ row, key: keys[i] })).filter(({ row }) => isValidRow(row));
  if (valid.length === 0) return markSeenNow('No recognisable sample rows; is this a DeNovix export with standard headers?');

  const done = new Set<string>((await fileRef.get()).get('rowHashes') ?? []);
  const pending = valid.filter(v => !done.has(v.key));
  if (pending.length === 0) return markSeenNow();

  const target: IngestTarget = {
    ...baseTarget,
    importSource: { via: 'google-drive', driveSourceId: sourceRef.id, folderName: source.folderName, fileId: file.id, fileName: file.name },
  };
  const fallbackMeasuredAt = new Date(file.modifiedTime);

  let imported = 0;
  for (let i = 0; i < pending.length; i += MAX_SAMPLES_PER_BATCH) {
    const chunk = pending.slice(i, i + MAX_SAMPLES_PER_BATCH);
    const isLast = i + MAX_SAMPLES_PER_BATCH >= pending.length;
    const chunkKeys = chunk.map(c => c.key);
    const bookkeeping = (batch: WriteBatch) => {
      batch.set(fileRef, { fileName: file.name, rowHashes: FieldValue.arrayUnion(...chunkKeys) }, { merge: true });
      if (isLast) markSeen(batch);
    };
    const samples = chunk.map(({ row }) => buildSampleFromRow(row, {
      userId: source.userId,
      fileName: file.name,
      fallbackMeasuredAt,
      protocol: target.protocol,
      timeZone: target.timeZone,
    }).sample);

    const outcome = await writeSamples(db, target, sha256(`drive:${file.id}:${chunkKeys.join(',')}`), samples, bookkeeping);
    if (outcome.status === 'imported') {
      imported += samples.length;
    } else {
      // These rows were saved by an earlier run whose bookkeeping did not land; record it now.
      const b = db.batch();
      bookkeeping(b);
      await b.commit();
    }
  }
  return { imported };
}

// ─── One folder ────────────────────────────────────────────────────────────────

export interface SyncResult {
  sourceId: string;
  status: 'synced' | 'busy' | 'missing' | 'failed';
  imported: number;
  filesProcessed: number;
  /** More files are waiting; they will be picked up by the next run. */
  more: boolean;
  error?: string;
}

/** Claims the folder for this run so overlapping runs never import the same file twice. */
async function acquireLease(db: Firestore, ref: DocumentReference): Promise<DriveSource | 'busy' | 'missing'> {
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return 'missing';
    const lease = snap.get('leaseUntil') as Timestamp | null | undefined;
    if (lease && lease.toMillis() > Date.now()) return 'busy';
    tx.update(ref, { leaseUntil: Timestamp.fromMillis(Date.now() + LEASE_MS) });
    return snap.data() as DriveSource;
  });
}

export async function syncSource(db: Firestore, sourceId: string, deadline: number): Promise<SyncResult> {
  const ref = db.collection('driveSources').doc(sourceId);
  const source = await acquireLease(db, ref);
  if (source === 'busy' || source === 'missing') {
    return { sourceId, status: source, imported: 0, filesProcessed: 0, more: false };
  }

  let imported = 0;
  let filesProcessed = 0;
  let more = false;
  const fileErrors: { fileName: string; error: string }[] = [];
  // Newest file handled this run, even if it held no samples (e.g. the
  // instrument's "Send Test File"), so users can confirm the whole chain works.
  let lastFile: DriveFile | null = null;

  try {
    const { protocol, shareWithLabId } = await resolveSharing(db, source.userId, source.labId, source.protocolId);
    const baseTarget = {
      userId: source.userId,
      protocol,
      shareWithLabId,
      timeZone: isValidTimeZone(source.timeZone) ? source.timeZone : 'UTC',
    };

    const files = (await listFolderFiles(source.folderId)).filter(isImportable);

    const shardRefs = Array.from({ length: SEEN_SHARDS }, (_, i) => ref.collection('seen').doc(`${source.userId}_${i}`));
    const seen: Record<string, string> = {};
    for (const snap of await db.getAll(...shardRefs)) Object.assign(seen, snap.get('f') ?? {});

    const todo = files
      .filter(f => seen[f.id] !== fingerprint(f))
      .sort((a, b) => a.modifiedTime.localeCompare(b.modifiedTime));

    for (const file of todo) {
      if (Date.now() > deadline) { more = true; break; }
      try {
        const outcome = await importDriveFile(db, ref, source, baseTarget, file);
        imported += outcome.imported;
        if (outcome.error) fileErrors.push({ fileName: file.name, error: outcome.error });
      } catch (err) {
        // Leave the file unseen so the next run retries it.
        if (err instanceof DriveAccessError) throw err;
        console.error(`Drive sync: ${file.name} in ${sourceId} failed:`, err);
        fileErrors.push({ fileName: file.name, error: 'Temporary error; will retry' });
      }
      filesProcessed++;
      lastFile = file;
    }

    await ref.update({
      lastSyncAt: FieldValue.serverTimestamp(),
      lastSuccessAt: FieldValue.serverTimestamp(),
      lastError: null,
      lastFileErrors: fileErrors.slice(0, MAX_FILE_ERRORS),
      lastImportedCount: imported,
      totalImported: FieldValue.increment(imported),
      ...(lastFile ? { lastFileReceived: { fileName: lastFile.name, at: FieldValue.serverTimestamp() } } : {}),
      leaseUntil: null,
    });
    return { sourceId, status: 'synced', imported, filesProcessed, more };
  } catch (err) {
    const message = err instanceof DriveAccessError
      ? `Data Vault can no longer see this folder. Share it with ${driveServiceAccountEmail()} (Viewer) to resume.`
      : errorMessage(err);
    console.error(`Drive sync of ${sourceId} failed:`, err);
    await ref.update({
      lastSyncAt: FieldValue.serverTimestamp(),
      lastError: message,
      lastFileErrors: fileErrors.slice(0, MAX_FILE_ERRORS),
      lastImportedCount: imported,
      totalImported: FieldValue.increment(imported),
      leaseUntil: null,
    }).catch(() => {});
    return { sourceId, status: 'failed', imported, filesProcessed, more, error: message };
  }
}

/** Scheduler entry point: sync the least recently synced folders until time runs out. */
export async function syncDueSources(db: Firestore, deadline: number, limit = 50): Promise<SyncResult[]> {
  const snap = await db.collection('driveSources').orderBy('lastSyncAt', 'asc').limit(limit).get();
  const results: SyncResult[] = [];
  for (const doc of snap.docs) {
    if (Date.now() > deadline) break;
    results.push(await syncSource(db, doc.id, deadline));
  }
  return results;
}
