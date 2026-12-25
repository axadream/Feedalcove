/* The synced watch lists and saved links: read from the database, written as text, and checked when they come back. */
import Dexie from 'dexie';
import { db } from '@/db/db';
import type { Feed, LinkList, SyncedPage, SyncedVideo, SyncedWatchList } from '@/db/schema';
import { isYouTubeVideoId, youTubeVideoIdOf } from '@/lib/youtube';
import { damaged, isWebAddress, name, parseRoot, record, rows, shorten } from './feedList';

const LIST_ID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** The last moment a Date can hold: a later one would crash the page that shows it. */
const MAX_TIME = 8.64e15;

export const listUrl = (id: string): string => `manual:${id}`;

/** Id of a watch list, the same on every device; null for every other feed. */
export function listIdOf(feed: Feed): string | null {
  if (feed.listKind !== 'watch') return null;
  const id = feed.url.slice(listUrl('').length);
  return LIST_ID_RE.test(id) ? id : null;
}

export const videoKey = (video: Pick<SyncedVideo, 'list' | 'id'>): string => `${video.list} ${video.id}`;

export const listMap = (list: LinkList): Map<string, SyncedWatchList> => new Map(list.lists.map((l) => [l.id, l]));
export const videoMap = (list: LinkList): Map<string, SyncedVideo> => new Map(list.videos.map((v) => [videoKey(v), v]));
export const pageMap = (list: LinkList): Map<string, SyncedPage> => new Map(list.pages.map((p) => [p.url, p]));

/** The local feeds that take part in the sync. */
export async function localLists(): Promise<{ watch: Map<string, Feed>; saved: Feed[] }> {
  const feeds = await db.feeds.filter((f) => f.listKind !== undefined).toArray();
  const watch = new Map<string, Feed>();
  for (const feed of feeds) {
    const id = listIdOf(feed);
    if (id !== null) watch.set(id, feed);
  }
  return { watch, saved: feeds.filter((f) => f.listKind === 'saved') };
}

const toSyncedList = (id: string, feed: Feed): SyncedWatchList => ({
  id,
  name: shorten(feed.title),
  created: feed.createdAt,
});

/** This device's list. Call it inside a transaction when something else must belong to the same moment. */
export async function readLocalLinks(): Promise<LinkList> {
  const { watch, saved } = await localLists();
  const list: LinkList = { lists: [], videos: [], pages: [] };
  // Row by row: a saved page holds its whole text.
  for (const [id, feed] of watch) {
    list.lists.push(toSyncedList(id, feed));
    await db.articles.where('feedId').equals(feed.id).each((a) => {
      const video = youTubeVideoIdOf(a.guid);
      if (video !== null) list.videos.push({ list: id, id: video, title: shorten(a.title), added: a.publishedAt });
    });
  }
  for (const feed of saved) {
    await db.articles.where('feedId').equals(feed.id).each((a) => {
      if (isWebAddress(a.guid)) list.pages.push({ url: a.guid, title: shorten(a.title), added: a.publishedAt });
    });
  }
  return { ...list, pages: [...pageMap(list).values()] };
}

/** Text of what the user can change: names, and which items there are. Equal text = nothing to sync. */
function fingerprintOf(lists: Pick<SyncedWatchList, 'id' | 'name'>[], videoKeys: string[], urls: string[]): string {
  const sorted = (keys: string[]) => [...new Set(keys)].sort();
  return JSON.stringify([sorted(lists.map((l) => `${l.id} ${l.name}`)), sorted(videoKeys), sorted(urls)]);
}

export function linkFingerprint(list: LinkList): string {
  return fingerprintOf(list.lists, list.videos.map(videoKey), list.pages.map((p) => p.url));
}

export const sameLinks = (a: LinkList, b: LinkList): boolean => linkFingerprint(a) === linkFingerprint(b);

/** linkFingerprint of this device's list, from the index alone: it runs after every change, and page texts are long. */
export async function localLinkFingerprint(): Promise<string> {
  const { watch, saved } = await localLists();
  const guidsOf = async (feed: Feed): Promise<string[]> => {
    const range = db.articles.where('[feedId+guid]').between([feed.id, Dexie.minKey], [feed.id, Dexie.maxKey]);
    return ((await range.keys()) as unknown as [string, string][]).map(([, guid]) => guid);
  };
  const videoKeys: string[] = [];
  for (const [list, feed] of watch) {
    for (const guid of await guidsOf(feed)) {
      const id = youTubeVideoIdOf(guid);
      if (id !== null) videoKeys.push(videoKey({ list, id }));
    }
  }
  const urls = (await Promise.all(saved.map(guidsOf))).flat().filter(isWebAddress);
  return fingerprintOf([...watch].map(([id, feed]) => toSyncedList(id, feed)), videoKeys, urls);
}

/** Videos are written inside their list, which keeps the record small. */
export function serializeLinks(list: LinkList): string {
  return JSON.stringify({
    lists: list.lists.map(({ id, name: title, created }) => ({
      id,
      name: title,
      created,
      videos: list.videos.filter((v) => v.list === id).map((v) => ({ id: v.id, title: v.title, added: v.added })),
    })),
    pages: list.pages.map(({ url, title, added }) => ({ url, title, added })),
  });
}

function time(value: unknown): number {
  if (typeof value !== 'number' || !(Math.abs(value) <= MAX_TIME)) throw damaged('time');
  return value;
}

/** Reads the online text. It comes from the internet: anything unexpected is refused as a whole. */
export function parseLinks(text: string): LinkList {
  const root = parseRoot(text);
  const list: LinkList = { lists: [], videos: [], pages: [] };
  for (const row of rows(root.lists, 'lists')) {
    const l = record(row, 'watch list');
    if (typeof l.id !== 'string' || !LIST_ID_RE.test(l.id)) throw damaged('watch list id');
    list.lists.push({ id: l.id, name: name(l.name, 'watch list name'), created: time(l.created) });
    for (const item of rows(l.videos, 'videos')) {
      const v = record(item, 'video');
      if (typeof v.id !== 'string' || !isYouTubeVideoId(v.id)) throw damaged('video id');
      list.videos.push({ list: l.id, id: v.id, title: name(v.title, 'title'), added: time(v.added) });
    }
  }
  for (const row of rows(root.pages, 'pages')) {
    const p = record(row, 'page');
    if (typeof p.url !== 'string' || !isWebAddress(p.url)) throw damaged('address');
    list.pages.push({ url: p.url, title: name(p.title, 'title'), added: time(p.added) });
  }
  return {
    lists: [...listMap(list).values()],
    videos: [...videoMap(list).values()],
    pages: [...pageMap(list).values()],
  };
}
