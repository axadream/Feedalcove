/* Writes a merged list to this device's database. */
import { db } from '@/db/db';
import type { Feed, FeedList, FeedSyncState, Folder } from '@/db/schema';
import { feedRow } from '@/features/feeds/addFeed';
import { removeFeed, type RemovedFeeds } from '@/features/feeds/removeFeed';
import { hasSavedArticles } from '@/features/feeds/starterFeeds';
import { getSetting, setSetting } from '@/features/settings/settings';
import { feedKey, folderKey, isSyncable, readLocalList, toSyncedFeed } from './feedList';
import { mergeLists } from './merge';

/** Sync was turned off, or belongs to another account now: write nothing. */
export class SyncStoppedError extends Error {
  constructor() {
    super('Feed sync is off');
    this.name = 'SyncStoppedError';
  }
}

export interface AppliedList {
  addedIds: string[];
  removed: RemovedFeeds;
  /** Removed on another device, kept here for their saved articles. */
  kept: Feed[];
}

/** The sync state, if sync is on for this account. */
export async function requireSyncOn(uid: string): Promise<FeedSyncState> {
  const state = await getSetting('feedSync');
  if (!state?.on || state.uid !== uid) throw new SyncStoppedError();
  return state;
}

/** Folder ids by key, after adding and updating the folders of the list. */
async function applyFolders(list: FeedList, now: number): Promise<Map<string, string>> {
  const rows = new Map<string, Folder>();
  for (const row of await db.folders.toArray()) if (!rows.has(folderKey(row.name))) rows.set(folderKey(row.name), row);
  const ids = new Map<string, string>();
  for (const { name, order } of list.folders) {
    const row = rows.get(folderKey(name));
    const id = row?.id ?? crypto.randomUUID();
    ids.set(folderKey(name), id);
    if (!row) await db.folders.add({ id, name, sortOrder: order, collapsed: 0, createdAt: now });
    else if (row.name !== name || row.sortOrder !== order) await db.folders.update(id, { name, sortOrder: order });
  }
  return ids;
}

/**
 * Makes this device match `target`, the list that is online now. `snapshot` is the local list that went into it:
 * what the user changed since then is merged again, stays, and goes online with the next sync.
 */
export async function applyList(uid: string, snapshot: FeedList, target: FeedList): Promise<AppliedList> {
  const tables = [db.feeds, db.folders, db.articles, db.syncLog, db.deletedArticles, db.settings];
  return db.transaction('rw', tables, async () => {
    const state = await requireSyncOn(uid);
    const merged = mergeLists(snapshot, await readLocalList(), target);
    const now = Date.now();
    const result: AppliedList = { addedIds: [], removed: { feeds: [], folders: [] }, kept: [] };

    const folderNames = new Map((await db.folders.toArray()).map((f) => [f.id, f.name]));
    const folderIds = await applyFolders(merged, now);
    const rows = new Map((await db.feeds.toArray()).filter((f) => f.manual !== 1).map((f) => [feedKey(f.url), f]));

    for (const wanted of merged.feeds) {
      const folderId = wanted.folder === null ? null : (folderIds.get(folderKey(wanted.folder)) ?? null);
      const row = rows.get(wanted.url);
      if (!row) {
        const feed = feedRow(wanted.url, wanted.title, folderId, wanted.order, now);
        feed.titleCustomized = wanted.renamed;
        feed.isFavorite = wanted.favorite;
        if (wanted.starter) feed.starter = 1;
        await db.feeds.add(feed);
        result.addedIds.push(feed.id);
        continue;
      }
      const current = toSyncedFeed(row, (row.folderId && folderNames.get(row.folderId)) || null);
      const patch: Partial<Feed> = {};
      if (wanted.renamed !== current.renamed || (wanted.renamed && wanted.title !== current.title)) {
        patch.title = wanted.title;
        patch.titleCustomized = wanted.renamed;
      }
      const currentFolder = current.folder === null ? null : folderKey(current.folder);
      if (currentFolder !== (wanted.folder === null ? null : folderKey(wanted.folder))) patch.folderId = folderId;
      if (wanted.favorite !== current.favorite) patch.isFavorite = wanted.favorite;
      if (wanted.starter !== current.starter) patch.starter = wanted.starter;
      if (wanted.order !== current.order) patch.sortOrder = wanted.order;
      if (row.localOnly) patch.localOnly = 0;
      if (Object.keys(patch).length > 0) await db.feeds.update(row.id, patch);
    }

    const wantedKeys = new Set(merged.feeds.map((f) => f.url));
    for (const [key, row] of rows) {
      if (wantedKeys.has(key) || !isSyncable(row)) continue;
      if (await hasSavedArticles(row.id)) {
        await db.feeds.update(row.id, { localOnly: 1 });
        result.kept.push(row);
        continue;
      }
      const removed = await removeFeed(row.id);
      if (removed) result.removed.feeds.push(removed);
    }

    for (const folder of await db.folders.toArray()) {
      if (folderIds.has(folderKey(folder.name))) continue;
      await db.feeds.where('folderId').equals(folder.id).modify({ folderId: null });
      await db.folders.delete(folder.id);
      result.removed.folders.push(folder);
    }

    await setSetting('feedSync', { ...state, base: target, lastSyncAt: now, problem: null });
    return result;
  });
}
