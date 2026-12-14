"use client";

import { collection, deleteDoc, doc, onSnapshot, query, where } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from './firebase';
import { DriveSource } from '../types';

export function subscribeToDriveSources(userId: string, onData: (sources: DriveSource[]) => void): () => void {
  const q = query(collection(db, 'driveSources'), where('userId', '==', userId));
  return onSnapshot(q, snap => {
    onData(snap.docs.map(d => ({ id: d.id, ...d.data() } as DriveSource)));
  });
}

/** Stops syncing. Samples already imported are kept. */
export const disconnectDriveSource = (sourceId: string) => deleteDoc(doc(db, 'driveSources', sourceId));

async function callApi<T>(user: User, path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<T> {
  const token = await user.getIdToken();
  const res = await fetch(path, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export interface DriveConfig { configured: boolean; serviceAccountEmail: string | null }
export const getDriveConfig = (user: User) => callApi<DriveConfig>(user, '/api/drive/config', { method: 'GET' });

export interface PreparedFolder { folderId: string; folderName: string; verificationCode: string }
export const prepareDriveFolder = (user: User, folder: string) =>
  callApi<PreparedFolder>(user, '/api/drive/sources', { method: 'POST', body: { action: 'prepare', folder } });

export interface SyncSummary { status: string; imported: number; attached?: number; filesProcessed: number; more: boolean; error?: string }
export const connectDriveFolder = (
  user: User,
  opts: { folder: string; labId?: string; protocolId?: string },
) => callApi<{ sourceId: string; folderName: string; firstSync: SyncSummary }>(user, '/api/drive/sources', {
  method: 'POST',
  body: {
    action: 'connect',
    ...opts,
    // Instrument exports carry lab-local times with no zone.
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  },
});

export const syncDriveSourceNow = (user: User, sourceId: string) =>
  callApi<SyncSummary>(user, '/api/folders/sync', { method: 'POST', body: { sourceId } });

// ─── OneDrive / SharePoint ─────────────────────────────────────────────────────

export interface MicrosoftStatus {
  configured: boolean;
  account: { name: string | null; email: string | null; needsReconnect: boolean } | null;
}
export const getMicrosoftStatus = (user: User) => callApi<MicrosoftStatus>(user, '/api/microsoft/status', { method: 'GET' });

/** Sends the browser to Microsoft sign-in; it comes back to /?autoImport=microsoft&… */
export async function startMicrosoftSignIn(user: User): Promise<void> {
  const { authorizeUrl } = await callApi<{ authorizeUrl: string }>(user, '/api/microsoft/connect', { method: 'POST' });
  window.location.assign(authorizeUrl);
}

export const disconnectMicrosoftAccount = (user: User) =>
  callApi<{ ok: true }>(user, '/api/microsoft/disconnect', { method: 'POST' });

export const connectMicrosoftFolder = (
  user: User,
  opts: { link: string; labId?: string; protocolId?: string },
) => callApi<{ sourceId: string; folderName: string; firstSync: SyncSummary }>(user, '/api/microsoft/sources', {
  method: 'POST',
  body: { ...opts, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
});
