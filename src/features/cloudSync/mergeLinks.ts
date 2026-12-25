import type { LinkList, SyncedWatchList } from '@/db/schema';
import { listMap, pageMap, videoMap } from './linkList';
import { mergeRows, pick } from './merge';

export const NO_LINKS: LinkList = { lists: [], videos: [], pages: [] };

const nameKey = (list: SyncedWatchList) => list.name.trim().toLowerCase();

/**
 * Watch lists made on two devices before they met: a local list that is new takes the id of a new online list with
 * the same name, so "Watch later" is not there twice. Returns online ids by local id.
 */
export function sameNameLists(base: LinkList, local: LinkList, online: LinkList): Map<string, string> {
  const [known, here, there] = [listMap(base), listMap(local), listMap(online)];
  const free = new Map<string, string>();
  for (const list of online.lists) {
    if (!known.has(list.id) && !here.has(list.id) && !free.has(nameKey(list))) free.set(nameKey(list), list.id);
  }
  const ids = new Map<string, string>();
  for (const list of local.lists) {
    const id = free.get(nameKey(list));
    if (id === undefined || known.has(list.id) || there.has(list.id)) continue;
    ids.set(list.id, id);
    free.delete(nameKey(list));
  }
  return ids;
}

export function renameIds(list: LinkList, ids: Map<string, string>): LinkList {
  if (ids.size === 0) return list;
  return {
    ...list,
    lists: list.lists.map((l) => ({ ...l, id: ids.get(l.id) ?? l.id })),
    videos: list.videos.map((v) => ({ ...v, list: ids.get(v.list) ?? v.list })),
  };
}

/** The links both sides should have. `base` is what this device and the online list agreed on last time. */
export function mergeLinks(base: LinkList, local: LinkList, online: LinkList): LinkList {
  const mine = renameIds(local, sameNameLists(base, local, online));
  const lists = mergeRows(listMap(base), listMap(mine), listMap(online), (l, r, b) =>
    b ? { ...r, name: pick(l.name, r.name, b.name) } : r,
  );
  // Items are only added or deleted, never edited.
  const videos = mergeRows(videoMap(base), videoMap(mine), videoMap(online), (_l, r) => r);
  const pages = mergeRows(pageMap(base), pageMap(mine), pageMap(online), (_l, r) => r);

  // Deleted on one device while another one put a video in it.
  const all = new Map([...listMap(online), ...listMap(mine)]);
  for (const { list } of videos.values()) if (!lists.has(list)) lists.set(list, all.get(list)!);
  return { lists: [...lists.values()], videos: [...videos.values()], pages: [...pages.values()] };
}
