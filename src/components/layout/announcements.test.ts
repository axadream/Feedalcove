import { act, createElement, Fragment, type FunctionComponent } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityBar } from '@/components/layout/ActivityBar';
import { TimelinePane } from '@/components/timeline/TimelinePane';
import { Announcer } from '@/components/ui/LiveStatus';
import { ToastRegion } from '@/components/ui/Toast';
import { db } from '@/db/db';
import { refreshAll } from '@/features/sync/refreshAll';
import { runSyncFromPage } from '@/features/sync/scheduler';
import { syncAll, type SyncAllOptions, type SyncAllResult } from '@/features/sync/syncAll';
import { announce } from '@/lib/announce';
import { toast } from '@/lib/toast';
import { useUiStore } from '@/store/uiStore';
import { eventually, setUpReactDom } from '@/test/react';
import { makeArticles, makeFeeds } from '@/test/seed';

vi.mock('@/features/sync/syncAll', () => ({ syncAll: vi.fn() }));

const feeds = makeFeeds();
const articles = makeArticles(2, feeds);
const INITIAL = useUiStore.getState();
let host: HTMLElement;
let root: Root;

/** What the live regions hold, without the parts hidden from screen readers. */
const said = () =>
  [...host.querySelectorAll('[role="status"]')]
    .map((region) => {
      const copy = region.cloneNode(true) as Element;
      copy.querySelectorAll('[aria-hidden]').forEach((el) => el.remove());
      return copy.textContent;
    })
    .join('');

const syncFinds = (count: number, firstImport = false) =>
  vi.mocked(syncAll).mockImplementation(async (opts?: SyncAllOptions) => {
    opts?.onProgress?.(1, 2, '');
    const result: SyncAllResult = {
      startedAt: 1,
      finishedAt: 2,
      results: [{ feedId: feeds[0].id, status: 'ok', newArticles: [], insertedCount: count }],
      newArticles: firstImport ? [] : articles.slice(0, count),
      errorCount: 0,
      skipped: 0,
      offline: false,
    };
    return result;
  });

beforeAll(() => setUpReactDom());

beforeEach(async () => {
  useUiStore.setState(INITIAL, true);
  announce('');
  await db.feeds.bulkPut(feeds);
  await db.articles.bulkPut(articles);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const parts = [TimelinePane, ActivityBar, ToastRegion, Announcer];
  act(() => root.render(createElement(Fragment, null, ...parts.map((part) => createElement(part as FunctionComponent)))));
  await eventually(() => expect(host.querySelectorAll('[data-row-main]')).toHaveLength(2));
});

afterEach(async () => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.useRealTimers();
  await Promise.all([db.feeds.clear(), db.articles.clear()]);
});

describe('announcements', () => {
  it('says how a refresh ended when the user started it', async () => {
    syncFinds(2);
    await act(() => refreshAll());
    expect(said()).toBe('Refresh finished: 2 new articles');
  });

  it('counts the articles of a feed that is loaded for the first time', async () => {
    syncFinds(2, true);
    await act(() => refreshAll());
    expect(said()).toBe('Refresh finished: 2 new articles');
    act(() => announce(''));
    await act(() => runSyncFromPage({ manual: true }));
    expect(said()).toContain('Refresh finished: 2 new articles');
    expect(said()).not.toContain('No new articles');
  });

  it('says nothing about a sync in the background, but still shows it', async () => {
    syncFinds(2);
    await act(() => runSyncFromPage());
    expect(host.querySelector('[role="progressbar"]')).not.toBeNull();
    expect(host.querySelectorAll('[role="status"]')).not.toHaveLength(0);
    expect(said()).not.toMatch(/Sync|new article/);
  });

  it('says that a list is empty', async () => {
    act(() => useUiStore.getState().setView({ type: 'favorites' }));
    await act(() => db.articles.clear());
    await eventually(() => expect(said()).toBe('No favorites yet'));
  });

  it('keeps an undo message for 20 seconds', () => {
    vi.useFakeTimers();
    let id = '';
    act(() => void (id = toast.undo('Deleted', { onUndo() {} })));
    act(() => void vi.advanceTimersByTime(19_000));
    expect(toast.isShowing(id)).toBe(true);
    act(() => void vi.advanceTimersByTime(1_500));
    expect(toast.isShowing(id)).toBe(false);
  });
});
