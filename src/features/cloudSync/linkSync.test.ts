import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllData, db } from '@/db/db';
import type { Article, LinkList } from '@/db/schema';
import { deleteArticle, setFavorite } from '@/features/articles/articleActions';
import { feedRow } from '@/features/feeds/addFeed';
import { removeFeed } from '@/features/feeds/removeFeed';
import { buildListArticle, buildVideoArticle, createWatchList, ensureList } from '@/features/lists/lists';
import { getSetting, setSetting } from '@/features/settings/settings';
import { restoreLinks } from './applyLinks';
import { forgetOnlineList, forgetProblemOfOthers, syncFeedList, turnSyncOn } from './cloudSync';
import { FeedSyncError } from './feedList';
import { linkFingerprint, localLinkFingerprint, parseLinks, readLocalLinks, serializeLinks } from './linkList';
import { pendingLinks, syncLinks, turnLinksOff, turnLinksOn } from './linkSync';

const online = vi.hoisted(() => ({
  text: { feeds: null, links: null } as Record<string, string | null>,
  writes: 0,
  error: null as unknown,
  /** Runs once between reading and writing, like another device or the user. */
  meanwhile: null as (() => Promise<unknown>) | null,
}));

vi.mock('@/features/account/firebaseAuth', () => ({ currentUid: async () => 'ana' }));
vi.mock('./cloudList', () => ({
  /** Like Firestore: starts again when the list changed in between. */
  changeOnlineList: async (_uid: string, change: (text: string | null) => Promise<string | null>, name: string) => {
    for (;;) {
      if (online.error) throw online.error;
      const seen = online.text[name]!;
      const next = await change(seen);
      const meanwhile = online.meanwhile;
      online.meanwhile = null;
      await meanwhile?.();
      if (online.text[name] !== seen) continue;
      if (next !== null) {
        online.text[name] = next;
        online.writes += 1;
      }
      return;
    }
  },
  deleteOnlineList: async () => {
    online.text = { feeds: null, links: null };
  },
}));

const video = (n: number) => `video-${String(n).padStart(5, '0')}`;
const page = (id: string) => `https://example.com/${id}`;
const addVideo = async (listId: string, n: number) => {
  const article = buildVideoArticle(listId, video(n), `Video ${n}`, n);
  await db.articles.add({ ...article, author: 'Secret author' });
  return article.id;
};
const savePage = async (id: string) => {
  const list = await ensureList('saved');
  const article = buildListArticle(list.id, page(id), page(id), `Page ${id}`, 1);
  await db.articles.add({ ...article, contentRaw: 'Secret text', fullContent: 'Secret text', summary: 'Secret text' });
  return article.id;
};
const listNamed = async (title: string) => (await db.feeds.filter((f) => f.title === title).first())!;

/** What the user sees: lists with their videos, and the pages. */
async function content(): Promise<string[]> {
  const feeds = new Map((await db.feeds.toArray()).map((f) => [f.id, f.listKind === 'saved' ? 'saved' : f.title]));
  const rows = (await db.articles.toArray()).map((a) => `${feeds.get(a.feedId)}: ${a.title}`);
  const lists = [...feeds.values()].filter((name) => name !== 'saved').map((name) => `[${name}]`);
  return [...lists, ...rows].sort();
}
const onlineLinks = (): LinkList => parseLinks(online.text.links!);

/** Two devices take turns with the one test database. */
const TABLES = ['feeds', 'folders', 'articles', 'settings', 'deletedArticles'] as const;
let stored: Record<string, Record<string, unknown[]>> = {};
let device = 'laptop';
async function on(name: 'laptop' | 'phone'): Promise<void> {
  if (name === device) return;
  stored[device] = {};
  for (const table of TABLES) {
    stored[device]![table] = await db.table(table).toArray();
    await db.table(table).clear();
    await db.table(table).bulkAdd(stored[name]?.[table] ?? []);
  }
  device = name;
}
/** Both devices sync until each has seen the other's changes. */
async function syncBoth(): Promise<{ laptop: string[]; phone: string[] }> {
  await on('laptop');
  await syncLinks();
  await on('phone');
  await syncLinks();
  const phone = await content();
  await on('laptop');
  await syncLinks();
  return { laptop: await content(), phone };
}
/** Both devices with one watch list of two videos and two pages, in sync. */
async function twoDevices(): Promise<void> {
  const list = await createWatchList('Music');
  await addVideo(list.id, 1);
  await addVideo(list.id, 2);
  await savePage('a');
  await savePage('b');
  await turnLinksOn('ana');
  await on('phone');
  await turnLinksOn('ana');
  await syncBoth();
}

beforeEach(async () => {
  Object.assign(online, { text: { feeds: null, links: null }, writes: 0, error: null, meanwhile: null });
  stored = {};
  device = 'laptop';
  await db.delete();
  await db.open();
});

describe('consent and contents', () => {
  it('uploads no links for somebody who only agreed to sync feeds', async () => {
    await savePage('a');
    await turnSyncOn('ana');
    await syncFeedList();
    expect(await syncLinks()).toBeNull();
    expect(await pendingLinks()).toBe('');
    expect(online.text.links).toBeNull();
    expect(online.text.feeds).not.toContain('example.com');
  });

  it('uploads names, titles, links and dates, and nothing else', async () => {
    const list = await createWatchList('Music');
    const id = await addVideo(list.id, 1);
    await setFavorite(id, true);
    await savePage('a');
    await db.feeds.add({ ...feedRow('manual:1', 'Pasted feed', null, 1, 1), manual: 1 });
    await turnLinksOn('ana');
    await syncLinks();
    expect(JSON.parse(online.text.links!)).toEqual({
      lists: [{ id: list.url.slice(7), name: 'Music', created: list.createdAt, videos: [{ id: video(1), title: 'Video 1', added: 1 }] }],
      pages: [{ url: page('a'), title: 'Page a', added: 1 }],
    });
    expect(online.text.feeds).toBeNull();
  });
});

describe('two devices', () => {
  it('match, and the second one gets links without text', async () => {
    await twoDevices();
    const both = await syncBoth();
    expect(both.laptop).toEqual(['Music: Video 1', 'Music: Video 2', '[Music]', 'saved: Page a', 'saved: Page b'].sort());
    expect(both.phone).toEqual(both.laptop);
    await on('phone');
    const row = (await db.articles.filter((a) => a.link === page('a')).first()) as Article;
    expect(row).toMatchObject({ guid: page('a'), contentRaw: '', summary: '', publishedAt: 1 });
    expect(JSON.stringify(await db.articles.toArray())).not.toContain('Secret');
    const clip = await db.articles.filter((a) => a.title === 'Video 1').first();
    expect(clip).toMatchObject({ link: `https://www.youtube.com/watch?v=${video(1)}` });
    expect(clip?.thumbnailUrl).toContain(video(1));
  });

  it('removes nothing at the first sync, and joins lists with the same name', async () => {
    const mine = await createWatchList('watch later ');
    const favorite = await addVideo(mine.id, 1);
    await setFavorite(favorite, true);
    await savePage('a');
    await turnLinksOn('ana');
    await on('phone');
    await addVideo((await createWatchList('Watch later')).id, 2);
    await addVideo((await createWatchList('News')).id, 1);
    await savePage('a');
    await savePage('b');
    await turnLinksOn('ana');
    await syncLinks();
    const both = await syncBoth();
    expect(both.laptop).toEqual(both.phone);
    expect(both.laptop.filter((row) => row.startsWith('['))).toHaveLength(2);
    expect(await db.articles.count()).toBe(5);
    // The row of this device is still the same one.
    expect(await db.articles.get(favorite)).toMatchObject({ isFavorite: 1, feedId: mine.id });
    expect((await db.articles.filter((a) => a.link === page('a')).first())?.contentRaw).toBe('Secret text');
    expect(await pendingLinks()).toBe('');
  });

  it('keep deletions and offline edits of both sides', async () => {
    await twoDevices();
    await deleteArticle((await db.articles.filter((a) => a.title === 'Video 1').first())!.id);
    await savePage('c');
    expect(await pendingLinks()).not.toBe('');
    await on('phone');
    await deleteArticle((await db.articles.filter((a) => a.title === 'Page a').first())!.id);
    await addVideo((await listNamed('Music')).id, 3);
    await db.feeds.update((await listNamed('Music')).id, { title: 'Songs' });

    const expected = ['Songs: Video 2', 'Songs: Video 3', '[Songs]', 'saved: Page b', 'saved: Page c'].sort();
    expect(await syncBoth()).toEqual({ laptop: expected, phone: expected });
    const writes = online.writes;
    expect(await syncBoth()).toEqual({ laptop: expected, phone: expected });
    expect(online.writes).toBe(writes);
  });

  it('report what was deleted, and Undo puts it back on both', async () => {
    await twoDevices();
    const before = await content();
    await removeFeed((await listNamed('Music')).id);
    await deleteArticle((await db.articles.filter((a) => a.title === 'Page a').first())!.id);
    await syncLinks();
    await on('phone');
    const removed = (await syncLinks())!;
    expect(await content()).toEqual(['saved: Page b']);
    expect(removed.lists.map((l) => l.feed.title)).toEqual(['Music']);
    expect(removed.articles.map((a) => a.title)).toEqual(['Page a']);

    await restoreLinks(removed);
    await syncLinks();
    expect(await syncBoth()).toEqual({ laptop: before, phone: before });
  });

  it('keep a deleted list for a video that was added on the other device', async () => {
    await twoDevices();
    await removeFeed((await listNamed('Music')).id);
    await on('phone');
    await addVideo((await listNamed('Music')).id, 3);
    const both = await syncBoth();
    expect(both.laptop).toEqual(['Music: Video 3', '[Music]', 'saved: Page a', 'saved: Page b'].sort());
    expect(both.phone).toEqual(both.laptop);
  });

  it('keep a deletion made while the sync was running', async () => {
    await twoDevices();
    await on('phone');
    await savePage('c');
    await syncLinks();
    await on('laptop');
    online.meanwhile = async () => {
      await deleteArticle((await db.articles.filter((a) => a.title === 'Page a').first())!.id);
      await addVideo((await createWatchList('New')).id, 9);
    };
    await syncLinks();
    const expected = ['Music: Video 1', 'Music: Video 2', 'New: Video 9', '[Music]', '[New]', 'saved: Page b', 'saved: Page c'];
    expect(await content()).toEqual(expected.sort());
    expect(await syncBoth()).toEqual({ laptop: expected, phone: expected });
  });

  it('combine again after sync was off on one of them', async () => {
    await twoDevices();
    await turnLinksOff();
    await savePage('c');
    expect(await syncLinks()).toBeNull();
    await turnLinksOn('ana');
    const both = await syncBoth();
    expect(both.laptop).toEqual(both.phone);
    expect(both.laptop).toHaveLength(6);
  });
});

describe('the online record', () => {
  it('is never emptied by "Delete all data"', async () => {
    await twoDevices();
    const before = linkFingerprint(onlineLinks());
    await savePage('c');
    online.meanwhile = clearAllData;
    await syncLinks();
    await syncLinks();
    expect(await db.articles.count()).toBe(0);
    expect(onlineLinks().pages.length).toBeGreaterThanOrEqual(2);
    expect(linkFingerprint({ ...onlineLinks(), pages: onlineLinks().pages.filter((p) => p.url !== page('c')) })).toBe(before);
  });

  it('is not filled again after it was deleted, and sync turns itself off', async () => {
    await twoDevices();
    const before = await content();
    online.text.links = null;
    await syncLinks();
    expect(online.text.links).toBeNull();
    expect(await getSetting('linkSync')).toMatchObject({ on: false, problem: 'missing' });
    expect(await content()).toEqual(before);
  });

  it.each([
    [new FeedSyncError('newer'), 'newer'],
    [new FeedSyncError('tooLong'), 'tooLong'],
    [{ code: 'permission-denied' }, 'refused'],
  ])('leaves this device alone when there is a problem: %o', async (error, problem) => {
    await savePage('a');
    await turnLinksOn('ana');
    await turnSyncOn('ana');
    online.error = error;
    await syncLinks();
    expect(await getSetting('linkSync')).toMatchObject({ on: true, problem });
    expect(await getSetting('feedSync')).toMatchObject({ problem: null });
    expect(await db.articles.count()).toBe(1);
    await forgetProblemOfOthers('dan');
    expect(await getSetting('linkSync')).toMatchObject({ problem: null });
  });

  it('goes away with the account, together with the feed list', async () => {
    await twoDevices();
    await setSetting('feedSync', { uid: 'ana', on: true, consentAt: 1, base: null, lastSyncAt: 1, problem: null });
    await forgetOnlineList('ana');
    expect(online.text).toEqual({ feeds: null, links: null });
    expect(await getSetting('linkSync')).toBeNull();
    expect(await getSetting('feedSync')).toBeNull();
    expect(await db.articles.count()).toBe(4);
  });
});

describe('the text of the list', () => {
  const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
  const list = (changes: object) => JSON.stringify({ lists: [{ id: ID, name: 'a', created: 1, videos: [], ...changes }], pages: [] });
  const pages = (changes: object) => JSON.stringify({ lists: [], pages: [{ url: page('a'), title: 'a', added: 1, ...changes }] });

  it('is the same after reading and writing it', async () => {
    await twoDevices();
    const local = await readLocalLinks();
    expect(parseLinks(serializeLinks(local))).toEqual(local);
    expect(await localLinkFingerprint()).toBe(linkFingerprint(local));
  });

  it.each([
    ['not JSON', '{'],
    ['no pages', '{"lists":[]}'],
    ['a script address', pages({ url: 'javascript:alert(1)' })],
    ['a local address', pages({ url: 'manual:1' })],
    ['a time no date can hold', pages({ added: 1e300 })],
    ['a long title', pages({ title: 'x'.repeat(301) })],
    ['a made-up list id', list({ id: 'x' })],
    ['a list without videos', list({ videos: undefined })],
    ['a video id with markup', list({ videos: [{ id: '"><script>x', title: 'a', added: 1 }] })],
  ])('is refused with %s', (_what, text) => {
    expect(() => parseLinks(text)).toThrow(FeedSyncError);
  });

  it('accepts more than a thousand pages in the space there is', () => {
    const many = Array.from({ length: 1200 }, (_, i) => ({
      url: `https://www.example.com/2026/12/24/technology/a-long-article-address-${i}.html`,
      title: `A title of a usual length for a news article, number ${i}`,
      added: 1798181509327,
    }));
    expect(serializeLinks({ lists: [], videos: [], pages: many }).length).toBeLessThan(250_000);
  });
});
