// Attaches per-sample files from a cloud folder (CellDrop channel images and
// sample-report PDFs) to the samples imported from the folder's CSV reports.
// See src/lib/sampleFiles.ts for the naming scheme and matching rules.
//
// A file whose sample isn't in Data Vault yet (the CSV arrives later, or
// failed) is left unseen and checked again on each run; it is only noted in
// seen/{shard}.p so we can give up on it after a week. Matching costs one
// Firestore query per sample and nothing is downloaded until a match exists.
import 'server-only';
import { FieldPath, FieldValue, type DocumentReference, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { getDownloadURL } from 'firebase-admin/storage';
import { getAdminBucket } from '@/lib/firebaseAdmin';
import { fileMatchesSample, parseSampleFileName, type ParsedSampleFile } from '@/lib/sampleFiles';
import type { FolderProvider, RemoteFile } from './folderProvider';

const MAX_SAMPLE_FILE_BYTES = 25 * 1024 * 1024;
const GIVE_UP_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

const CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

export interface SampleFile {
  file: RemoteFile;
  parsed: ParsedSampleFile;
}

export const asSampleFile = (file: RemoteFile): SampleFile | null => {
  const parsed = parseSampleFileName(file.name);
  return parsed ? { file, parsed } : null;
};

/** Finds a user's samples for a file, with one cached query per result ID set. */
export function sampleMatcher(db: Firestore, userId: string) {
  const cache = new Map<string, Promise<QueryDocumentSnapshot[]>>();
  return async (parsed: ParsedSampleFile): Promise<QueryDocumentSnapshot[]> => {
    // The CSV parser stores numeric-looking IDs as numbers, so look for both
    // forms. 30 is Firestore's limit for 'in'.
    const ids = parsed.resultIds.flatMap(id => [id, Number(id)]).slice(0, 30);
    const key = parsed.resultIds.join(',');
    let docs = cache.get(key);
    if (!docs) {
      docs = db.collection('samples')
        .where('userId', '==', userId)
        .where(new FieldPath('metadata', 'Result ID'), 'in', ids)
        .limit(50)
        .get()
        .then(s => s.docs);
      cache.set(key, docs);
    }
    return (await docs).filter(d => fileMatchesSample(parsed, d.get('metadata')));
  };
}

export interface AttachOutcome {
  /** False when the file is still waiting for its sample; it stays unseen. */
  handled: boolean;
  attached: number;
  error?: string;
}

export async function attachSampleFile(
  db: Firestore,
  seenRef: DocumentReference,
  provider: FolderProvider,
  { file, parsed }: SampleFile,
  findSamples: ReturnType<typeof sampleMatcher>,
  waitingSince: number | undefined,
): Promise<AttachOutcome> {
  const done = async (error?: string): Promise<AttachOutcome> => {
    await seenRef.set({ f: { [file.id]: file.fingerprint }, p: { [file.id]: FieldValue.delete() } }, { merge: true });
    return { handled: true, attached: 0, error };
  };

  const samples = await findSamples(parsed);
  if (samples.length === 0) {
    if (waitingSince && Date.now() - waitingSince > GIVE_UP_AFTER_MS) {
      return done(`No sample with result ID ${parsed.resultIds[0]} from this instrument at that time; add its CSV report to the folder, then sync again`);
    }
    if (!waitingSince) await seenRef.set({ p: { [file.id]: Date.now() } }, { merge: true });
    return { handled: false, attached: 0 };
  }

  if ((file.size ?? 0) > MAX_SAMPLE_FILE_BYTES) return done('File is larger than 25 MB');

  const bytes = Buffer.from(await provider.download(file));
  const bucket = getAdminBucket();
  const contentType = CONTENT_TYPES[parsed.extension] ?? 'application/octet-stream';

  const urls = await Promise.all(samples.map(async s => {
    // Same path scheme as uploads from the browser.
    const object = bucket.file(`samples/${s.id}/${parsed.tag}_${file.name}`);
    await object.save(bytes, { contentType, resumable: false });
    return getDownloadURL(object);
  }));

  const batch = db.batch();
  samples.forEach((s, i) => batch.update(s.ref, { [`images.${parsed.tag}`]: urls[i] }));
  batch.set(seenRef, { f: { [file.id]: file.fingerprint }, p: { [file.id]: FieldValue.delete() } }, { merge: true });
  await batch.commit();
  return { handled: true, attached: samples.length };
}
