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

/** Addresses of the starter feeds that are not in the list. One the user added counts as there. */
async function missingStarters(): Promise<string[]> {
  const urls = new Set(await db.feeds.orderBy('url').keys());
  return parseOpml(starterOpml)
    .feeds.map((f) => f.xmlUrl)
    .filter((url) => !urls.has(normalizeFeedUrl(url)));
}

/** How many starter feeds are in the list, and how many "Add starter feeds" would add. */
export async function countStarterFeeds(): Promise<{ present: number; missing: number }> {
  const [present, missing] = await Promise.all([starterFeeds().count(), missingStarters()]);
  return { present, missing: missing.length };
}

export interface AddedStarters {
  feedIds: string[];
  /** Only the folders that did not exist before. */
  folderIds: string[];
}

/** For the user's request only: adds the starter feeds that are missing, all or nothing. */
export async function addMissingStarters(): Promise<AddedStarters> {
  return db.transaction('rw', db.feeds, db.folders, async () => {
    const before = new Set(await db.folders.toCollection().primaryKeys());
    const { addedFeedIds } = await importOpml(parseOpml(starterOpml), { selected: await missingStarters(), starter: true });
    await db.feeds.where('id').anyOf(addedFeedIds).modify({ starterRequested: 1 });
    const folderIds = (await db.folders.toCollection().primaryKeys()).filter((id) => !before.has(id));
    return { feedIds: addedFeedIds, folderIds };
  });
}

/** Undo addMissingStarters. A folder that holds another feed by now stays. */
export async function removeAddedStarters({ feedIds, folderIds }: AddedStarters): Promise<RemovedFeeds> {
  return db.transaction('rw', [db.feeds, db.folders, db.articles, db.syncLog, db.deletedArticles], async () => {
    const removed: RemovedFeeds = { feeds: [], folders: [] };
    for (const id of feedIds) {
      const snapshot = await removeFeed(id);
      if (snapshot) removed.feeds.push(snapshot);
    }
    for (const id of folderIds) {
      const folder = await db.folders.get(id);
      if (!folder || (await db.feeds.where('folderId').equals(id).count()) > 0) continue;
      await deleteFolder(id);
      removed.folders.push(folder);
    }
    return removed;
  });
}

/**
 * Unsubscribe from every starter feed that is left. A folder this empties goes too if it still has the
 * name of a starter folder; a renamed folder, or one that holds another feed, stays.
 */
export async function removeStarterFeeds(): Promise<RemovedFeeds> {
  const starterFolders = new Set(parseOpml(starterOpml).folders);
  return db.transaction('rw', [db.feeds, db.folders, db.articles, db.syncLog, db.deletedArticles], async () => {
    const starters = await starterFeeds().toArray();
    const used = new Set(starters.map((f) => f.folderId));
    const folderIds = await db.folders.filter((f) => used.has(f.id) && starterFolders.has(f.name)).primaryKeys();
    return removeAddedStarters({ feedIds: starters.map((f) => f.id), folderIds });
  });
}

export async function hasSavedArticles(feedId: string): Promise<boolean> {
  const saved = db.articles.where('feedId').equals(feedId).filter((a) => a.isReadLater === 1 || a.isFavorite === 1);
  return (await saved.count()) > 0;
}

/**
 * Starter feeds the user has done nothing with: not asked for, renamed, moved or marked, and without saved articles.
 * Also the folders that hold nothing else.
 */
export async function untouchedStarters(): Promise<{ feeds: Feed[]; folders: Folder[] }> {
  const homes = new Map(parseOpml(starterOpml).feeds.map((f) => [normalizeFeedUrl(f.xmlUrl), f.folder]));
  const [all, folders] = await Promise.all([db.feeds.toArray(), db.folders.toArray()]);
  const names = new Map(folders.map((f) => [f.id, f.name]));
  const feeds: Feed[] = [];
  for (const feed of all) {
    const inPlace = feed.folderId !== null && names.get(feed.folderId) === homes.get(feed.url);
    if (feed.starter !== 1 || feed.starterRequested === 1 || !inPlace || feed.titleCustomized === 1 || feed.isFavorite === 1) continue;
    if (!(await hasSavedArticles(feed.id))) feeds.push(feed);
  }
  const untouched = new Set(feeds);
  const used = new Set(feeds.map((f) => f.folderId));
  const shared = new Set(all.filter((f) => !untouched.has(f)).map((f) => f.folderId));
  return { feeds, folders: folders.filter((f) => used.has(f.id) && !shared.has(f.id)) };
}
