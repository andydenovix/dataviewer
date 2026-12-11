"use client";

import { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { IngestKey } from '../types';
import { generateIngestKey, hashIngestKey, ingestKeyDisplayPrefix } from './ingestKeys';

export function subscribeToIngestKeys(userId: string, onData: (keys: IngestKey[]) => void): () => void {
  const q = query(collection(db, 'ingestKeys'), where('userId', '==', userId));
  return onSnapshot(q, snap => {
    onData(snap.docs.map(d => ({ id: d.id, ...d.data() } as IngestKey)));
  });
}

/**
 * Creates a key and returns its plaintext. Only the hash is stored, so the
 * caller must show the plaintext to the user now: it cannot be retrieved later.
 */
export async function createIngestKey(
  userId: string,
  opts: { name: string; labId?: string | null; protocolId?: string | null },
): Promise<string> {
  const key = generateIngestKey();
  const keyHash = await hashIngestKey(key);
  await setDoc(doc(db, 'ingestKeys', keyHash), {
    userId,
    name: opts.name.trim().slice(0, 80),
    displayPrefix: ingestKeyDisplayPrefix(key),
    labId: opts.labId || null,
    protocolId: opts.protocolId || null,
    // Instrument exports carry lab-local times with no zone; the server reads
    // them in the zone of the browser that created the key.
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
    createdAt: serverTimestamp(),
  });
  return key;
}

export const revokeIngestKey = (keyId: string) => deleteDoc(doc(db, 'ingestKeys', keyId));
