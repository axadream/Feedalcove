import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import { buildListFeed, buildVideoArticle } from '@/features/lists/lists';
import { setSetting } from '@/features/settings/settings';
import { toast } from '@/lib/toast';
import { useUiStore } from '@/store/uiStore';
import { eventually, setUpReactDom } from '@/test/react';
import type { RemovedLinks } from './applyLinks';
import { useCloudSync } from './useCloudSync';

const sync = vi.hoisted(() => ({ ends: [] as (() => void)[] }));
vi.mock('./cloudSync', () => ({
  pendingChanges: async () => '',
  syncFeedList: () => new Promise<null>((resolve) => sync.ends.push(() => resolve(null))),
}));

const links = vi.hoisted(() => ({ result: null as RemovedLinks | null, runs: 0 }));
vi.mock('./linkSync', () => ({
  pendingLinks: async () => '',
  syncLinks: async () => {
    links.runs += 1;
    const { result } = links;
    links.result = null;
    return result;
  },
}));

const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const syncing = () => useUiStore.getState().cloudSyncing;
/** The connection is back: a sync starts at once. */
const start = async () => {
  const before = sync.ends.length;
  await eventually(() => {
    if (sync.ends.length === before) window.dispatchEvent(new Event('online'));
    expect(sync.ends).toHaveLength(before + 1);
  });
};
const end = (i: number) => act(async () => sync.ends[i]!());

let root: Root;

beforeAll(() => setUpReactDom());

beforeEach(async () => {
  sync.ends = [];
  links.runs = 0;
  await setSetting('accountProvider', 'google.com');
  await setSetting('feedSync', { uid: 'u1', on: true, consentAt: 1, base: null, lastSyncAt: 1, problem: null });
  root = createRoot(document.createElement('div'));
  act(() =>
    root.render(
      createElement(() => {
        useCloudSync();
        return null;
      }),
    ),
  );
});

afterEach(async () => {
  act(() => root.unmount());
  for (const done of sync.ends) await act(async () => done());
  await db.settings.clear();
});

it('says what a sync of links deleted, leaves it, and puts it back with Undo', async () => {
  const list = buildListFeed('watch', 'Music', 1);
  const [inList, page] = [buildVideoArticle(list.id, 'dQw4w9WgXcQ', 'A', 1), buildVideoArticle('saved', 'dQw4w9WgXcQ', 'B', 1)];
  await db.feeds.add({ ...buildListFeed('saved', 'Saved pages', 1), id: 'saved' });
  act(() => {
    useUiStore.getState().setView({ type: 'feed', feedId: list.id });
    useUiStore.getState().selectArticle(page.id);
  });
  const undo = vi.spyOn(toast, 'undo');
  links.result = { lists: [{ feed: list, articles: [inList], tombstones: [] }], articles: [page] };
  await start();
  await vi.waitFor(() => expect(undo).toHaveBeenCalledWith('3 saved items removed by sync', expect.anything()));
  expect(useUiStore.getState()).toMatchObject({ view: { type: 'all' }, selectedArticleId: null });
  undo.mock.calls[0]![1].onUndo();
  await vi.waitFor(async () => expect(await db.articles.count()).toBe(2));
  expect(await db.feeds.count()).toBe(2);
  await Promise.all([db.feeds.clear(), db.articles.clear()]);
});

it('starts at once when the second list is turned on', async () => {
  await vi.waitFor(() => expect(links.runs).toBe(1), 3000);
  await act(() => setSetting('linkSync', { uid: 'u1', on: true, consentAt: 1, base: null, lastSyncAt: null, problem: null }));
  await vi.waitFor(() => expect(links.runs).toBe(2), 3000);
});

it('does not show a short sync', async () => {
  await start();
  await end(0);
  await wait(450);
  expect(syncing()).toBe(false);
});

it('shows a longer sync until the last one has ended', async () => {
  await start();
  await start();
  await wait(450);
  expect(syncing()).toBe(true);
  await end(0);
  expect(syncing()).toBe(true);
  await end(1);
  expect(syncing()).toBe(false);
});
