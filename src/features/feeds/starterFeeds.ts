import starterOpml from '../../../default-feeds.opml?raw';
import { db } from '@/db/db';
import type { Folder } from '@/db/schema';
import { parseOpml } from '@/lib/opml/parseOpml';
import { importOpml } from './addFeed';
import { deleteFolder } from './folders';
import { removeFeed, restoreFeed, type RemovedFeed } from './removeFeed';

/**
 * Give a new install its starter feeds. Dexie's `populate` event fires only when the browser database
 * is created, so an existing database never gets them, even with no feeds. Call once, before anything
 * else opens the database. The scheduler's first sync fetches the articles.
 */
export async function addStarterFeedsOnFirstInstall(): Promise<void> {
  let created = false;
  db.on('populate', () => {
    created = true;
  });
  await db.open();
  if (!created) return;
  const starters = parseOpml(starterOpml);
  // All or nothing. The callback must be async itself, or Dexie commits before importOpml is done.
  await db.transaction('rw', db.feeds, db.folders, async () => {
    await importOpml(starters, { starter: true });
  });
}

const starterFeeds = () => db.feeds.filter((f) => f.starter === 1);

export async function countStarterFeeds(): Promise<number> {
  return starterFeeds().count();
}

/** Everything needed to undo removeStarterFeeds. */
export interface RemovedStarterFeeds {
  feeds: RemovedFeed[];
  folders: Folder[];
}

/**
 * Unsubscribe from every starter feed that is left. A folder this empties goes too if it still has the
 * name of a starter folder; a renamed folder, or one that holds another feed, stays.
 */
export async function removeStarterFeeds(): Promise<RemovedStarterFeeds> {
  const starterFolders = new Set(parseOpml(starterOpml).folders);
  return db.transaction('rw', [db.feeds, db.folders, db.articles, db.syncLog, db.deletedArticles], async () => {
    const starters = await starterFeeds().toArray();
    const removed: RemovedStarterFeeds = { feeds: [], folders: [] };
    for (const { id } of starters) {
      const snapshot = await removeFeed(id);
      if (snapshot) removed.feeds.push(snapshot);
    }
    for (const folderId of new Set(starters.map((f) => f.folderId))) {
      const folder = folderId === null ? undefined : await db.folders.get(folderId);
      if (!folder || !starterFolders.has(folder.name)) continue;
      if ((await db.feeds.where('folderId').equals(folder.id).count()) > 0) continue;
      await deleteFolder(folder.id);
      removed.folders.push(folder);
    }
    return removed;
  });
}

/** Undo removeStarterFeeds, all or nothing. Throws AlreadySubscribedError like restoreFeed. */
export async function restoreStarterFeeds(removed: RemovedStarterFeeds): Promise<void> {
  await db.transaction('rw', [db.feeds, db.folders, db.articles, db.deletedArticles], async () => {
    await db.folders.bulkPut(removed.folders);
    for (const snapshot of removed.feeds) await restoreFeed(snapshot);
  });
}
