import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { createFolder, moveFeedToFolder } from '@/features/feeds/folders';
import { useUiStore } from '@/store/uiStore';
import { axeProblems } from '@/test/axe';
import { eventually, setUpReactDom } from '@/test/react';
import { makeFeeds } from '@/test/seed';
import { NavPane } from './NavPane';

const feeds = makeFeeds();
const INITIAL = useUiStore.getState();
let host: HTMLElement;
let root: Root;
let folderId: string;

beforeAll(() => setUpReactDom());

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
const key = (name: string) =>
  act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
const openMenu = (row: HTMLElement) => {
  act(() => row.focus());
  key('ContextMenu');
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
    key('Escape');
    await eventually(() => expect(document.activeElement).toBe(feedRow(0)));
  });

  it('returns focus to the search button when the search closes', async () => {
    const button = host.querySelector<HTMLElement>('[data-search-toggle]')!;
    act(() => button.click());
    await eventually(() => expect(document.activeElement?.id).toBe('nav-search'));
    key('Escape');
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

  it('has no problem that axe can find', async () => {
    expect(await axeProblems(host)).toEqual([]);
  });
});
