// Per-sample files written by CellDrop instruments next to the CSV report:
//
//   {SampleName}{ResultID}_{bf|red|green|result}_{Serial}{YYYYMMDDHHMMSS}.png   images
//   {SampleName}{ResultID}_{Serial}{YYYYMMDDHHMMSS}.pdf                         sample report
//
// e.g. Sample_Name168_bf_0709720260731134229.png is result 168 from instrument
// s-07097, created 2026-07-31 13:42:29. Older exports put an underscore
// between the name and the ID (MyCell_97_bf_…); both forms parse.
//
// Files are matched to samples by result ID, instrument serial and created
// time, never by sample name: names are often left as the default or
// renamed in Data Vault afterwards.

export type SampleFileTag = 'bf' | 'red' | 'green' | 'result' | 'report';

export interface ParsedSampleFile {
  tag: SampleFileTag;
  /**
   * Possible result IDs. The ID follows the sample name
   * with no separator, so a name ending in digits ("Cells2" + 168) makes the
   * split ambiguous; the serial and timestamp settle it.
   */
  resultIds: string[];
  /** Instrument serial digits, e.g. "07097" (may be empty). */
  serial: string;
  /** Created time as YYYYMMDDHHMMSS. */
  timestamp: string;
  extension: string;
}

const PATTERN = /^(.*?)(\d+)(?:_(bf|red|green|result))?_(\d{14,})\.(png|jpe?g|webp|pdf)$/i;

export function parseSampleFileName(fileName: string): ParsedSampleFile | null {
  const m = PATTERN.exec(fileName.trim());
  if (!m) return null;
  const [, , idDigits, imageTag, stamp, ext] = m;
  const extension = ext.toLowerCase();
  const isPdf = extension === 'pdf';
  // Images need a channel tag; a tagless PDF is the sample report.
  if (!isPdf && !imageTag) return null;
  const tag: SampleFileTag = isPdf && !imageTag ? 'report' : (imageTag.toLowerCase() as SampleFileTag);

  // Every suffix of the digit run is a possible ID: "2168" → 2168, 168, 68, 8.
  const resultIds: string[] = [];
  for (let i = 0; i < idDigits.length; i++) {
    const s = idDigits.slice(i).replace(/^0+(?=\d)/, '');
    if (!resultIds.includes(s)) resultIds.push(s);
  }

  return {
    tag,
    resultIds,
    serial: stamp.slice(0, -14),
    timestamp: stamp.slice(-14),
    extension,
  };
}

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const stripZeros = (s: string) => s.replace(/^0+/, '');

function metaValue(metadata: Record<string, unknown>, ...names: string[]): unknown {
  const wanted = names.map(n => n.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  for (const [k, v] of Object.entries(metadata)) {
    if (wanted.includes(k.toUpperCase().replace(/[^A-Z0-9]/g, ''))) return v;
  }
  return undefined;
}

/** The sample's result ID as stored in its metadata. */
export const sampleResultId = (metadata: Record<string, unknown> | undefined) =>
  String(metaValue(metadata ?? {}, 'Result ID', 'ResultID') ?? '').trim();

/**
 * True if the file belongs to the sample with this metadata: same result ID,
 * and the instrument serial and/or created time agree. At least one of
 * serial and time must be present on both sides to confirm the match.
 */
export function fileMatchesSample(file: ParsedSampleFile, metadata: Record<string, unknown> | undefined): boolean {
  const meta = metadata ?? {};
  const id = stripZeros(sampleResultId(meta));
  if (!id || !file.resultIds.some(r => stripZeros(r) === id)) return false;

  let confirmed = false;

  const serial = digits(metaValue(meta, 'Instrument SN', 'Serial Number', 'SN'));
  if (serial && file.serial) {
    if (stripZeros(serial) !== stripZeros(file.serial)) return false;
    confirmed = true;
  }

  const times = [metaValue(meta, 'Created Date/Time'), metaValue(meta, 'Last Processed Date/Time')]
    .map(digits)
    .filter(t => t.length >= 14)
    .map(t => t.slice(0, 14));
  if (times.length) {
    if (!times.includes(file.timestamp)) return false;
    confirmed = true;
  }

  return confirmed;
}
