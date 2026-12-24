/*
 * The online copy of the feed list in Firestore: one record per user, protected by firestore.rules.
 * Imports Firebase, so load it with import(). Page only, never sw.ts.
 */
import { deleteDoc, doc, getFirestore, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore/lite';

/** As in firestore.rules. */
export const LIST_VERSION = 1;
export const MAX_LIST_LENGTH = 250_000;

/** The record was written by a newer version of the app. */
export class NewerListError extends Error {
  constructor() {
    super('The online feed list needs a newer version of the app');
    this.name = 'NewerListError';
  }
}

export class ListTooLongError extends Error {
  constructor() {
    super('The feed list is too long to sync');
    this.name = 'ListTooLongError';
  }
}

const record = (store: Firestore, uid: string) => doc(store, 'users', uid);

/**
 * Reads the online list and replaces it with what `change` returns (null = leave it as it is). If another device
 * writes in between, Firestore starts again with the new list, so `change` can run more than once.
 */
export async function changeRecord(
  store: Firestore,
  uid: string,
  change: (online: string | null) => Promise<string | null>,
): Promise<void> {
  await runTransaction(store, async (transaction) => {
    const snapshot = await transaction.get(record(store, uid));
    const data = snapshot.exists() ? snapshot.data() : null;
    if (data && data.version !== LIST_VERSION) throw new NewerListError();
    const list = await change(data ? String(data.list) : null);
    if (list === null) return;
    if (list.length > MAX_LIST_LENGTH) throw new ListTooLongError();
    transaction.set(record(store, uid), { version: LIST_VERSION, updatedAt: serverTimestamp(), list });
  });
}

async function appStore(): Promise<Firestore> {
  return getFirestore((await import('@/features/account/account')).firebaseApp);
}

export async function changeOnlineList(uid: string, change: Parameters<typeof changeRecord>[2]): Promise<void> {
  await changeRecord(await appStore(), uid, change);
}

export async function deleteOnlineList(uid: string): Promise<void> {
  await deleteDoc(record(await appStore(), uid));
}
