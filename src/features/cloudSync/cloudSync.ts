/* Keeps this device's feed list and the user's online list the same. Firebase is loaded only when a sync runs. */
import { db } from '@/db/db';
import type { FeedList, FeedSyncProblem, FeedSyncState } from '@/db/schema';
import { untouchedStarters } from '@/features/feeds/starterFeeds';
import { getSetting, setSetting } from '@/features/settings/settings';
import { applyList, requireSyncOn, SyncStoppedError, type AppliedList } from './applyList';
import {
  feedConverter,
  FeedSyncError,
  fingerprint,
  parseList,
  readLocalList,
  sameList,
  serializeList,
  toSyncedFolder,
} from './feedList';
import { mergeLists } from './merge';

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
  return { feeds: feeds.map(feedConverter(await db.folders.toArray())), folders: folders.map(toSyncedFolder) };
}

function problemOf(err: unknown): FeedSyncProblem {
  if (err instanceof FeedSyncError) return err.problem;
  switch ((err as { code?: string }).code) {
    case 'resource-exhausted':
      return 'limit';
    case 'permission-denied':
    case 'unauthenticated':
    case 'invalid-argument':
      return 'refused';
    default:
      return 'offline';
  }
}

/** Changes the sync state, if there is one and it belongs to `uid` (when given). */
async function updateState(patch: Partial<FeedSyncState>, uid?: string): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const state = await getSetting('feedSync');
    if (state && (uid === undefined || state.uid === uid)) await setSetting('feedSync', { ...state, ...patch });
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
        import('@/features/account/firebaseAuth'),
        import('./cloudList'),
      ]);
      const current = await currentUid();
      // The session has ended without a sign-out here, for example because the account was disabled.
      if (current === null) await setSetting('accountProvider', '');
      if (current !== uid) throw new SyncStoppedError();

      // Set by every try; only the last one was written.
      let agreed: { snapshot: FeedList; target: FeedList } | undefined;
      await changeOnlineList(uid, (text) =>
        // State, list and base of the same moment.
        db.transaction('r', [db.feeds, db.folders, db.articles, db.settings], async () => {
          const { base } = await requireSyncOn(uid);
          const snapshot = await readLocalList();
          if (text === null) {
            if (base) throw new FeedSyncError('missing');
            agreed = { snapshot, target: snapshot };
            return serializeList(snapshot);
          }
          const online = parseList(text);
          const target = mergeLists(base ?? (await firstBase()), snapshot, online);
          agreed = { snapshot, target };
          return sameList(target, online) ? null : serializeList(target);
        }),
      );
      return agreed ? applyList(uid, agreed.snapshot, agreed.target) : null;
    });
  } catch (err) {
    if (err instanceof SyncStoppedError) return null;
    const problem = problemOf(err);
    // The list was deleted elsewhere: never fill it again until the user turns sync on.
    const off = problem === 'missing' ? { on: false, base: null } : {};
    await updateState({ ...off, problem }, uid).catch(() => undefined);
    return null;
  }
}

/** Fingerprint of the local list while it differs from the last synced one, else ''. Changes with every edit. */
export async function pendingChanges(): Promise<string> {
  const state = await getSetting('feedSync');
  if (!state?.on || !state.base) return '';
  const local = fingerprint(await readLocalList());
  return local === fingerprint(state.base) ? '' : local;
}

/** The user agreed to upload the feed list to this account. */
export async function turnSyncOn(uid: string): Promise<void> {
  await setSetting('feedSync', { uid, on: true, consentAt: Date.now(), base: null, lastSyncAt: null, problem: null });
}

/** Stops on this device; the online list stays. Turning it on again combines both lists, so nothing gets lost. */
export async function turnSyncOff(): Promise<void> {
  await updateState({ on: false, base: null, problem: null });
}

/** For signing in: the login icon would show the problem of another account as this one's. */
export async function forgetProblemOfOthers(uid: string): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const state = await getSetting('feedSync');
    if (state?.problem && state.uid !== uid) await setSetting('feedSync', { ...state, problem: null });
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
