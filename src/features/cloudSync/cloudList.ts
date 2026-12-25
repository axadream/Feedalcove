/*
 * The user's online lists in Firestore: one record for each list, protected by firestore.rules.
 * Imports Firebase, so load it with import(). Page only, never sw.ts.
 */
import { doc, getFirestore, runTransaction, serverTimestamp, writeBatch, type Firestore } from 'firebase/firestore/lite';
import { FeedSyncError } from './feedList';

/** As in firestore.rules. */
export const LIST_VERSION = 1;
export const MAX_LIST_LENGTH = 250_000;

/**
 * Ends a transaction early. Without it, Firestore sends a commit even when nothing changed, which may count as a write,
 * and writes have the smallest daily limit.
 */
const UNCHANGED = new Error('The online list stays as it is');

/** `links`: watch lists and saved links. A record of its own, because older app versions replace the feed record as a whole. */
export type OnlineListName = 'feeds' | 'links';

const record = (store: Firestore, uid: string, name: OnlineListName) =>
  name === 'feeds' ? doc(store, 'users', uid) : doc(store, 'users', uid, 'lists', name);

/**
 * Reads the online list and replaces it with what `change` returns (null = leave it as it is). If another device
 * writes in between, Firestore starts again with the new list, so `change` can run more than once.
 */
export async function changeRecord(
  store: Firestore,
  uid: string,
  change: (online: string | null) => Promise<string | null>,
  name: OnlineListName = 'feeds',
): Promise<void> {
  await runTransaction(store, async (transaction) => {
    const snapshot = await transaction.get(record(store, uid, name));
    const data = snapshot.exists() ? snapshot.data() : null;
    if (data && data.version !== LIST_VERSION) throw new FeedSyncError('newer');
    const list = await change(data ? String(data.list) : null);
    if (list === null) throw UNCHANGED;
    if (list.length > MAX_LIST_LENGTH) throw new FeedSyncError('tooLong');
    transaction.set(record(store, uid, name), { version: LIST_VERSION, updatedAt: serverTimestamp(), list });
  }).catch((err: unknown) => {
    if (err !== UNCHANGED) throw err;
  });
}

async function appStore(): Promise<Firestore> {
  return getFirestore((await import('@/features/account/firebaseAuth')).firebaseApp);
}

export async function changeOnlineList(
  uid: string,
  change: Parameters<typeof changeRecord>[2],
  name: OnlineListName,
): Promise<void> {
  await changeRecord(await appStore(), uid, change, name);
}

/** Deletes all online lists of the user, together: the rules refuse to delete the feed record alone while links exist. */
export async function deleteRecords(store: Firestore, uid: string): Promise<void> {
  await writeBatch(store).delete(record(store, uid, 'links')).delete(record(store, uid, 'feeds')).commit();
}

export async function deleteOnlineList(uid: string): Promise<void> {
  await deleteRecords(await appStore(), uid);
}
