/* Keeps this device's feed list and the user's online list the same. Firebase is loaded only when a sync runs. */
import { db } from '@/db/db';
import type { FeedList, FeedSyncProblem } from '@/db/schema';
import { untouchedStarters } from '@/features/feeds/starterFeeds';
import { getSetting, setSetting } from '@/features/settings/settings';
import { applyList, requireSyncOn, SyncStoppedError, type AppliedList } from './applyList';
import { DamagedListError, parseList, readLocalList, sameList, serializeList, toSyncedFeed, toSyncedFolder } from './feedList';
import { mergeLists } from './merge';

/** This device synced before, but the online list is gone: the account or the list was deleted elsewhere. */
class ListMissingError extends Error {
  constructor() {
    super('The online feed list no longer exists');
    this.name = 'ListMissingError';
  }
}

/** One sync at a time, also across tabs. */
function withLock<T>(task: () => Promise<T>): Promise<T> {
  // The types promise navigator.locks, but older browsers do not have it.
  const locks = navigator.locks as LockManager | undefined;
  return locks ? (locks.request('feedalcove-feed-list', task) as Promise<T>) : task();
}

/**
 * What the first sync with an existing online list compares with. Starter feeds nobody touched count as known,
 * so the ones missing online are removed; everything else is new and stays.
 */
async function firstBase(): Promise<FeedList> {
  const { feeds, folders } = await untouchedStarters();
  const names = new Map((await db.folders.toArray()).map((f) => [f.id, f.name]));
  return {
    feeds: feeds.map((f) => toSyncedFeed(f, (f.folderId && names.get(f.folderId)) || null)),
    folders: folders.map(toSyncedFolder),
  };
}

/** State, list and base of the same moment. */
function readSnapshot(uid: string): Promise<{ base: FeedList | null; local: FeedList; first: FeedList }> {
  return db.transaction('r', [db.feeds, db.folders, db.articles, db.settings], async () => {
    const { base } = await requireSyncOn(uid);
    return { base, local: await readLocalList(), first: base ?? (await firstBase()) };
  });
}

function problemOf(err: unknown): FeedSyncProblem {
  const { name, code } = err as { name?: string; code?: string };
  if (err instanceof ListMissingError) return 'missing';
  if (err instanceof DamagedListError) return 'damaged';
  if (name === 'NewerListError') return 'newer';
  if (name === 'ListTooLongError') return 'tooLong';
  if (code === 'resource-exhausted') return 'limit';
  if (code === 'permission-denied' || code === 'unauthenticated' || code === 'invalid-argument') return 'refused';
  return 'offline';
}

async function recordProblem(uid: string, problem: FeedSyncProblem): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const state = await getSetting('feedSync');
    if (!state || state.uid !== uid) return;
    // Never fill a list again that the user deleted: they have to turn sync on again.
    const off = problem === 'missing' ? { on: false, base: null } : {};
    await setSetting('feedSync', { ...state, ...off, problem });
  });
}

/** Runs one sync. Returns what changed on this device, or null when nothing was synced. Never throws. */
export async function syncFeedList(): Promise<AppliedList | null> {
  const uid = (await getSetting('feedSync'))?.uid;
  if (!uid) return null;
  try {
    return await withLock(async () => {
      await requireSyncOn(uid);
      const [{ currentUid }, { changeOnlineList }] = await Promise.all([
        import('@/features/account/account'),
        import('./cloudList'),
      ]);
      if ((await currentUid()) !== uid) throw new SyncStoppedError();

      const agreed: { snapshot: FeedList; target: FeedList }[] = [];
      await changeOnlineList(uid, async (text) => {
        const { base, local, first } = await readSnapshot(uid);
        if (text === null) {
          if (base) throw new ListMissingError();
          agreed.push({ snapshot: local, target: local });
          return serializeList(local);
        }
        const online = parseList(text);
        const target = mergeLists(first, local, online);
        agreed.push({ snapshot: local, target });
        return sameList(target, online) ? null : serializeList(target);
      });
      // Only the last try was written.
      const { snapshot, target } = agreed.at(-1)!;
      return applyList(uid, snapshot, target);
    });
  } catch (err) {
    if (!(err instanceof SyncStoppedError)) await recordProblem(uid, problemOf(err)).catch(() => undefined);
    return null;
  }
}

/** Text of the local list while it differs from the last synced one, else ''. Changes with every edit. */
export async function pendingChanges(): Promise<string> {
  const state = await getSetting('feedSync');
  if (!state?.on || !state.base) return '';
  const local = await readLocalList();
  return sameList(local, state.base) ? '' : serializeList(local);
}

/** The user agreed to upload the feed list to this account. */
export async function turnSyncOn(uid: string): Promise<void> {
  await setSetting('feedSync', { uid, on: true, consentAt: Date.now(), base: null, lastSyncAt: null, problem: null });
}

/** Stops on this device; the online list stays. Turning it on again combines both lists, so nothing gets lost. */
export async function turnSyncOff(): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const state = await getSetting('feedSync');
    if (state) await setSetting('feedSync', { ...state, on: false, base: null, problem: null });
  });
}

/** For deleting the account: removes the online list and stops sync here, with no sync running in between. */
export async function forgetOnlineList(uid: string): Promise<void> {
  const { deleteOnlineList } = await import('./cloudList');
  await withLock(async () => {
    await deleteOnlineList(uid);
    await setSetting('feedSync', null);
  });
}
