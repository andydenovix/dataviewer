import { FieldValue } from 'firebase/firestore';

export interface SpectroData {
  wavelengths: number[];
  absorbance: number[];
}

export interface CellCountData {
  totalCells: number;
  liveCells: number;
  deadCells: number;
  viability: number;
  meanDiameter?: number;
}

export interface MetricStats {
  mean: number;
  sd: number;
  cv: number;
}

export interface ReplicateStats {
  mean?: number;
  sd?: number;
  cv?: number;
  totalCellCount?: MetricStats;
  liveCells?: MetricStats;
  deadCells?: MetricStats;
  viability?: MetricStats;
}

export interface ImageMetadata {
  bf?: string;
  red?: string;
  green?: string;
  result?: string;
  resultId?: string;
}

export interface SampleMetadata {
  unit: string;
  replicateStats?: ReplicateStats;
  cellCountData?: CellCountData;
  imageMetadata?: ImageMetadata;
  protocolName?: string;
  operator?: string;
  pathlength?: number;
  [key: string]: any;
}

export type FirestoreTimestamp = Date | { seconds: number; nanoseconds: number } | FieldValue;

export interface ThresholdRange {
  min: number;
  max: number;
  enabled: boolean;
}

export interface ThresholdValue {
  value: number;
  enabled: boolean;
}

export interface QCThresholds {
  ratio260_280: ThresholdRange;
  ratio260_230: ThresholdRange;
  minConcentration: ThresholdValue;
  maxConcentration: ThresholdValue;
  maxMethodDelta: ThresholdValue;
  minViability: ThresholdValue;
  minCellCount: ThresholdValue;
}

export interface QCProfile {
  name: string;
  thresholds: QCThresholds;
}

export interface QCViolation {
  field: string;
  message: string;
  severity: 'warning' | 'fail';
}

export interface ReferenceSpectrum {
  id?: string;
  userId: string;
  sampleId: string;
  sampleName: string;
  application: string;
  wavelengths: number[];
  absorbance: number[];
  addedAt?: FirestoreTimestamp;
}

export interface Protocol {
  id?: string;
  userId: string;
  name: string;
  description: string;
  kitName: string;
  sampleType: string;       // '' = any
  application: string;      // '' = any
  qcPreset: string;         // key in QC_PRESETS or 'None'
  requiredFields: string[];
  operatorNotes: string;
  isDemo?: boolean;
  createdAt?: FirestoreTimestamp;
}

/** Instrument / middleware API key. Document ID is the SHA-256 of the key. */
export interface IngestKey {
  id?: string;
  userId: string;
  name: string;
  /** First characters of the key, for display only. */
  displayPrefix: string;
  /** Samples ingested with this key are shared with this lab. */
  labId?: string | null;
  /** Protocol applied to samples ingested with this key. */
  protocolId?: string | null;
  /** IANA zone of the lab, for instrument timestamps written without one. */
  timeZone?: string | null;
  createdAt?: FirestoreTimestamp;
  lastUsedAt?: FirestoreTimestamp;
}

/** Recorded on samples that arrived automatically rather than via the upload UI. */
export type ImportSource =
  | { via: 'api'; keyId: string; keyName: string; fileName?: string }
  | { via: 'google-drive'; driveSourceId: string; folderName: string; fileId: string; fileName: string };

/**
 * A Google Drive folder synced into Data Vault. Document ID is the Drive
 * folder ID, so each folder can be connected by one user only. Created and
 * updated only by the server (after proving the user controls the folder).
 */
export interface DriveSource {
  id?: string;
  userId: string;
  folderId: string;
  folderName: string;
  labId?: string | null;
  protocolId?: string | null;
  timeZone?: string | null;
  createdAt?: FirestoreTimestamp;
  lastSyncAt?: FirestoreTimestamp | null;
  lastSuccessAt?: FirestoreTimestamp | null;
  /** Human-readable problem from the last sync, or null when it succeeded. */
  lastError?: string | null;
  /** Files the last sync could not import (they are not retried until they change). */
  lastFileErrors?: { fileName: string; error: string }[];
  lastImportedCount?: number;
  totalImported?: number;
  /** Most recent new or changed file seen, whether or not it held samples. */
  lastFileReceived?: { fileName: string; at: FirestoreTimestamp } | null;
  /** While set in the future, another sync run owns this source. */
  leaseUntil?: FirestoreTimestamp | null;
}

export interface LabSample {
  id?: string;
  userId: string;
  sampleName: string;
  sampleType: 'spectro' | 'fluor' | 'image' | 'cell-count';
  application: string;
  projectId?: string | null;
  replicateGroupId?: string;
  pairedId?: string;
  pairName?: string;
  sharedWithLabId?: string;
  qcMatchScore?: number | null;
  concentration?: number;
  rfu?: number;
  stockConcentration?: number;
  dilutionFactor?: number;
  assay?: string;
  curveType?: string;
  ratios?: Record<string, number>;
  alerts?: string[];
  measuredAt: FirestoreTimestamp;
  createdAt: FirestoreTimestamp;
  lastModifiedBy?: string;
  lastModifiedAt?: FirestoreTimestamp;
  protocolId?: string;
  isDemo?: boolean;
  importSource?: ImportSource;
  data?: SpectroData;
  imageUrl?: string;
  images?: Record<string, string>;
  metadata: SampleMetadata;
}
