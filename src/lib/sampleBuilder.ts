// Turns parsed instrument-export rows into LabSample documents.
// Shared by the browser upload (FileUpload) and the server ingest route
// (/api/ingest), so it must stay free of Firebase SDK and DOM imports.

import type { CellCountData, LabSample, Protocol } from '../types';

export type NewSample = Omit<LabSample, 'id' | 'createdAt'>;

export interface BuildSampleOptions {
  userId: string;
  /** Original export file name; used as a fallback sample name. */
  fileName: string;
  /** Used when a row has no measurement date. */
  fallbackMeasuredAt: Date;
  protocol?: Pick<Protocol, 'id' | 'name' | 'application'> | null;
  /** IANA zone for timestamps that carry none (server-side ingest). */
  timeZone?: string;
}

export interface BuiltSample {
  sample: NewSample;
  /** CellDrop result ID, used to link AO/PI images to the sample. */
  resultId: string;
}

export const parseDeNovixDate = (dateStr: string): Date => {
  try {
    const nativeDate = new Date(dateStr);
    if (!isNaN(nativeDate.getTime())) return nativeDate;
    const [datePart, timePart] = dateStr.split(' ');
    const [day, month, year] = datePart.split('-').map(Number);
    const [hours, minutes] = timePart.split(':').map(Number);
    const date = new Date(year, month - 1, day, hours, minutes);
    return isNaN(date.getTime()) ? new Date() : date;
  } catch {
    return new Date();
  }
};

const HAS_ZONE = /(Z|[+-]\d{2}:?\d{2}|\b(GMT|UTC))\s*$/i;

/** Offset (ms) of `timeZone` from UTC at the given instant. */
const zoneOffsetMs = (timeZone: string, at: number): number => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(at));
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - Math.floor(at / 1000) * 1000;
};

export const isValidTimeZone = (tz: unknown): tz is string => {
  if (typeof tz !== 'string' || !tz) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
};

/**
 * Like parseDeNovixDate, but a timestamp with no zone (instrument exports are
 * usually lab-local wall time) is read in `timeZone` instead of the time zone
 * of whatever machine runs this code. Without a time zone it behaves exactly
 * like parseDeNovixDate (the browser upload path).
 */
export const parseInstrumentDate = (dateStr: string, timeZone?: string): Date => {
  const local = parseDeNovixDate(dateStr);
  if (!timeZone || HAS_ZONE.test(dateStr.trim())) return local;
  // Wall-clock fields as written, re-anchored to the instrument's zone.
  const wall = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate(),
    local.getHours(), local.getMinutes(), local.getSeconds(), local.getMilliseconds());
  let utc = wall - zoneOffsetMs(timeZone, wall);
  utc = wall - zoneOffsetMs(timeZone, utc); // second pass settles DST transitions
  return new Date(utc);
};

// Find and parse numeric values from metadata, prioritising specific keys
const getNumericValueFromMetadata = (
  metadata: Record<string, any>,
  keys: string[],
  defaultValue: number | undefined = undefined,
): number | undefined => {
  for (const key of keys) {
    const cleanedKey = key.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const entry = Object.entries(metadata).find(([k]) =>
      k.toUpperCase().replace(/[^A-Z0-9]/g, '') === cleanedKey
    );
    if (entry && (entry[1] !== undefined && entry[1] !== null && entry[1] !== '')) {
      const parsed = parseFloat(String(entry[1]));
      if (!isNaN(parsed)) return parsed;
    }
  }
  return defaultValue;
};

/** A row is usable if it has a sample name and some measurement data. */
export const isValidRow = (row: any): boolean => {
  const name = String(row.sampleName || row.metadata?.['Sample Name'] || '').trim();
  const hasData =
    row.wavelengths?.length > 0 ||
    row.concentration != null ||
    row.rfu != null ||
    row.totalCells != null;
  return name.length > 0 && hasData;
};

export function buildSampleFromRow(row: any, opts: BuildSampleOptions): BuiltSample {
  const { userId, fileName, fallbackMeasuredAt, protocol, timeZone } = opts;

  const measuredAt = row.rawDate ? parseInstrumentDate(row.rawDate, timeZone) : fallbackMeasuredAt;

  const cleanMetadata: Record<string, any> = {};
  Object.entries(row.metadata || {}).forEach(([key, value]) => {
    const trimmedKey = key.trim();
    if (trimmedKey) {
      cleanMetadata[trimmedKey] = typeof value === 'string' ? value.trim() : value;
    }
  });

  const findMeta = (part: string) => {
    const partClean = part.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const entry = Object.entries(cleanMetadata).find(([k]) =>
      k.toUpperCase().replace(/[^A-Z0-9]/g, '').includes(partClean)
    );
    return entry ? entry[1] : undefined;
  };

  const resultId = String(findMeta('ResultID') || findMeta('ID') || row.metadata?.['Result ID'] || '').trim();

  const viabilityVal = getNumericValueFromMetadata(cleanMetadata, ['Viability', '% Viability']) ?? row.viability;
  const totalVal = getNumericValueFromMetadata(cleanMetadata, ['TotalCells/mL', 'Total Cell Count', 'Total Count']) ?? row.totalCells;
  const liveVal = getNumericValueFromMetadata(cleanMetadata, ['LiveCells/mL', 'Live Cell Count', 'Live Count']) ?? row.liveCells;
  const deadVal = getNumericValueFromMetadata(cleanMetadata, ['DeadCells/mL', 'Dead Cell Count', 'Dead Count']) ?? row.deadCells;
  const meanDiameterVal = getNumericValueFromMetadata(cleanMetadata, ['MeanDiameter', 'Mean Diameter (um)']);

  const appName = (row.application || cleanMetadata['Application'] || '').trim().toUpperCase();
  const metaKeys = Object.keys(cleanMetadata).map(k => k.toUpperCase());
  const metaValues = Object.values(cleanMetadata).map(v => String(v).toUpperCase());

  const hasCellMarkers =
    metaKeys.some(k => k.includes('VIABILITY') || k.includes('CELLS/ML') || k.includes('CELL COUNT') || k.includes('AOPI')) ||
    metaValues.some(v => v.includes('AOPI') || v.includes('CELLDROP'));
  const isCellCount =
    row.wavelengths.length === 0 &&
    (hasCellMarkers || appName.includes('CELL') || appName.includes('AOPI') || appName.includes('COUNT') || totalVal !== undefined);

  const finalApp = isCellCount && (appName === 'CELL COUNT' || !appName) ? 'AOPI' : (appName || 'General Absorbance');

  const cellCountData: CellCountData | undefined = isCellCount
    ? {
        totalCells: totalVal ?? 0,
        liveCells: liveVal ?? 0,
        deadCells: deadVal ?? 0,
        viability: viabilityVal ?? 0,
        ...(meanDiameterVal != null ? { meanDiameter: meanDiameterVal } : {}),
      }
    : undefined;

  const finalMetadata: LabSample['metadata'] = {
    ...cleanMetadata,
    unit: row.unit || cleanMetadata['Units'] || 'AU',
    cellCountData,
    ...(protocol ? { protocolName: protocol.name } : {}),
  };

  const sample: NewSample = {
    userId,
    sampleName: String(row.sampleName || cleanMetadata['Sample Name'] || fileName.replace(/\.[^/.]+$/, '') || 'Unnamed').trim(),
    projectId: null,
    sampleType: isCellCount ? 'cell-count' : (row.wavelengths.length > 0 ? 'spectro' : 'fluor'),
    application: protocol?.application || finalApp || 'General Absorbance',
    concentration: row.concentration || 0,
    rfu: row.rfu || 0,
    stockConcentration: row.stockConcentration || 0,
    dilutionFactor: row.dilutionFactor || 1,
    curveType: row.curveType || 'Linear',
    ratios: row.ratios || {},
    alerts: row.alerts || [],
    measuredAt,
    data: { wavelengths: row.wavelengths, absorbance: row.absorbance },
    images: {},
    metadata: finalMetadata,
    ...(protocol?.id ? { protocolId: protocol.id } : {}),
  };

  return { sample, resultId };
}
