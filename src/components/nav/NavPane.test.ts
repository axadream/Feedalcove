import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import { createFolder, moveFeedToFolder } from '@/features/feeds/folders';
import { useUiStore } from '@/store/uiStore';
import { axeProblems } from '@/test/axe';
import { eventually, press, setUpReactDom } from '@/test/react';
import { makeFeeds } from '@/test/seed';
import { NavPane } from './NavPane';

vi.mock('@/features/sync/scheduler', () => ({ runSyncFromPage: vi.fn(async () => null) }));

const feeds = makeFeeds();
const INITIAL = useUiStore.getState();
let host: HTMLElement;
let root: Root;
let folderId: string;

let mobile = false;
beforeAll(() => setUpReactDom(() => mobile));

beforeEach(async () => {
  useUiStore.setState(INITIAL, true);
  await db.feeds.bulkPut(feeds);
  folderId = (await createFolder('Tech')).id;
  await moveFeedToFolder(feeds[0].id, folderId);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(createElement(NavPane)));
  await eventually(() => expect(feedRow(0)).not.toBeNull());
});

afterEach(async () => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  await Promise.all([db.feeds.clear(), db.folders.clear()]);
});

const feedRow = (i: number) => host.querySelector<HTMLElement>(`[data-feed-id="${feeds[i].id}"]`);
const folderRow = () => host.querySelector<HTMLElement>(`[data-folder-row="${folderId}"]`)!;
const openMenu = (row: HTMLElement) => {
  act(() => row.focus());
  press('ContextMenu');
};
const choose = (text: string) =>
  act(() => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) => el.textContent === text)!.click());

describe('NavPane accessibility', () => {
  it('says expanded on the arrow button only, and points to the list only while it exists', async () => {
    const toggle = () => host.querySelector(`[data-folder-toggle="${folderId}"]`)!;
    expect(folderRow().hasAttribute('aria-expanded')).toBe(false);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(toggle().getAttribute('aria-controls')!)).not.toBeNull();
    act(() => (toggle() as HTMLElement).click());
    await eventually(() => expect(toggle().getAttribute('aria-expanded')).toBe('false'));
    expect(toggle().hasAttribute('aria-controls')).toBe(false);
  });

  it('returns focus to the feed when a rename is cancelled', async () => {
    openMenu(feedRow(0)!);
    choose('Rename');
    await eventually(() => expect(document.activeElement?.tagName).toBe('INPUT'));
    press('Escape');
    await eventually(() => expect(document.activeElement).toBe(feedRow(0)));
  });

  it('returns focus to the search button when the search closes', async () => {
    const button = host.querySelector<HTMLElement>('[data-search-toggle]')!;
    act(() => button.click());
    await eventually(() => expect(document.activeElement?.id).toBe('nav-search'));
    press('Escape');
    await eventually(() => expect(document.activeElement).toBe(button));
  });

  it('focuses the row that takes the place of a removed feed', async () => {
    act(() => feedRow(0)!.focus());
    const items = [...host.querySelectorAll('[data-nav-item]')];
    const next = items[items.indexOf(feedRow(0)!) + 1];
    await act(() => db.feeds.delete(feeds[0].id));
    await eventually(() => expect(feedRow(0)).toBeNull());
    await eventually(() => expect(document.activeElement).toBe(next));
  });

  it('expands and collapses a folder from its menu', async () => {
    openMenu(folderRow());
    choose('Collapse');
    await eventually(() => expect(feedRow(0)).toBeNull());
    openMenu(folderRow());
    choose('Expand');
    await eventually(() => expect(feedRow(0)).not.toBeNull());
  });

  it('offers the starter feeds only when there is no feed, and keeps focus in the pane', async () => {
    const add = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Add starter feeds');
    expect(add()).toBeUndefined();
    await act(() => db.feeds.clear());
    await eventually(() => expect(add()).toBeDefined());
    expect(await axeProblems(host)).toEqual([]);
    act(() => {
      add()!.focus();
      add()!.click();
    });
    await eventually(() => expect(add()).toBeUndefined());
    expect(await db.feeds.count()).toBe(23);
    expect(document.activeElement?.hasAttribute('data-nav-item')).toBe(true);
  });

  it('has the login icon in its header, also when collapsed, but not on phones', async () => {
    const icon = () => host.querySelector('header [data-account-button]');
    expect(icon()).not.toBeNull();
    act(() => useUiStore.getState().toggleNavCollapsed());
    expect(host.querySelector('[data-search-toggle]')).toBeNull();
    expect(icon()).not.toBeNull();
    expect(await axeProblems(host)).toEqual([]);

    act(() => root.unmount());
    root = createRoot(host);
    mobile = true;
    try {
      act(() => root.render(createElement(NavPane)));
      expect(host.querySelector('[data-search-toggle]')).not.toBeNull();
      expect(icon()).toBeNull();
    } finally {
      mobile = false;
    }
  });

  it('has no problem that axe can find', async () => {
    expect(await axeProblems(host)).toEqual([]);
  });
});
