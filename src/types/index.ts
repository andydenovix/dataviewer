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
export type FolderProviderId = 'google' | 'microsoft';

export type ImportSource =
  | { via: 'upload'; fileName: string }
  | { via: 'api'; keyId: string; keyName: string; fileName?: string }
  | { via: 'cloud-folder'; provider: FolderProviderId; sourceId: string; folderName: string; fileId: string; fileName: string };

/**
 * A cloud folder (Google Drive or OneDrive/SharePoint) synced into Data
 * Vault. Created and updated only by the server, after it has established
 * that the user controls the folder; each folder can be connected by one
 * Data Vault account only. Document ID: the Google folder ID, or
 * "ms_" + a hash of the Microsoft drive and item IDs.
 */
export interface DriveSource {
  id?: string;
  /** Missing on older documents, meaning 'google'. */
  provider?: FolderProviderId;
  userId: string;
  /** Google folder ID, or Microsoft driveItem ID. */
  folderId: string;
  /** Microsoft only: the drive (OneDrive or document library) holding the folder. */
  msDriveId?: string;
  /** Link to open the folder in the provider's web app. */
  webUrl?: string | null;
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
  /** Images and PDF reports the last sync attached to samples. */
  lastAttachedCount?: number;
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
