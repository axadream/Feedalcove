import { describe, expect, it } from 'vitest';
import type { FeedList, SyncedFeed } from '@/db/schema';
import { DamagedListError, parseList, sameList, serializeList } from './feedList';
import { mergeLists } from './merge';

const url = (id: string) => `https://example.com/${id}.xml`;
const feed = (id: string, changes: Partial<SyncedFeed> = {}): SyncedFeed => ({
  url: url(id),
  title: id,
  renamed: 0,
  folder: null,
  favorite: 0,
  starter: 0,
  order: 1,
  ...changes,
});
const list = (feeds: SyncedFeed[], folders: string[] = []): FeedList => ({
  feeds,
  folders: folders.map((name, order) => ({ name, order })),
});
const EMPTY = list([]);
const ids = (l: FeedList) => l.feeds.map((f) => f.url.slice(20, -4)).sort();

describe('mergeLists', () => {
  it('combines both lists the first time and removes nothing', () => {
    expect(ids(mergeLists(EMPTY, list([feed('a'), feed('b')]), list([feed('b'), feed('c')])))).toEqual(['a', 'b', 'c']);
  });

  it('keeps a chosen name and a favorite mark the first time', () => {
    const local = list([feed('a', { title: 'Mine', renamed: 1, favorite: 1 })]);
    expect(mergeLists(EMPTY, local, list([feed('a')])).feeds[0]).toMatchObject({ title: 'Mine', renamed: 1, favorite: 1 });
  });

  it('follows deletions from either side', () => {
    const base = list([feed('a'), feed('b'), feed('c')]);
    expect(ids(mergeLists(base, list([feed('b'), feed('c')]), list([feed('a'), feed('b')])))).toEqual(['b']);
  });

  it('lets a deletion win over an edit', () => {
    const base = list([feed('a')]);
    expect(ids(mergeLists(base, list([feed('a', { favorite: 1 })]), EMPTY))).toEqual([]);
    expect(ids(mergeLists(base, EMPTY, list([feed('a', { favorite: 1 })])))).toEqual([]);
  });

  it('keeps changes to different details of the same feed', () => {
    const merged = mergeLists(
      list([feed('a')]),
      list([feed('a', { title: 'Mine', renamed: 1 })]),
      list([feed('a', { favorite: 1, folder: 'News' })], ['News']),
    );
    expect(merged.feeds[0]).toMatchObject({ title: 'Mine', favorite: 1, folder: 'News' });
  });

  it('takes this device for the same detail: it syncs last', () => {
    const named = (title: string) => list([feed('a', { title, renamed: 1 })]);
    expect(mergeLists(named('Old'), named('Here'), named('There')).feeds[0]?.title).toBe('Here');
  });

  it('does not count a title that the feed itself changed', () => {
    const base = list([feed('a')]);
    const refreshed = list([feed('a', { title: 'New title of the feed' })]);
    expect(sameList(base, refreshed)).toBe(true);
    expect(mergeLists(base, refreshed, list([feed('a', { title: 'Mine', renamed: 1 })])).feeds[0]?.title).toBe('Mine');
  });

  it('treats a renamed folder as the new one, with its feeds', () => {
    const base = list([feed('a', { folder: 'News' })], ['News']);
    const renamed = list([feed('a', { folder: 'World' })], ['World']);
    expect(sameList(mergeLists(base, base, renamed), renamed)).toBe(true);
  });

  it('matches folders without upper and lower case', () => {
    const merged = mergeLists(EMPTY, list([feed('a', { folder: 'news' })], ['news']), list([], ['News']));
    expect(merged.folders.map((f) => f.name)).toEqual(['News']);
    expect(merged.feeds[0]?.folder).toBe('News');
  });

  it('brings a deleted folder back when a new feed needs it', () => {
    const base = list([], ['News']);
    const merged = mergeLists(base, EMPTY, list([feed('a', { folder: 'News' })], ['News']));
    expect(merged.folders.map((f) => f.name)).toEqual(['News']);
  });
});

describe('several devices going on and offline', () => {
  /** Small repeatable random numbers. */
  function random(seed: number): (max: number) => number {
    let state = seed;
    return (max) => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
      return (state >> 8) % max;
    };
  }

  interface Device {
    base: FeedList;
    local: FeedList;
  }

  it.each([1, 2, 3, 4])('always end up with the same list (run %i)', (run) => {
    for (let seed = run * 1000; seed < run * 1000 + 500; seed++) {
      const rnd = random(seed);
      const folders = ['News', 'news', 'Tech', 'AI'];
      let online = list([feed('0'), feed('1', { folder: 'News' })], ['News']);
      const devices: Device[] = [0, 1, 2].map(() => ({ base: online, local: online }));
      const sync = (d: Device) => {
        online = parseList(serializeList(mergeLists(d.base, d.local, online)));
        d.base = online;
        d.local = online;
      };
      let nextId = 2;
      const deleted = new Set<string>();

      for (let step = 0; step < 40; step++) {
        const d = devices[rnd(3)]!;
        const target = d.local.feeds[rnd(Math.max(1, d.local.feeds.length))];
        const change = (changes: Partial<SyncedFeed>) => {
          d.local = { ...d.local, feeds: d.local.feeds.map((f) => (f === target ? { ...f, ...changes } : f)) };
        };
        switch (rnd(7)) {
          case 0:
            d.local = { ...d.local, feeds: [...d.local.feeds, feed(String(nextId++), { order: rnd(100) })] };
            break;
          case 1:
            if (target) {
              deleted.add(target.url);
              d.local = { ...d.local, feeds: d.local.feeds.filter((f) => f !== target) };
            }
            break;
          case 2:
            change({ title: `t${step}`, renamed: 1 });
            break;
          case 3: {
            const name = folders[rnd(folders.length)]!;
            if (!d.local.folders.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
              d.local = { ...d.local, folders: [...d.local.folders, { name, order: rnd(100) }] };
            }
            change({ folder: d.local.folders.find((f) => f.name.toLowerCase() === name.toLowerCase())!.name, order: step });
            break;
          }
          case 4: {
            const gone = d.local.folders[0];
            if (!gone) break;
            d.local = {
              folders: d.local.folders.slice(1),
              feeds: d.local.feeds.map((f) => (f.folder === gone.name ? { ...f, folder: null } : f)),
            };
            break;
          }
          default:
            sync(d);
        }
      }

      for (const d of [...devices, ...devices]) sync(d);
      for (const d of devices) expect(sameList(d.local, online), `seed ${seed}`).toBe(true);
      // Every id is used once, so a deleted feed must never be seen again.
      expect(online.feeds.filter((f) => deleted.has(f.url)), `seed ${seed}`).toEqual([]);
      const known = new Set(online.folders.map((f) => f.name));
      expect(online.feeds.every((f) => f.folder === null || known.has(f.folder)), `seed ${seed}`).toBe(true);
    }
  });
});

describe('the online text', () => {
  it('comes back as it was', () => {
    const full = list([feed('a', { title: 'Mine', renamed: 1, folder: 'News', favorite: 1, starter: 1, order: 5 }), feed('b')], ['News']);
    expect(parseList(serializeList(full))).toEqual(full);
  });

  it.each([
    ['no JSON', '{'],
    ['no lists', '{}'],
    ['a feed without address', '{"folders":[],"feeds":[{"title":"a","order":1}]}'],
    ['a script address', '{"folders":[],"feeds":[{"url":"javascript:alert(1)","title":"a","order":1}]}'],
    ['a local-list address', '{"folders":[],"feeds":[{"url":"manual:1","title":"a","order":1}]}'],
    ['a title that is not text', '{"folders":[],"feeds":[{"url":"https://a.example/","title":{},"order":1}]}'],
    ['an empty folder name', '{"folders":[{"name":" ","order":1}],"feeds":[]}'],
  ])('refuses %s', (_what, text) => {
    expect(() => parseList(text)).toThrow(DamagedListError);
  });
});
