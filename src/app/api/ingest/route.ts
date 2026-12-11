// POST /api/ingest — automated import from instruments, middleware or sync jobs.
//
// Auth:   Authorization: Bearer dvk_…   (created in the app: "Instrument API keys")
//         The key decides the owner, optional lab sharing and optional protocol;
//         the request body cannot override them.
//
// Body, either:
//   multipart/form-data with one or more `file` fields (DeNovix .csv/.txt/.tsv/.xlsx/.xls exports)
//   application/json  { "samples": [ { "sampleName": "...", ... } ] }   (see src/lib/ingestJson.ts)
//
// Each file (or the JSON body) is imported atomically and only once: identical
// content sent again with the same key owner returns status "duplicate".

import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { getAdminDb, AdminNotConfiguredError } from '@/lib/firebaseAdmin';
import { hashIngestKey, isWellFormedIngestKey } from '@/lib/ingestKeys';
import { parseExportContents, isSupportedExport } from '@/lib/parsers';
import { buildSampleFromRow, isValidRow, isValidTimeZone, type NewSample } from '@/lib/sampleBuilder';
import { validateJsonSample, buildSampleFromJson, type JsonSampleInput } from '@/lib/ingestJson';
import { resolveSharing, writeSamples, sha256, MAX_SAMPLES_PER_BATCH, type IngestTarget } from '@/lib/server/ingestCore';
import type { IngestKey } from '@/types';

export const runtime = 'nodejs';

const MAX_BODY_BYTES = 4.5 * 1024 * 1024; // under Netlify's 6 MB function payload limit
const MAX_SAMPLES_PER_UNIT = MAX_SAMPLES_PER_BATCH;
const MAX_FILES = 10;

type UnitStatus = 'imported' | 'duplicate' | 'rejected';
interface UnitResult {
  source: string;
  status: UnitStatus;
  sampleIds?: string[];
  skippedRows?: number;
  errors?: string[];
}

interface KeyContext {
  keyId: string;
  key: IngestKey;
  target: IngestTarget;
}

const json = (body: unknown, status: number) => Response.json(body, { status });

// ─── Auth ──────────────────────────────────────────────────────────────────────

async function resolveKey(db: Firestore, req: Request): Promise<KeyContext | null> {
  const auth = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(auth);
  if (!match || !isWellFormedIngestKey(match[1])) return null;

  const keyId = await hashIngestKey(match[1]);
  const snap = await db.collection('ingestKeys').doc(keyId).get();
  if (!snap.exists) return null;
  const key = snap.data() as IngestKey;

  // Re-checked on every request: the key's owner may have deleted the
  // protocol or left the lab since creating it.
  const { protocol, shareWithLabId } = await resolveSharing(db, key.userId, key.labId, key.protocolId);

  return {
    keyId,
    key,
    target: {
      userId: key.userId,
      importSource: { via: 'api', keyId, keyName: key.name },
      protocol,
      shareWithLabId,
      timeZone: isValidTimeZone(key.timeZone) ? key.timeZone : 'UTC',
    },
  };
}

// ─── Writing ───────────────────────────────────────────────────────────────────

async function writeUnit(
  db: Firestore,
  ctx: KeyContext,
  source: string,
  contentHash: string,
  samples: NewSample[],
  skippedRows: number,
): Promise<UnitResult> {
  const target: IngestTarget = {
    ...ctx.target,
    importSource: { via: 'api', keyId: ctx.keyId, keyName: ctx.key.name, fileName: source },
  };
  const outcome = await writeSamples(db, target, contentHash, samples);
  return outcome.status === 'imported'
    ? { source, status: 'imported', sampleIds: outcome.sampleIds, skippedRows }
    : { source, status: 'duplicate', sampleIds: outcome.sampleIds };
}

// ─── Body handlers ─────────────────────────────────────────────────────────────

async function handleFiles(db: Firestore, ctx: KeyContext, req: Request): Promise<UnitResult[] | Response> {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: 'Could not read multipart body' }, 400);
  }
  const files = form.getAll('file').filter((f): f is File => typeof f !== 'string');
  if (files.length === 0) return json({ error: 'No "file" fields in the form data' }, 400);
  if (files.length > MAX_FILES) return json({ error: `At most ${MAX_FILES} files per request` }, 413);

  const results: UnitResult[] = [];
  for (const file of files) {
    const name = file.name || 'upload';
    if (!isSupportedExport(name)) {
      results.push({ source: name, status: 'rejected', errors: ['Unsupported file type; send .csv, .txt, .tsv, .xlsx or .xls'] });
      continue;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());

    let rows: ReturnType<typeof parseExportContents>;
    try {
      rows = parseExportContents(name, bytes);
    } catch {
      results.push({ source: name, status: 'rejected', errors: ['File could not be parsed'] });
      continue;
    }
    const validRows = rows.filter(isValidRow);
    if (validRows.length === 0) {
      results.push({ source: name, status: 'rejected', errors: ['No recognisable sample rows; is this a DeNovix export with standard headers?'] });
      continue;
    }
    if (validRows.length > MAX_SAMPLES_PER_UNIT) {
      results.push({ source: name, status: 'rejected', errors: [`Too many samples in one file (max ${MAX_SAMPLES_PER_UNIT})`] });
      continue;
    }

    const now = new Date();
    const samples = validRows.map(row => buildSampleFromRow(row, {
      userId: ctx.key.userId,
      fileName: name,
      fallbackMeasuredAt: now,
      protocol: ctx.target.protocol,
      timeZone: ctx.target.timeZone,
    }).sample);

    const contentHash = sha256(bytes);
    try {
      results.push(await writeUnit(db, ctx, name, contentHash, samples, rows.length - validRows.length));
    } catch (err) {
      // Each file is its own batch, so earlier files in this request stay saved.
      console.error(`Ingest of ${name} failed:`, err);
      results.push({ source: name, status: 'rejected', errors: ['Server error while saving this file; nothing from it was saved. Retry later.'] });
    }
  }
  return results;
}

async function handleJson(db: Firestore, ctx: KeyContext, req: Request): Promise<UnitResult[] | Response> {
  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return json({ error: 'Request body too large' }, 413);

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Body is not valid JSON' }, 400);
  }
  const samples = (body as { samples?: unknown } | null)?.samples;
  if (!Array.isArray(samples) || samples.length === 0) return json({ error: 'Body must be { "samples": [ ... ] } with at least one sample' }, 400);
  if (samples.length > MAX_SAMPLES_PER_UNIT) return json({ error: `At most ${MAX_SAMPLES_PER_UNIT} samples per request` }, 413);

  const errors = samples.flatMap((s, i) => validateJsonSample(s).map(e => `samples[${i}]: ${e}`));
  if (errors.length) return [{ source: 'json', status: 'rejected', errors: errors.slice(0, 50) }];

  const now = new Date();
  const built = (samples as JsonSampleInput[]).map(s => buildSampleFromJson(s, { userId: ctx.key.userId, protocol: ctx.target.protocol, now, timeZone: ctx.target.timeZone }));
  const contentHash = sha256(JSON.stringify(samples));
  return [await writeUnit(db, ctx, 'json', contentHash, built, 0)];
}

// ─── Entry point ───────────────────────────────────────────────────────────────

export async function POST(req: Request) {
  let db: Firestore;
  try {
    db = getAdminDb();
  } catch (err) {
    if (err instanceof AdminNotConfiguredError) {
      console.error(err.message);
      return json({ error: 'Ingest is not configured on this server' }, 503);
    }
    throw err;
  }

  const ctx = await resolveKey(db, req);
  if (!ctx) {
    return json({ error: 'Missing or invalid API key' }, 401);
  }

  const contentType = req.headers.get('content-type') ?? '';
  const length = Number(req.headers.get('content-length') ?? NaN);
  if (length > MAX_BODY_BYTES) return json({ error: 'Request body too large' }, 413);

  let results: UnitResult[] | Response;
  try {
    if (contentType.startsWith('multipart/form-data')) {
      if (!Number.isFinite(length)) return json({ error: 'Content-Length is required for file uploads' }, 411);
      results = await handleFiles(db, ctx, req);
    } else if (contentType.startsWith('application/json')) {
      results = await handleJson(db, ctx, req);
    } else {
      return json({ error: 'Use multipart/form-data (file uploads) or application/json' }, 415);
    }
  } catch (err) {
    console.error('Ingest failed:', err);
    return json({ error: 'Import failed; nothing was saved' }, 500);
  }
  if (results instanceof Response) return results;

  await db.collection('ingestKeys').doc(ctx.keyId).update({ lastUsedAt: FieldValue.serverTimestamp() }).catch(() => {});

  const imported = results.reduce((n, r) => n + (r.status === 'imported' ? r.sampleIds!.length : 0), 0);
  const status = results.some(r => r.status === 'imported') ? 201
    : results.some(r => r.status === 'duplicate') ? 200
    : 422;
  return json({ imported, results }, status);
}
