import type { FeedList, SyncedFeed, SyncedFolder } from '@/db/schema';
import { feedKey, folderKey } from './feedList';

/**
 * Compares two lists with the last one both sides had (`base`). An entry of the base that is missing on one side
 * was deleted there; an entry that is not in the base is new. So no clocks and no list of deletions are needed.
 */
function mergeRows<T>(
  base: Map<string, T>,
  local: Map<string, T>,
  remote: Map<string, T>,
  /** Both sides have the row; `b` is undefined when they never synced it. */
  both: (l: T, r: T, b: T | undefined) => T,
): Map<string, T> {
  const merged = new Map<string, T>();
  for (const [key, r] of remote) {
    const l = local.get(key);
    if (l) merged.set(key, both(l, r, base.get(key)));
    else if (!base.has(key)) merged.set(key, r);
  }
  for (const [key, l] of local) {
    if (!remote.has(key) && !base.has(key)) merged.set(key, l);
  }
  return merged;
}

/** A change made here wins over the online value; without one the online value is taken. */
const pick = <T>(l: T, r: T, b: T): T => (l === b ? r : l);

const folderOf = (feed: SyncedFeed) => (feed.folder === null ? null : folderKey(feed.folder));
/** A title that comes from the feed itself is no change of the user's. */
const ownTitle = (feed: SyncedFeed) => (feed.renamed ? feed.title : null);

function mergeFeed(l: SyncedFeed, r: SyncedFeed, b: SyncedFeed | undefined): SyncedFeed {
  if (!b) {
    // Both devices had the feed before they first met: the online list leads, but a chosen name or mark is not lost.
    const named = l.renamed && !r.renamed ? l : r;
    return {
      ...r,
      title: named.title,
      renamed: named.renamed,
      folder: r.folder ?? l.folder,
      favorite: l.favorite || r.favorite ? 1 : 0,
    };
  }
  const titled = ownTitle(l) === ownTitle(b) ? r : l;
  return {
    url: r.url,
    title: titled.title,
    renamed: titled.renamed,
    folder: folderOf(l) === folderOf(b) ? r.folder : l.folder,
    favorite: pick(l.favorite, r.favorite, b.favorite),
    starter: pick(l.starter, r.starter, b.starter),
    order: pick(l.order, r.order, b.order),
  };
}

function mergeFolder(l: SyncedFolder, r: SyncedFolder, b: SyncedFolder | undefined): SyncedFolder {
  return b ? { name: pick(l.name, r.name, b.name), order: pick(l.order, r.order, b.order) } : r;
}

const feedMap = (list: FeedList) => new Map(list.feeds.map((f) => [feedKey(f.url), f]));
const folderMap = (list: FeedList) => new Map(list.folders.map((f) => [folderKey(f.name), f]));

/** The list both sides should have. `base` is what this device and the online list agreed on last time. */
export function mergeLists(base: FeedList, local: FeedList, remote: FeedList): FeedList {
  const feeds = [...mergeRows(feedMap(base), feedMap(local), feedMap(remote), mergeFeed).values()];
  const folders = mergeRows(folderMap(base), folderMap(local), folderMap(remote), mergeFolder);
  return {
    feeds: feeds.map((feed) => {
      if (feed.folder === null) return feed;
      const key = folderKey(feed.folder);
      let folder = folders.get(key);
      if (!folder) {
        // Deleted on one device while another one put a feed in it.
        folder = { name: feed.folder, order: feed.order };
        folders.set(key, folder);
      }
      return { ...feed, folder: folder.name };
    }),
    folders: [...folders.values()],
  };
}
