/* Keeps this device's feed list and the user's online list the same (see syncRecord.ts). */
import { db } from '@/db/db';
import type { FeedList } from '@/db/schema';
import { untouchedStarters } from '@/features/feeds/starterFeeds';
import { getSetting, setSetting } from '@/features/settings/settings';
import { applyList, type AppliedList } from './applyList';
import { feedConverter, fingerprint, parseList, readLocalList, sameList, serializeList, toSyncedFolder } from './feedList';
import { mergeLists } from './merge';
import { syncRecord, withLock } from './syncRecord';
import { startSync, stopSync, updateSyncState } from './syncState';

/**
 * What the first sync with an existing online list compares with. Starter feeds nobody touched count as known,
 * so the ones missing online are removed; everything else is new and stays.
 */
async function firstBase(): Promise<FeedList> {
  const { feeds, folders } = await untouchedStarters();
  return { feeds: feeds.map(feedConverter(await db.folders.toArray())), folders: folders.map(toSyncedFolder) };
}

/** Runs one sync. Returns what changed on this device, or null when nothing was synced. Never throws. */
export function syncFeedList(): Promise<AppliedList | null> {
  return syncRecord({
    setting: 'feedSync',
    name: 'feeds',
    read: readLocalList,
    merge: async (base, local, online) => mergeLists(base ?? (await firstBase()), local, online),
    serialize: serializeList,
    parse: parseList,
    same: sameList,
    apply: applyList,
  });
}

/** Fingerprint of the local list while it differs from the last synced one, else ''. Changes with every edit. */
export async function pendingChanges(): Promise<string> {
  const state = await getSetting('feedSync');
  if (!state?.on || !state.base) return '';
  const local = fingerprint(await readLocalList());
  return local === fingerprint(state.base) ? '' : local;
}

export const turnSyncOn = (uid: string): Promise<void> => startSync('feedSync', uid);
export const turnSyncOff = (): Promise<void> => stopSync('feedSync');

/** For signing in: the login icon would show the problem of another account as this one's. */
export async function forgetProblemOfOthers(uid: string): Promise<void> {
  const isOthers = (state: { uid: string; problem: unknown }) => state.problem !== null && state.uid !== uid;
  await updateSyncState('feedSync', { problem: null }, isOthers);
  await updateSyncState('linkSync', { problem: null }, isOthers);
}

/** For deleting the account: removes the online lists and stops sync here, with no sync running in between. */
export async function forgetOnlineList(uid: string): Promise<void> {
  const { deleteOnlineList } = await import('./cloudList');
  await withLock(async () => {
    await deleteOnlineList(uid);
    await setSetting('feedSync', null);
    await setSetting('linkSync', null);
  });
}
