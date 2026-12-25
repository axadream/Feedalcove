import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllData, db } from '@/db/db';
import type { Article, FeedList, SyncedFeed } from '@/db/schema';
import { feedRow } from '@/features/feeds/addFeed';
import { createFolder, moveFeedToFolder } from '@/features/feeds/folders';
import { removeFeed, restoreFeeds } from '@/features/feeds/removeFeed';
import { addMissingStarters, addStarterFeedsOnFirstInstall } from '@/features/feeds/starterFeeds';
import { getSetting, setSetting } from '@/features/settings/settings';
import { forgetOnlineList, forgetProblemOfOthers, pendingChanges, syncFeedList, turnSyncOff, turnSyncOn } from './cloudSync';
import { FeedSyncError, parseList, serializeList } from './feedList';

const online = vi.hoisted(() => ({
  text: null as string | null,
  uid: 'ana' as string | null,
  writes: 0,
  loaded: 0,
  error: null as unknown,
  /** Runs once between reading and writing, like another device or the user. */
  meanwhile: null as (() => Promise<void> | void) | null,
}));

vi.mock('@/features/account/firebaseAuth', () => ({ currentUid: async () => online.uid }));
vi.mock('./cloudList', () => {
  online.loaded += 1;
  return {
    /** Like Firestore: starts again when the list changed in between. */
    changeOnlineList: async (_uid: string, change: (text: string | null) => Promise<string | null>) => {
      for (;;) {
        if (online.error) throw online.error;
        const seen = online.text;
        const next = await change(seen);
        const meanwhile = online.meanwhile;
        online.meanwhile = null;
        await meanwhile?.();
        if (online.text !== seen) continue;
        if (next !== null) {
          online.text = next;
          online.writes += 1;
        }
        return;
      }
    },
    deleteOnlineList: async () => {
      if (online.error) throw online.error;
      online.text = null;
    },
  };
});

const url = (id: string) => `https://example.com/${id}.xml`;
const addLocal = async (id: string, folderId: string | null = null) => {
  await db.feeds.add({ ...feedRow(url(id), id, folderId, 1, 1), id });
};
const synced = (id: string, changes: Partial<SyncedFeed> = {}): SyncedFeed => ({
  url: url(id),
  title: id,
  renamed: 0,
  folder: null,
  favorite: 0,
  starter: 0,
  order: 1,
  ...changes,
});
const saveArticle = (feedId: string) =>
  db.articles.add({
    id: `${feedId}-1`,
    feedId,
    guid: '1',
    link: '',
    title: '',
    summary: '',
    contentRaw: '',
    publishedAt: 1,
    fetchedAt: 1,
    isRead: 0,
    isReadLater: 1,
    isFavorite: 0,
  } satisfies Article);

const localIds = async () => (await db.feeds.toArray()).map((f) => f.url.slice(20, -4)).sort();
const onlineIds = () =>
  parseList(online.text!)
    .feeds.map((f) => f.url.slice(20, -4))
    .sort();
/** What another device writes. */
const elsewhere = (change: (list: FeedList) => FeedList) => {
  online.text = serializeList(change(parseList(online.text!)));
};
const without = (id: string) => (list: FeedList) => ({ ...list, feeds: list.feeds.filter((f) => f.url !== url(id)) });

beforeEach(async () => {
  Object.assign(online, { text: null, uid: 'ana', writes: 0, error: null, meanwhile: null });
  await db.delete();
  await db.open();
});

describe('syncFeedList', () => {
  // First on purpose: a module loads once per file.
  it('loads nothing and uploads nothing before the user agrees', async () => {
    await addLocal('a');
    expect(await syncFeedList()).toBeNull();
    expect(await pendingChanges()).toBe('');
    expect(online).toMatchObject({ loaded: 0, text: null });
  });

  it('remembers that nobody is signed in when the session has ended, and only then', async () => {
    await setSetting('accountProvider', 'google.com');
    await turnSyncOn('ana');
    online.uid = 'dan';
    expect(await syncFeedList()).toBeNull();
    expect(await getSetting('accountProvider')).toBe('google.com');
    online.uid = null;
    expect(await syncFeedList()).toBeNull();
    expect(await getSetting('accountProvider')).toBe('');
    expect(await getSetting('feedSync')).toMatchObject({ uid: 'ana', on: true });
    expect(online.text).toBeNull();
  });

  it('forgets the problem of another account, also with sync off, but not its own', async () => {
    await setSetting('feedSync', { uid: 'ana', on: false, consentAt: 1, base: null, lastSyncAt: 1, problem: 'missing' });
    await forgetProblemOfOthers('ana');
    expect(await getSetting('feedSync')).toMatchObject({ problem: 'missing' });
    await forgetProblemOfOthers('dan');
    expect(await getSetting('feedSync')).toMatchObject({ uid: 'ana', on: false, problem: null });
  });

  it('uploads the list first, without pasted feeds and local lists', async () => {
    await addLocal('a', (await createFolder('News')).id);
    await db.feeds.add({ ...feedRow('manual:1', 'Saved pages', null, 1, 1), manual: 1, listKind: 'saved' });
    await turnSyncOn('ana');
    await syncFeedList();
    expect(onlineIds()).toEqual(['a']);
    expect(online.text).not.toContain('Saved pages');
    expect(parseList(online.text!).folders.map((f) => f.name)).toEqual(['News']);
    expect(await getSetting('feedSync')).toMatchObject({ problem: null, lastSyncAt: expect.any(Number) });
  });

  it('combines the lists on another device and removes no own feed', async () => {
    online.text = serializeList({
      feeds: [synced('b', { folder: 'News', favorite: 1 })],
      folders: [{ name: 'News', order: 1 }],
    });
    await addLocal('a');
    await turnSyncOn('ana');
    const result = await syncFeedList();
    expect(await localIds()).toEqual(['a', 'b']);
    expect(onlineIds()).toEqual(['a', 'b']);
    const added = await db.feeds.get(result!.addedIds[0]!);
    expect(added).toMatchObject({ url: url('b'), isFavorite: 1, folderId: (await db.folders.toArray())[0]!.id });
  });

  it('keeps feeds in a folder whose name is too long to sync in full', async () => {
    const folder = await createFolder('x'.repeat(350));
    await addLocal('a', folder.id);
    await turnSyncOn('ana');
    await syncFeedList();
    expect((await db.folders.toArray()).map((f) => f.id)).toEqual([folder.id]);
    expect((await db.feeds.get('a'))?.folderId).toBe(folder.id);
  });

  it('writes nothing when only a feed refresh changed the feeds', async () => {
    await addLocal('a');
    await turnSyncOn('ana');
    await syncFeedList();
    await db.feeds.update('a', { title: 'New title of the feed', updatedAt: 99, lastFetchedAt: 99, etag: 'x' });
    expect(await pendingChanges()).toBe('');
    await syncFeedList();
    expect(online.writes).toBe(1);
  });

  it('carries over what was changed offline on both sides, and deleted feeds stay deleted', async () => {
    for (const id of ['a', 'b', 'c']) await addLocal(id);
    await turnSyncOn('ana');
    await syncFeedList();

    await removeFeed('a');
    await moveFeedToFolder('c', (await createFolder('Tech')).id);
    expect(await pendingChanges()).not.toBe('');
    elsewhere(without('b'));
    elsewhere((list) => ({ ...list, feeds: [...list.feeds, synced('d')] }));

    const result = await syncFeedList();
    expect(await localIds()).toEqual(['c', 'd']);
    expect(onlineIds()).toEqual(['c', 'd']);
    expect(parseList(online.text!).feeds.find((f) => f.url === url('c'))?.folder).toBe('Tech');
    expect(result!.removed.feeds.map((r) => r.feed.id)).toEqual(['b']);
    await syncFeedList();
    expect(await localIds()).toEqual(['c', 'd']);
  });

  it('puts a removed feed back everywhere with Undo', async () => {
    await addLocal('a');
    await turnSyncOn('ana');
    await syncFeedList();
    elsewhere(without('a'));
    const result = await syncFeedList();
    expect(await localIds()).toEqual([]);
    await restoreFeeds(result!.removed);
    await syncFeedList();
    expect(await localIds()).toEqual(['a']);
    expect(onlineIds()).toEqual(['a']);
  });

  it('keeps a removed feed that has saved articles, on this device only', async () => {
    await addLocal('a');
    await saveArticle('a');
    await turnSyncOn('ana');
    await syncFeedList();
    elsewhere(without('a'));
    const result = await syncFeedList();
    expect(result!.kept.map((f) => f.id)).toEqual(['a']);
    await syncFeedList();
    expect(await localIds()).toEqual(['a']);
    expect(onlineIds()).toEqual([]);

    // Added again on the other device: the same row syncs again.
    elsewhere((list) => ({ ...list, feeds: [synced('a', { favorite: 1 })] }));
    await syncFeedList();
    expect(await db.feeds.toArray()).toMatchObject([{ id: 'a', localOnly: 0, isFavorite: 1 }]);
  });

  it('drops only untouched starter feeds that are not online', async () => {
    await db.delete();
    await addStarterFeedsOnFirstInstall();
    const starters = await db.feeds.toArray();
    const [favorite, saved, common] = [starters[0]!, starters[1]!, starters[2]!];
    await db.feeds.update(favorite.id, { isFavorite: 1 });
    await saveArticle(saved.id);
    await addLocal('own');
    online.text = serializeList({ feeds: [synced('b'), synced('x', { url: common.url })], folders: [] });
    await turnSyncOn('ana');
    const result = await syncFeedList();
    const left = (await db.feeds.toArray()).map((f) => f.url).sort();
    expect(left).toEqual([favorite.url, saved.url, common.url, url('own'), url('b')].sort());
    expect(result!.removed.feeds).toHaveLength(20);
    expect(
      parseList(online.text!)
        .feeds.map((f) => f.url)
        .sort(),
    ).toEqual(left);

    await restoreFeeds(result!.removed);
    expect(await db.feeds.count()).toBe(25);
  });

  it('sends starter feeds added on request to the other device', async () => {
    await addLocal('own');
    await turnSyncOn('ana');
    await syncFeedList();
    await addMissingStarters();
    expect(await pendingChanges()).not.toBe('');
    await syncFeedList();
    expect(parseList(online.text!).feeds).toHaveLength(24);

    // The other device, with the same account.
    await db.delete();
    await db.open();
    await turnSyncOn('ana');
    await syncFeedList();
    expect(await db.feeds.count()).toBe(24);
    expect(await db.feeds.filter((f) => f.starter === 1).count()).toBe(23);
  });

  it('keeps starter feeds added on request when sync is turned on later', async () => {
    online.text = serializeList({ feeds: [synced('b')], folders: [] });
    await addMissingStarters();
    await turnSyncOn('ana');
    const result = await syncFeedList();
    expect(result!.removed.feeds).toHaveLength(0);
    expect(parseList(online.text!).feeds).toHaveLength(24);
  });

  it('uploads the starter feeds of the first device', async () => {
    await db.delete();
    await addStarterFeedsOnFirstInstall();
    await turnSyncOn('ana');
    await syncFeedList();
    expect(parseList(online.text!).feeds).toHaveLength(23);
    expect(await db.feeds.count()).toBe(23);
  });

  it('keeps an edit made while the sync was running', async () => {
    await addLocal('a');
    await turnSyncOn('ana');
    await syncFeedList();
    elsewhere((list) => ({ ...list, feeds: [...list.feeds, synced('b')] }));
    online.meanwhile = async () => {
      await addLocal('c');
      await removeFeed('a');
    };
    await syncFeedList();
    expect(await localIds()).toEqual(['b', 'c']);
    expect(await pendingChanges()).not.toBe('');
    await syncFeedList();
    expect(onlineIds()).toEqual(['b', 'c']);
  });

  it('starts again when another device writes at the same moment', async () => {
    await addLocal('a');
    await turnSyncOn('ana');
    await syncFeedList();
    await addLocal('b');
    online.meanwhile = () => elsewhere((list) => ({ ...list, feeds: [...list.feeds, synced('c')] }));
    await syncFeedList();
    expect(onlineIds()).toEqual(['a', 'b', 'c']);
    expect(await localIds()).toEqual(['a', 'b', 'c']);
  });

  it('gets over a crash between the online and the local write', async () => {
    await addLocal('a');
    await turnSyncOn('ana');
    await syncFeedList();
    const before = await getSetting('feedSync');
    await addLocal('b');
    await syncFeedList();
    await setSetting('feedSync', before);
    await syncFeedList();
    expect(onlineIds()).toEqual(['a', 'b']);
    expect(await localIds()).toEqual(['a', 'b']);
  });

  it('gives the same result when two tabs sync together', async () => {
    await addLocal('a');
    await turnSyncOn('ana');
    await Promise.all([syncFeedList(), syncFeedList()]);
    expect(onlineIds()).toEqual(['a']);
    expect(await localIds()).toEqual(['a']);
  });
});

describe('when something is wrong', () => {
  beforeEach(async () => {
    await addLocal('a');
    await turnSyncOn('ana');
    await syncFeedList();
  });

  it('never fills a deleted online list again, and turns sync off', async () => {
    online.text = null;
    expect(await syncFeedList()).toBeNull();
    expect(online.text).toBeNull();
    expect(await localIds()).toEqual(['a']);
    expect(await getSetting('feedSync')).toMatchObject({ on: false, problem: 'missing' });
    // The user can start again.
    await turnSyncOn('ana');
    await syncFeedList();
    expect(onlineIds()).toEqual(['a']);
  });

  it('changes nothing when the online list is damaged', async () => {
    online.text = '{"feeds":[]}';
    await syncFeedList();
    expect(online.text).toBe('{"feeds":[]}');
    expect(await localIds()).toEqual(['a']);
    expect(await getSetting('feedSync')).toMatchObject({ on: true, problem: 'damaged' });
  });

  it.each([
    [{ code: 'resource-exhausted' }, 'limit'],
    [{ code: 'permission-denied' }, 'refused'],
    [new FeedSyncError('newer'), 'newer'],
    [new FeedSyncError('tooLong'), 'tooLong'],
    [{ code: 'unavailable' }, 'offline'],
  ])('names the problem %o and works again later', async (error, problem) => {
    online.error = error;
    await addLocal('b');
    await syncFeedList();
    expect(await getSetting('feedSync')).toMatchObject({ on: true, problem });
    online.error = null;
    await syncFeedList();
    expect(await getSetting('feedSync')).toMatchObject({ problem: null });
    expect(onlineIds()).toEqual(['a', 'b']);
  });

  it('does nothing for another account', async () => {
    online.uid = 'bob';
    await addLocal('b');
    expect(await syncFeedList()).toBeNull();
    expect(onlineIds()).toEqual(['a']);
  });

  it('remembers what was deleted while signed out', async () => {
    online.uid = null;
    await removeFeed('a');
    await syncFeedList();
    expect(onlineIds()).toEqual(['a']);
    online.uid = 'ana';
    await syncFeedList();
    expect(onlineIds()).toEqual([]);
  });

  it('never empties the online list when all data is deleted during a sync', async () => {
    await addLocal('b');
    online.meanwhile = clearAllData;
    await syncFeedList();
    await syncFeedList();
    expect(onlineIds()).toEqual(['a', 'b']);
    expect(await localIds()).toEqual([]);
  });

  it('never empties the online list when the crash screen deletes the database', async () => {
    await db.delete();
    await db.open();
    await syncFeedList();
    expect(onlineIds()).toEqual(['a']);
  });

  it('stops on this device only, and combines both lists when turned on again', async () => {
    await turnSyncOff();
    await removeFeed('a');
    await addLocal('b');
    await syncFeedList();
    expect(onlineIds()).toEqual(['a']);
    await turnSyncOn('ana');
    await syncFeedList();
    expect(await localIds()).toEqual(['a', 'b']);
  });

  it('forgets the online list and stops, but not when that fails', async () => {
    online.error = new Error('offline');
    await expect(forgetOnlineList('ana')).rejects.toThrow('offline');
    expect(await getSetting('feedSync')).toMatchObject({ on: true });
    online.error = null;
    await forgetOnlineList('ana');
    expect(online.text).toBeNull();
    expect(await getSetting('feedSync')).toBeNull();
    expect(await localIds()).toEqual(['a']);
  });
});
