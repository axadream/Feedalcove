/* Writes merged watch lists and saved links to this device's database. */
import { db } from '@/db/db';
import type { Article, LinkList } from '@/db/schema';
import { deleteArticle, restoreArticle } from '@/features/articles/articleActions';
import { removeFeed, restoreFeed, type RemovedFeed } from '@/features/feeds/removeFeed';
import { buildListArticle, buildListFeed, buildVideoArticle, ensureList } from '@/features/lists/lists';
import { setSetting } from '@/features/settings/settings';
import { youTubeVideoIdOf } from '@/lib/youtube';
import { isWebAddress, shorten } from './feedList';
import { listMap, listUrl, localLists, pageMap, readLocalLinks, videoKey, videoMap } from './linkList';
import { mergeLinks, NO_LINKS, renameIds, sameNameLists } from './mergeLinks';
import { requireSyncOn } from './syncState';

/** What a sync deleted here, for Undo. */
export interface RemovedLinks {
  lists: RemovedFeed[];
  /** Deleted from lists that are still there. */
  articles: Article[];
}

const TABLES = [db.feeds, db.articles, db.syncLog, db.deletedArticles, db.settings];

/** Ids and guids of a list, without the page texts. */
async function rowsOf(feedId: string): Promise<{ id: string; guid: string }[]> {
  const rows: { id: string; guid: string }[] = [];
  await db.articles.where('feedId').equals(feedId).each(({ id, guid }) => rows.push({ id, guid }));
  return rows;
}

async function addRow(article: Article): Promise<void> {
  await db.deletedArticles.delete([article.feedId, article.guid]);
  await db.articles.add(article);
}

/**
 * Makes this device match `target`, the links that are online now. `snapshot` is the local list that went into it:
 * what the user changed since then is merged again, stays, and goes online with the next sync.
 */
export async function applyLinks(uid: string, snapshot: LinkList, target: LinkList): Promise<RemovedLinks> {
  return db.transaction('rw', TABLES, async () => {
    const state = await requireSyncOn('linkSync', uid);
    const base = state.base ?? NO_LINKS;
    const removed: RemovedLinks = { lists: [], articles: [] };

    // A list that takes an online id keeps its row, so nothing in it is lost.
    const current = await readLocalLinks();
    const joined = sameNameLists(base, current, target);
    const before = await localLists();
    for (const [from, to] of joined) await db.feeds.update(before.watch.get(from)!.id, { url: listUrl(to) });
    const local = renameIds(current, joined);

    const seen = renameIds(snapshot, sameNameLists(base, snapshot, target));
    const merged = mergeLinks(seen, local, target);
    const { watch, saved } = await localLists();

    for (const { id, name, created } of merged.lists) {
      const row = watch.get(id);
      if (!row) {
        const feed = buildListFeed('watch', name, created, id);
        await db.feeds.add(feed);
        watch.set(id, feed);
      } else if (shorten(row.title) !== name) {
        await db.feeds.update(row.id, { title: name });
      }
    }

    const hereVideos = videoMap(local);
    const wantedVideos = videoMap(merged);
    for (const [key, video] of wantedVideos) {
      if (hereVideos.has(key)) continue;
      await addRow(buildVideoArticle(watch.get(video.list)!.id, video.id, video.title, video.added));
    }
    const herePages = pageMap(local);
    const wantedPages = pageMap(merged);
    const newPages = merged.pages.filter((page) => !herePages.has(page.url));
    if (newPages.length > 0) {
      const list = saved[0] ?? (await ensureList('saved'));
      for (const { url, title, added } of newPages) await addRow(buildListArticle(list.id, url, url, title, added));
    }

    const drop = async (id: string): Promise<void> => {
      const article = await deleteArticle(id);
      if (article) removed.articles.push(article);
    };
    const wantedLists = listMap(merged);
    for (const [id, feed] of watch) {
      if (!wantedLists.has(id)) {
        const list = await removeFeed(feed.id);
        if (list) removed.lists.push(list);
        continue;
      }
      for (const row of await rowsOf(feed.id)) {
        const video = youTubeVideoIdOf(row.guid);
        if (video !== null && !wantedVideos.has(videoKey({ list: id, id: video }))) await drop(row.id);
      }
    }
    for (const feed of saved) {
      for (const row of await rowsOf(feed.id)) {
        if (isWebAddress(row.guid) && !wantedPages.has(row.guid)) await drop(row.id);
      }
    }

    await setSetting('linkSync', { ...state, base: target, lastSyncAt: Date.now(), problem: null });
    return removed;
  });
}

/** Undo, all or nothing. The next sync puts them back online. */
export async function restoreLinks(removed: RemovedLinks): Promise<void> {
  await db.transaction('rw', [db.feeds, db.articles, db.deletedArticles], async () => {
    for (const list of removed.lists) await restoreFeed(list);
    for (const article of removed.articles) await restoreArticle(article);
  });
}
