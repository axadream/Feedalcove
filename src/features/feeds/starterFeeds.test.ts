import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { DB_NAME, STORES_V1 } from '@/db/migrations';
import type { Article, Feed } from '@/db/schema';
import { setSetting } from '@/features/settings/settings';
import { AlreadySubscribedError } from './addFeed';
import { createFolder, moveFeedToFolder, renameFolder } from './folders';
import {
  addMissingStarters,
  addStarterFeedsOnFirstInstall,
  countStarterFeeds,
  removeAddedStarters,
  removeStarterFeeds,
} from './starterFeeds';
import { removeFeed, restoreFeeds } from './removeFeed';

const FOLDERS = ['Feedalcove', 'News', 'Tech and science', 'Christian', 'AI'];

const ownFeed = (id: string, folderId: string | null = null): Feed => ({
  id,
  url: `https://example.com/${id}.xml`,
  title: id,
  folderId,
  sortOrder: 1,
  isFavorite: 0,
  manual: 0,
  errorCount: 0,
  titleCustomized: 0,
  createdAt: 1,
  updatedAt: 1,
});

const article = (id: string, feedId: string): Article => ({
  id,
  feedId,
  guid: id,
  link: '',
  title: id,
  summary: '',
  contentRaw: '',
  publishedAt: 1,
  fetchedAt: 1,
  isRead: 0,
  isReadLater: 0,
  isFavorite: 0,
});

const folderNames = async () => (await db.folders.orderBy('sortOrder').toArray()).map((f) => f.name);
const folderId = async (name: string) => (await db.folders.toArray()).find((f) => f.name === name)!.id;
const byId = <T extends { id: string }>(rows: T[]) => rows.sort((a, b) => a.id.localeCompare(b.id));

/** The browser database is gone, as before a first install. */
beforeEach(async () => {
  await db.delete();
});

describe('addStarterFeedsOnFirstInstall', () => {
  it('gives a new install 23 marked feeds in five folders', async () => {
    await addStarterFeedsOnFirstInstall();
    const feeds = await db.feeds.toArray();
    expect(feeds).toHaveLength(23);
    expect(feeds.every((f) => f.starter === 1 && f.folderId !== null && f.url.startsWith('https://'))).toBe(true);
    expect(await folderNames()).toEqual(FOLDERS);
    expect(feeds.map((f) => f.url)).toEqual(
      expect.arrayContaining(['https://alepax.com/feed.xml', 'https://alepax.com/Feedalcove/feed.xml']),
    );
  });

  it('adds them when something else is waiting for the database at the same time', async () => {
    await Promise.all([addStarterFeedsOnFirstInstall(), setSetting('storagePersistAskedAt', 1), db.feeds.count()]);
    expect(await db.feeds.count()).toBe(23);
  });

  it('leaves an existing database without feeds as it is', async () => {
    await db.open();
    db.close({ disableAutoOpen: false });
    await addStarterFeedsOnFirstInstall();
    expect(await db.feeds.count()).toBe(0);
    expect(await db.folders.count()).toBe(0);
  });

  it('leaves an existing database with feeds as it is', async () => {
    await db.open();
    await db.feeds.add(ownFeed('mine'));
    db.close({ disableAutoOpen: false });
    await addStarterFeedsOnFirstInstall();
    expect(await db.feeds.toArray()).toEqual([ownFeed('mine')]);
  });

  it('leaves a database from version 1 as it is', async () => {
    const old = new Dexie(DB_NAME);
    old.version(1).stores(STORES_V1);
    await old.open();
    old.close();
    await addStarterFeedsOnFirstInstall();
    expect(db.verno).toBe(2);
    expect(await db.feeds.count()).toBe(0);
  });

  it('does not bring them back after "Delete all data"', async () => {
    await addStarterFeedsOnFirstInstall();
    await Promise.all(db.tables.map((table) => table.clear()));
    db.close({ disableAutoOpen: false });
    await addStarterFeedsOnFirstInstall();
    expect(await db.feeds.count()).toBe(0);
  });
});

describe('addMissingStarters', () => {
  const state = async () => ({ feeds: byId(await db.feeds.toArray()), folders: byId(await db.folders.toArray()) });

  it('fills an empty list, and undo empties it again', async () => {
    await db.open();
    const added = await addMissingStarters();
    expect(await countStarterFeeds()).toEqual({ present: 23, missing: 0 });
    expect(await folderNames()).toEqual(FOLDERS);
    await db.articles.add(article('a', added.feedIds[0]!));

    const removed = await removeAddedStarters(added);
    expect(removed.feeds).toHaveLength(23);
    expect(await Promise.all([db.feeds.count(), db.folders.count(), db.articles.count()])).toEqual([0, 0, 0]);
  });

  it('adds only the missing ones, also next to a feed the user added, and undo restores the earlier state', async () => {
    await addStarterFeedsOnFirstInstall();
    const [own, gone, ...rest] = await db.feeds.toArray();
    await removeFeed(own!.id);
    await db.feeds.add({ ...ownFeed('mine'), url: own!.url });
    await removeFeed(gone!.id);
    for (const feed of rest.filter((f) => f.folderId === rest.at(-1)!.folderId)) await removeFeed(feed.id);
    await db.folders.delete(rest.at(-1)!.folderId!);
    const before = await state();
    const { missing } = await countStarterFeeds();
    expect(missing).toBe(23 - before.feeds.length);

    const added = await addMissingStarters();
    expect(added.feedIds).toHaveLength(missing);
    const urls = (await db.feeds.toArray()).map((f) => f.url);
    expect(urls).toHaveLength(23);
    expect(new Set(urls).size).toBe(23);
    expect(await folderNames()).toHaveLength(5);

    await removeAddedStarters(added);
    expect(await state()).toEqual(before);
  });

  it('adds nothing the second time, also when pressed twice at once', async () => {
    await db.open();
    const both = await Promise.all([addMissingStarters(), addMissingStarters()]);
    expect(both.map((a) => a.feedIds.length)).toEqual([23, 0]);
    expect(await addMissingStarters()).toEqual({ feedIds: [], folderIds: [] });
    expect(await db.feeds.count()).toBe(23);
  });

  it('keeps a new folder on undo when it holds another feed by now', async () => {
    await db.open();
    const added = await addMissingStarters();
    await db.feeds.add(ownFeed('mine', await folderId('News')));
    await removeAddedStarters(added);
    expect((await db.feeds.toArray()).map((f) => f.id)).toEqual(['mine']);
    expect(await folderNames()).toEqual(['News']);
  });
});

describe('removeStarterFeeds', () => {
  beforeEach(async () => {
    await addStarterFeedsOnFirstInstall();
  });

  it('removes the feeds with their articles and folders, and undo brings everything back', async () => {
    const first = (await db.feeds.toArray())[0]!;
    await db.articles.add(article('a', first.id));
    const before = { feeds: byId(await db.feeds.toArray()), folders: byId(await db.folders.toArray()) };

    const removed = await removeStarterFeeds();
    expect(removed.feeds).toHaveLength(23);
    expect(await Promise.all([db.feeds.count(), db.folders.count(), db.articles.count()])).toEqual([0, 0, 0]);
    expect(await countStarterFeeds()).toEqual({ present: 0, missing: 23 });

    await restoreFeeds(removed);
    expect({ feeds: byId(await db.feeds.toArray()), folders: byId(await db.folders.toArray()) }).toEqual(before);
    expect(await db.articles.count()).toBe(1);
  });

  it("keeps the user's feeds and every folder that is not an empty starter folder", async () => {
    await db.feeds.add(ownFeed('mine', await folderId('News')));
    const own = await createFolder('My folder');
    await moveFeedToFolder((await db.feeds.where('folderId').equals(await folderId('AI')).first())!.id, own.id);
    await renameFolder(await folderId('Christian'), 'Faith');

    await removeStarterFeeds();
    expect((await db.feeds.toArray()).map((f) => f.id)).toEqual(['mine']);
    expect((await folderNames()).sort()).toEqual(['Faith', 'My folder', 'News']);
  });

  it('restores nothing when one of the feeds was added again meanwhile', async () => {
    const removed = await removeStarterFeeds();
    await db.feeds.add({ ...ownFeed('again'), url: removed.feeds[5]!.feed.url });
    await expect(restoreFeeds(removed)).rejects.toThrow(AlreadySubscribedError);
    expect(await db.feeds.count()).toBe(1);
    expect(await db.folders.count()).toBe(0);
  });
});
