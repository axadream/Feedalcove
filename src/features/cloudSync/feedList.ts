/* The synced feed list: read from the database, written as text, and checked when it comes back. */
import { db } from '@/db/db';
import type { Feed, FeedList, FeedSyncProblem, Folder, SyncedFeed, SyncedFolder } from '@/db/schema';
import { folderKey } from '@/features/feeds/folders';
import { normalizeFeedUrl } from '@/lib/url';

const MAX_URL = 2000;
const MAX_NAME = 300;

/** A sync that cannot go on, with the reason the UI has a text for. */
export class FeedSyncError extends Error {
  readonly problem: FeedSyncProblem;

  constructor(problem: FeedSyncProblem, detail = '') {
    super(`Feed list sync: ${problem} ${detail}`.trim());
    this.name = 'FeedSyncError';
    this.problem = problem;
  }
}

export const damaged = (what: string) => new FeedSyncError('damaged', what);

export const feedKey = (url: string): string => normalizeFeedUrl(url);
/** Key of the folder a feed is in; null = unfiled. */
export const folderOf = (feed: SyncedFeed): string | null => (feed.folder === null ? null : folderKey(feed.folder));

export const shorten = (text: string) => text.slice(0, MAX_NAME);
/** Key of a local folder in the synced list, where long names are shortened. */
export const localFolderKey = (folder: Folder): string => folderKey(shorten(folder.name));

export function isWebAddress(url: string): boolean {
  return url.length <= MAX_URL && /^https?:\/\//i.test(url) && URL.canParse(url);
}

/** Saved pages, video lists, pasted feeds and feeds kept only on this device never leave it. */
export function isSyncable(feed: Feed): boolean {
  return feed.manual !== 1 && feed.localOnly !== 1 && isWebAddress(feed.url);
}

/** For feeds and the folders they may be in; a missing folder counts as unfiled. */
export function feedConverter(folders: Folder[]): (feed: Feed) => SyncedFeed {
  const names = new Map(folders.map((f) => [f.id, f.name]));
  return (feed) => ({
    url: feedKey(feed.url),
    title: shorten(feed.title),
    renamed: feed.titleCustomized,
    folder: feed.folderId === null ? null : shorten(names.get(feed.folderId) ?? '') || null,
    favorite: feed.isFavorite,
    starter: feed.starter ?? 0,
    order: feed.sortOrder,
  });
}

export const toSyncedFolder = (folder: Folder): SyncedFolder => ({ name: shorten(folder.name), order: folder.sortOrder });

/** This device's list. Call it inside a transaction when something else must belong to the same moment. */
export async function readLocalList(): Promise<FeedList> {
  const [feeds, folders] = await Promise.all([db.feeds.toArray(), db.folders.orderBy('sortOrder').toArray()]);
  return { feeds: feeds.filter(isSyncable).map(feedConverter(folders)), folders: folders.map(toSyncedFolder) };
}

/** Defaults are left out to keep the record small. */
export function serializeList(list: FeedList): string {
  return JSON.stringify({
    folders: list.folders,
    feeds: list.feeds.map((f) => ({
      url: f.url,
      title: f.title,
      order: f.order,
      ...(f.folder === null ? {} : { folder: f.folder }),
      ...(f.renamed ? { renamed: 1 } : {}),
      ...(f.favorite ? { favorite: 1 } : {}),
      ...(f.starter ? { starter: 1 } : {}),
    })),
  });
}

export function record(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw damaged(what);
  return value as Record<string, unknown>;
}

export function name(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length > MAX_NAME) throw damaged(what);
  return value;
}

function order(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw damaged('order');
  return value;
}

const flag = (value: unknown) => (value === 1 ? 1 : 0);

export function rows(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw damaged(what);
  return value;
}

export function parseRoot(text: string): Record<string, unknown> {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw damaged('not JSON');
  }
  return record(json, 'list');
}

/** Reads the online text. It comes from the internet: anything unexpected is refused as a whole. */
export function parseList(text: string): FeedList {
  const root = parseRoot(text);
  const feeds = new Map<string, SyncedFeed>();
  for (const row of rows(root.feeds, 'feeds')) {
    const f = record(row, 'feed');
    if (typeof f.url !== 'string' || !isWebAddress(f.url)) throw damaged('address');
    const url = feedKey(f.url);
    feeds.set(url, {
      url,
      title: name(f.title, 'title'),
      renamed: flag(f.renamed),
      folder: f.folder === undefined ? null : name(f.folder, 'folder'),
      favorite: flag(f.favorite),
      starter: flag(f.starter),
      order: order(f.order),
    });
  }
  const folders = new Map<string, SyncedFolder>();
  for (const row of rows(root.folders, 'folders')) {
    const f = record(row, 'folder');
    const folderName = name(f.name, 'folder name');
    if (!folderName.trim()) throw damaged('folder name');
    folders.set(folderKey(folderName), { name: folderName, order: order(f.order) });
  }
  return { feeds: [...feeds.values()], folders: [...folders.values()] };
}

/** What the user can see and change, in a fixed order. Equal text = nothing to sync. */
export function fingerprint(list: FeedList): string {
  const feeds = list.feeds.map((f) =>
    JSON.stringify([f.url, f.renamed ? f.title : null, folderOf(f), f.favorite, f.starter, f.order]),
  );
  const folders = list.folders.map((f) => JSON.stringify([f.name, f.order]));
  return JSON.stringify([feeds.sort(), folders.sort()]);
}

export const sameList = (a: FeedList, b: FeedList): boolean => fingerprint(a) === fingerprint(b);
