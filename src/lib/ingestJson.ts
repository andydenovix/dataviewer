// Validation for the JSON body accepted by POST /api/ingest.
// Pure and dependency-free so it can be unit tested and reused.

import type { CellCountData, LabSample, Protocol } from '../types';
import { parseInstrumentDate, type NewSample } from './sampleBuilder';

export interface JsonSampleInput {
  sampleName: string;
  sampleType?: 'spectro' | 'fluor' | 'cell-count';
  application?: string;
  concentration?: number;
  rfu?: number;
  unit?: string;
  ratios?: Record<string, number>;
  measuredAt?: string;
  data?: { wavelengths: number[]; absorbance: number[] };
  cellCountData?: CellCountData;
  metadata?: Record<string, string | number | boolean | null>;
}

const SAMPLE_TYPES = ['spectro', 'fluor', 'cell-count'] as const;
const MAX_STRING = 200;
const MAX_METADATA_KEYS = 50;
const MAX_SPECTRUM_POINTS = 2000;
// Keys the app itself manages inside `metadata`; callers may not set them.
const RESERVED_METADATA_KEYS = new Set(['unit', 'cellCountData', 'protocolName', 'replicateStats', 'imageMetadata']);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStr = (v: unknown, max = MAX_STRING): v is string => typeof v === 'string' && v.length <= max;

/** Returns a list of problems with one sample; empty means valid. */
export function validateJsonSample(input: unknown): string[] {
  if (!isObj(input)) return ['must be an object'];
  const s = input;
  const errors: string[] = [];

  if (!isStr(s.sampleName) || !s.sampleName.trim()) errors.push('sampleName is required (string, ≤200 chars)');
  if (s.sampleType !== undefined && !(SAMPLE_TYPES as readonly unknown[]).includes(s.sampleType)) errors.push(`sampleType must be one of ${SAMPLE_TYPES.join(', ')}`);
  if (s.application !== undefined && !isStr(s.application)) errors.push('application must be a string');
  if (s.unit !== undefined && !isStr(s.unit, 20)) errors.push('unit must be a short string');
  for (const f of ['concentration', 'rfu'] as const) {
    if (s[f] !== undefined && !isNum(s[f])) errors.push(`${f} must be a number`);
  }
  if (s.measuredAt !== undefined && (!isStr(s.measuredAt, 40) || isNaN(Date.parse(s.measuredAt)))) {
    errors.push('measuredAt must be an ISO 8601 date string');
  }
  if (s.ratios !== undefined) {
    if (!isObj(s.ratios) || !Object.entries(s.ratios).every(([k, v]) => isStr(k, 20) && isNum(v))) {
      errors.push('ratios must map names like "260/280" to numbers');
    }
  }
  if (s.data !== undefined) {
    const d = s.data;
    if (!isObj(d) || !Array.isArray(d.wavelengths) || !Array.isArray(d.absorbance) ||
        d.wavelengths.length !== d.absorbance.length || d.wavelengths.length > MAX_SPECTRUM_POINTS ||
        !d.wavelengths.every(isNum) || !d.absorbance.every(isNum)) {
      errors.push(`data must have equal-length numeric wavelengths and absorbance arrays (≤${MAX_SPECTRUM_POINTS} points)`);
    }
  }
  if (s.cellCountData !== undefined) {
    const c = s.cellCountData;
    if (!isObj(c) || !['totalCells', 'liveCells', 'deadCells', 'viability'].every(k => isNum(c[k])) ||
        (c.meanDiameter !== undefined && !isNum(c.meanDiameter))) {
      errors.push('cellCountData needs numeric totalCells, liveCells, deadCells and viability');
    }
  }
  if (s.metadata !== undefined) {
    if (!isObj(s.metadata)) {
      errors.push('metadata must be an object');
    } else {
      const entries = Object.entries(s.metadata);
      if (entries.length > MAX_METADATA_KEYS) errors.push(`metadata may have at most ${MAX_METADATA_KEYS} keys`);
      for (const [k, v] of entries) {
        if (!isStr(k, 100) || !k.trim()) { errors.push('metadata keys must be non-empty strings'); break; }
        if (RESERVED_METADATA_KEYS.has(k)) { errors.push(`metadata.${k} is reserved`); continue; }
        if (!(v === null || typeof v === 'boolean' || isNum(v) || isStr(v, 1000))) {
          errors.push(`metadata.${k} must be a string, number, boolean or null`);
        }
      }
    }
  }
  return errors;
}

/** Convert an already-validated JSON sample into a sample document. */
export function buildSampleFromJson(
  s: JsonSampleInput,
  opts: { userId: string; protocol?: Pick<Protocol, 'id' | 'name' | 'application'> | null; now: Date; timeZone?: string },
): NewSample {
  const { userId, protocol, now, timeZone } = opts;
  const wavelengths = s.data?.wavelengths ?? [];
  const sampleType: LabSample['sampleType'] =
    s.sampleType ?? (wavelengths.length > 0 ? 'spectro' : s.cellCountData ? 'cell-count' : 'fluor');

  return {
    userId,
    sampleName: s.sampleName.trim(),
    projectId: null,
    sampleType,
    application: protocol?.application || s.application?.trim() || (sampleType === 'cell-count' ? 'AOPI' : 'General Absorbance'),
    concentration: s.concentration ?? 0,
    rfu: s.rfu ?? 0,
    stockConcentration: 0,
    dilutionFactor: 1,
    curveType: 'Linear',
    ratios: s.ratios ?? {},
    alerts: [],
    measuredAt: s.measuredAt ? parseInstrumentDate(s.measuredAt, timeZone) : now,
    data: { wavelengths, absorbance: s.data?.absorbance ?? [] },
    images: {},
    metadata: {
      ...(s.metadata ?? {}),
      unit: s.unit || 'AU', // same default as the file upload path
      cellCountData: s.cellCountData,
      ...(protocol ? { protocolName: protocol.name } : {}),
    },
    ...(protocol?.id ? { protocolId: protocol.id } : {}),
  };
}
