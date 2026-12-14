// Cloud-folder sync engine, shared by Google Drive and OneDrive/SharePoint.
//
// Each connected folder (driveSources/{id}) is polled: the folder is listed
// by its provider, and any supported export whose content fingerprint
// differs from the last one imported is downloaded and parsed. Only rows not
// already imported from that file are written, so instruments that append to
// one export file over the day work too.
//
// We do not use modification times as a cursor: sync clients (Drive for
// desktop, OneDrive) can keep a file's original local time, so a late upload
// could look older than the cursor and be missed. Fingerprints catch every
// file. (Microsoft's delta API is also unavailable below the root of work
// and school drives.)
//
// Per-sample images and PDF reports in the folder are attached to the samples
// those reports created (see sampleFileSync.ts), after the reports themselves.
//
// Bookkeeping, all server-only:
//   driveSources/{id}/seen/{uid}_{shard}   { f: { fileId: fingerprint } }  which file versions are done
//                                          { p: { fileId: millis } }       sample files waiting for their sample
//   driveSources/{id}/files/{uid}_{fileId} { rowHashes: [...] }           which rows of a file are imported
// Bookkeeping is written in the same batch as the samples, so a crash or
// timeout never loses or duplicates rows; the next run carries on.
import 'server-only';
import { FieldValue, Timestamp, type DocumentReference, type Firestore, type WriteBatch } from 'firebase-admin/firestore';
import { parseExportContents, isSupportedExport } from '@/lib/parsers';
import { buildSampleFromRow, isValidRow, isValidTimeZone } from '@/lib/sampleBuilder';
import { MAX_SAMPLES_PER_BATCH, resolveSharing, sha256, writeSamples, type IngestTarget } from './ingestCore';
import { FolderAccessError, type FolderProvider, type RemoteFile } from './folderProvider';
import { VERIFY_PREFIX, googleFolderProvider } from './googleDrive';
import { microsoftFolderProvider } from './microsoftGraph';
import { asSampleFile, attachSampleFile, sampleMatcher } from './sampleFileSync';
import type { DriveSource, FolderProviderId } from '@/types';

const MAX_FILE_BYTES = 4.5 * 1024 * 1024;
const LEASE_MS = 90_000;
const SEEN_SHARDS = 16;
const MAX_FILE_ERRORS = 10;
// Images are several MB each: start one only with this much of the budget left.
const SAMPLE_FILE_TIME_MS = 3_000;

// ─── Providers ─────────────────────────────────────────────────────────────────

export const providerOf = (source: Pick<DriveSource, 'provider'>): FolderProviderId => source.provider ?? 'google';

async function providerFor(db: Firestore, source: DriveSource): Promise<FolderProvider> {
  return providerOf(source) === 'microsoft'
    ? microsoftFolderProvider(db, source)
    : googleFolderProvider(source.folderId);
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

const shardOf = (fileId: string) => {
  let h = 0;
  for (let i = 0; i < fileId.length; i++) h = (h * 31 + fileId.charCodeAt(i)) >>> 0;
  return h % SEEN_SHARDS;
};

const isVerificationFile = (f: RemoteFile) => f.name.toLowerCase().startsWith(VERIFY_PREFIX);
const isImportable = (f: RemoteFile) => !isVerificationFile(f) && isSupportedExport(f.name);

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

async function importFile(
  db: Firestore,
  sourceRef: DocumentReference,
  source: DriveSource,
  provider: FolderProvider,
  baseTarget: Omit<IngestTarget, 'importSource'>,
  file: RemoteFile,
): Promise<FileOutcome> {
  const seenRef = sourceRef.collection('seen').doc(`${source.userId}_${shardOf(file.id)}`);
  const fileRef = sourceRef.collection('files').doc(`${source.userId}_${file.id}`);
  const markSeen = (batch: WriteBatch) =>
    batch.set(seenRef, { f: { [file.id]: file.fingerprint } }, { merge: true });
  const markSeenNow = async (error?: string): Promise<FileOutcome> => {
    const b = db.batch();
    markSeen(b);
    await b.commit();
    return { imported: 0, error };
  };

  if ((file.size ?? 0) > MAX_FILE_BYTES) return markSeenNow('File is larger than 4.5 MB');

  const bytes = await provider.download(file);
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
    importSource: {
      via: 'cloud-folder',
      provider: providerOf(source),
      sourceId: sourceRef.id,
      folderName: source.folderName,
      fileId: file.id,
      fileName: file.name,
    },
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

    const outcome = await writeSamples(db, target, sha256(`folder:${sourceRef.id}:${file.id}:${chunkKeys.join(',')}`), samples, bookkeeping);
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
  /** Images and PDF reports attached to samples. */
  attached: number;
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
    return { sourceId, status: source, imported: 0, attached: 0, filesProcessed: 0, more: false };
  }

  let imported = 0;
  let attached = 0;
  let filesProcessed = 0;
  let more = false;
  const fileErrors: { fileName: string; error: string }[] = [];
  // Newest file handled this run, even if it held no samples (e.g. the
  // instrument's "Send Test File"), so users can confirm the whole chain works.
  let lastFile: RemoteFile | null = null;

  try {
    const { protocol, shareWithLabId } = await resolveSharing(db, source.userId, source.labId, source.protocolId);
    const baseTarget = {
      userId: source.userId,
      protocol,
      shareWithLabId,
      timeZone: isValidTimeZone(source.timeZone) ? source.timeZone : 'UTC',
    };

    const provider = await providerFor(db, source);
    const listed = await provider.listFiles();
    const files = listed.filter(isImportable);
    const sampleFiles = listed.filter(f => !isVerificationFile(f)).map(asSampleFile).filter(f => f !== null);

    const shardRefs = Array.from({ length: SEEN_SHARDS }, (_, i) => ref.collection('seen').doc(`${source.userId}_${i}`));
    const seen: Record<string, string> = {};
    const waiting: Record<string, number> = {};
    for (const snap of await db.getAll(...shardRefs)) {
      Object.assign(seen, snap.get('f') ?? {});
      Object.assign(waiting, snap.get('p') ?? {});
    }

    const todo = files
      .filter(f => seen[f.id] !== f.fingerprint)
      .sort((a, b) => a.modifiedTime.localeCompare(b.modifiedTime));

    for (const file of todo) {
      if (Date.now() > deadline) { more = true; break; }
      try {
        const outcome = await importFile(db, ref, source, provider, baseTarget, file);
        imported += outcome.imported;
        if (outcome.error) fileErrors.push({ fileName: file.name, error: outcome.error });
      } catch (err) {
        // Leave the file unseen so the next run retries it.
        if (err instanceof FolderAccessError) throw err;
        console.error(`Folder sync: ${file.name} in ${sourceId} failed:`, err);
        fileErrors.push({ fileName: file.name, error: 'Temporary error; will retry' });
      }
      filesProcessed++;
      lastFile = file;
    }

    // Then images and PDF reports, now that this run's samples exist.
    if (!more) {
      const findSamples = sampleMatcher(db, source.userId);
      const pendingSampleFiles = sampleFiles
        .filter(f => seen[f.file.id] !== f.file.fingerprint)
        .sort((a, b) => a.file.modifiedTime.localeCompare(b.file.modifiedTime));
      for (const sf of pendingSampleFiles) {
        if (Date.now() > deadline - SAMPLE_FILE_TIME_MS) { more = true; break; }
        const seenRef = ref.collection('seen').doc(`${source.userId}_${shardOf(sf.file.id)}`);
        try {
          const outcome = await attachSampleFile(db, seenRef, provider, sf, findSamples, waiting[sf.file.id]);
          attached += outcome.attached;
          if (outcome.error) fileErrors.push({ fileName: sf.file.name, error: outcome.error });
          if (outcome.handled) {
            filesProcessed++;
            lastFile = sf.file;
          }
        } catch (err) {
          if (err instanceof FolderAccessError) throw err;
          console.error(`Folder sync: ${sf.file.name} in ${sourceId} failed:`, err);
          fileErrors.push({ fileName: sf.file.name, error: 'Temporary error; will retry' });
        }
      }
    }

    await ref.update({
      lastSyncAt: FieldValue.serverTimestamp(),
      lastSuccessAt: FieldValue.serverTimestamp(),
      lastError: null,
      lastFileErrors: fileErrors.slice(0, MAX_FILE_ERRORS),
      lastImportedCount: imported,
      lastAttachedCount: attached,
      totalImported: FieldValue.increment(imported),
      ...(lastFile ? { lastFileReceived: { fileName: lastFile.name, at: FieldValue.serverTimestamp() } } : {}),
      leaseUntil: null,
    });
    return { sourceId, status: 'synced', imported, attached, filesProcessed, more };
  } catch (err) {
    const message = err instanceof FolderAccessError ? err.message : errorMessage(err);
    console.error(`Folder sync of ${sourceId} failed:`, err);
    await ref.update({
      lastSyncAt: FieldValue.serverTimestamp(),
      lastError: message,
      lastFileErrors: fileErrors.slice(0, MAX_FILE_ERRORS),
      lastImportedCount: imported,
      totalImported: FieldValue.increment(imported),
      leaseUntil: null,
    }).catch(() => {});
    return { sourceId, status: 'failed', imported, attached, filesProcessed, more, error: message };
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
