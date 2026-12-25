/* One sync of one online list: read, merge, write online, then write here. Firebase is loaded only when a sync runs. */
import { db } from '@/db/db';
import type { FeedSyncProblem } from '@/db/schema';
import { setSetting } from '@/features/settings/settings';
import type { OnlineListName } from './cloudList';
import { FeedSyncError } from './feedList';
import {
  getSyncState,
  requireSyncOn,
  SyncStoppedError,
  updateSyncState,
  type SyncedLists,
  type SyncSetting,
} from './syncState';

/** What differs between the online lists. `L` is the list, `R` what `apply` reports. */
export interface SyncedRecord<K extends SyncSetting, R, L = SyncedLists[K]> {
  setting: K;
  name: OnlineListName;
  /** `read` and `merge` run in one transaction over feeds, folders, articles and settings. */
  read(): Promise<L>;
  /** `base` is null at the first sync. */
  merge(base: L | null, local: L, online: L): L | Promise<L>;
  serialize(list: L): string;
  parse(text: string): L;
  same(a: L, b: L): boolean;
  /** Makes this device match `target` and stores it as the new base. `snapshot` is the local list that went into it. */
  apply(uid: string, snapshot: L, target: L): Promise<R>;
}

/** One sync at a time, also across tabs. */
export function withLock<T>(task: () => Promise<T>): Promise<T> {
  // The types promise navigator.locks, but older browsers do not have it.
  const locks = navigator.locks as LockManager | undefined;
  return locks ? (locks.request('feedalcove-feed-list', task) as Promise<T>) : task();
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

/** Runs one sync. Returns what changed on this device, or null when nothing was synced. Never throws. */
export async function syncRecord<K extends SyncSetting, R>(kind: SyncedRecord<K, R>): Promise<R | null> {
  const { setting } = kind;
  const uid = (await getSyncState(setting))?.uid;
  if (!uid) return null;
  try {
    return await withLock(async () => {
      await requireSyncOn(setting, uid);
      const [{ currentUid }, { changeOnlineList }] = await Promise.all([
        import('@/features/account/firebaseAuth'),
        import('./cloudList'),
      ]);
      const current = await currentUid();
      // The session has ended without a sign-out here, for example because the account was disabled.
      if (current === null) await setSetting('accountProvider', '');
      if (current !== uid) throw new SyncStoppedError();

      // Set by every try; only the last one was written.
      let agreed: { snapshot: SyncedLists[K]; target: SyncedLists[K] } | undefined;
      await changeOnlineList(
        uid,
        (text) =>
          // State, list and base of the same moment.
          db.transaction('r', [db.feeds, db.folders, db.articles, db.settings], async () => {
            const { base } = await requireSyncOn(setting, uid);
            const snapshot = await kind.read();
            if (text === null) {
              if (base) throw new FeedSyncError('missing');
              agreed = { snapshot, target: snapshot };
              return kind.serialize(snapshot);
            }
            const online = kind.parse(text);
            const target = await kind.merge(base, snapshot, online);
            agreed = { snapshot, target };
            return kind.same(target, online) ? null : kind.serialize(target);
          }),
        kind.name,
      );
      return agreed ? kind.apply(uid, agreed.snapshot, agreed.target) : null;
    });
  } catch (err) {
    if (err instanceof SyncStoppedError) return null;
    const problem = problemOf(err);
    // The list was deleted elsewhere: never fill it again until the user turns sync on.
    const off = problem === 'missing' ? { on: false, base: null } : {};
    await updateSyncState(setting, { ...off, problem }, (state) => state.uid === uid).catch(() => undefined);
    return null;
  }
}
