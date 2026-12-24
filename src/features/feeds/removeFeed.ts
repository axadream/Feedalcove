import { db } from '@/db/db';
import type { Article, DeletedArticle, Feed, Folder } from '@/db/schema';
import { AlreadySubscribedError } from './addFeed';

/** Everything needed to undo an unsubscribe (Undo toast). */
export interface RemovedFeed {
  feed: Feed;
  articles: Article[];
  /** Tombstones of deleted articles belonging to the feed (ARCHITECTURE §2.5). */
  tombstones: DeletedArticle[];
}

/** Everything needed to undo the removal of several feeds and their folders. */
export interface RemovedFeeds {
  feeds: RemovedFeed[];
  folders: Folder[];
}

/**
 * Unsubscribe: delete the feed, its articles, their tombstones and its sync log. Returns a snapshot
 * for restoreFeed, or null when the feed does not exist.
 */
export async function removeFeed(feedId: string): Promise<RemovedFeed | null> {
  return db.transaction('rw', [db.feeds, db.articles, db.syncLog, db.deletedArticles], async () => {
    const feed = await db.feeds.get(feedId);
    if (!feed) return null;
    const articles = await db.articles.where('feedId').equals(feedId).toArray();
    const tombstones = await db.deletedArticles.where('feedId').equals(feedId).toArray();
    await db.articles.where('feedId').equals(feedId).delete();
    await db.deletedArticles.where('feedId').equals(feedId).delete();
    await db.syncLog.where('feedId').equals(feedId).delete();
    await db.feeds.delete(feedId);
    return { feed, articles, tombstones };
  });
}

/** Undo removeFeed. Throws AlreadySubscribedError if the URL was subscribed again meanwhile. */
export async function restoreFeed(snapshot: RemovedFeed): Promise<void> {
  await db.transaction('rw', [db.feeds, db.articles, db.deletedArticles], async () => {
    const clash = await db.feeds.where('url').equals(snapshot.feed.url).first();
    if (clash && clash.id !== snapshot.feed.id) throw new AlreadySubscribedError(snapshot.feed.url, clash.id);
    await db.feeds.put(snapshot.feed);
    await db.articles.bulkPut(snapshot.articles);
    await db.deletedArticles.bulkPut(snapshot.tombstones);
  });
}

/** Undo the removal of several feeds, all or nothing. Throws AlreadySubscribedError like restoreFeed. */
export async function restoreFeeds(removed: RemovedFeeds): Promise<void> {
  await db.transaction('rw', [db.feeds, db.folders, db.articles, db.deletedArticles], async () => {
    await db.folders.bulkPut(removed.folders);
    for (const snapshot of removed.feeds) await restoreFeed(snapshot);
  });
}
