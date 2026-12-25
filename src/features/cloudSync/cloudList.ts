/*
 * The online copy of the feed list in Firestore: one record per user, protected by firestore.rules.
 * Imports Firebase, so load it with import(). Page only, never sw.ts.
 */
import { deleteDoc, doc, getFirestore, runTransaction, serverTimestamp, type Firestore } from 'firebase/firestore/lite';
import { FeedSyncError } from './feedList';

/** As in firestore.rules. */
export const LIST_VERSION = 1;
export const MAX_LIST_LENGTH = 250_000;

/**
 * Ends a transaction early. Without it, Firestore sends a commit even when nothing changed, which may count as a write,
 * and writes have the smallest daily limit.
 */
const UNCHANGED = new Error('The online list stays as it is');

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
    if (data && data.version !== LIST_VERSION) throw new FeedSyncError('newer');
    const list = await change(data ? String(data.list) : null);
    if (list === null) throw UNCHANGED;
    if (list.length > MAX_LIST_LENGTH) throw new FeedSyncError('tooLong');
    transaction.set(record(store, uid), { version: LIST_VERSION, updatedAt: serverTimestamp(), list });
  }).catch((err: unknown) => {
    if (err !== UNCHANGED) throw err;
  });
}

async function appStore(): Promise<Firestore> {
  return getFirestore((await import('@/features/account/firebaseAuth')).firebaseApp);
}

export async function changeOnlineList(uid: string, change: Parameters<typeof changeRecord>[2]): Promise<void> {
  await changeRecord(await appStore(), uid, change);
}

export async function deleteOnlineList(uid: string): Promise<void> {
  await deleteDoc(record(await appStore(), uid));
}
