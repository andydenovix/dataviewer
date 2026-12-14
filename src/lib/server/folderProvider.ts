// What a cloud-folder provider (Google Drive, OneDrive/SharePoint) gives the
// sync engine. Kept separate so providers and the engine don't import each other.
import 'server-only';

/** A file in a cloud folder, as the sync engine needs it. */
export interface RemoteFile {
  id: string;
  name: string;
  /** Changes whenever the content changes (md5, quickXorHash, …). */
  fingerprint: string;
  size?: number;
  modifiedTime: string;
}

export interface FolderProvider {
  /** Files directly in the folder worth considering (no subfolders or native Google/Office docs). */
  listFiles(): Promise<RemoteFile[]>;
  download(file: RemoteFile): Promise<Uint8Array>;
}

/**
 * The folder can't be reached for a reason the user must fix (unshared,
 * deleted, signed out). Its message is shown to the user as-is.
 */
export class FolderAccessError extends Error {}
