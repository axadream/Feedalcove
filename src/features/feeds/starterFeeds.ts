import starterOpml from '../../../default-feeds.opml?raw';
import { db } from '@/db/db';
import type { Feed, Folder } from '@/db/schema';
import { parseOpml } from '@/lib/opml/parseOpml';
import { normalizeFeedUrl } from '@/lib/url';
import { importOpml } from './addFeed';
import { deleteFolder } from './folders';
import { removeFeed, type RemovedFeeds } from './removeFeed';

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

/**
 * Unsubscribe from every starter feed that is left. A folder this empties goes too if it still has the
 * name of a starter folder; a renamed folder, or one that holds another feed, stays.
 */
export async function removeStarterFeeds(): Promise<RemovedFeeds> {
  const starterFolders = new Set(parseOpml(starterOpml).folders);
  return db.transaction('rw', [db.feeds, db.folders, db.articles, db.syncLog, db.deletedArticles], async () => {
    const starters = await starterFeeds().toArray();
    const removed: RemovedFeeds = { feeds: [], folders: [] };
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

export async function hasSavedArticles(feedId: string): Promise<boolean> {
  const saved = db.articles.where('feedId').equals(feedId).filter((a) => a.isReadLater === 1 || a.isFavorite === 1);
  return (await saved.count()) > 0;
}

/**
 * Starter feeds the user has done nothing with: not renamed, moved or marked, and without saved articles.
 * Also the folders that hold nothing else.
 */
export async function untouchedStarters(): Promise<{ feeds: Feed[]; folders: Folder[] }> {
  const homes = new Map(parseOpml(starterOpml).feeds.map((f) => [normalizeFeedUrl(f.xmlUrl), f.folder]));
  const [all, folders] = await Promise.all([db.feeds.toArray(), db.folders.toArray()]);
  const names = new Map(folders.map((f) => [f.id, f.name]));
  const feeds: Feed[] = [];
  for (const feed of all) {
    const inPlace = feed.folderId !== null && names.get(feed.folderId) === homes.get(feed.url);
    if (feed.starter !== 1 || !inPlace || feed.titleCustomized === 1 || feed.isFavorite === 1) continue;
    if (!(await hasSavedArticles(feed.id))) feeds.push(feed);
  }
  const untouched = new Set(feeds);
  const used = new Set(feeds.map((f) => f.folderId));
  const shared = new Set(all.filter((f) => !untouched.has(f)).map((f) => f.folderId));
  return { feeds, folders: folders.filter((f) => used.has(f.id) && !shared.has(f.id)) };
}
