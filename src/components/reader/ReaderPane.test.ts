import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TIMELINE_LIST_ID } from '@/components/timeline/timelineDom';
import { db } from '@/db/db';
import { useUiStore } from '@/store/uiStore';
import { axeProblems } from '@/test/axe';
import { eventually, setUpReactDom } from '@/test/react';
import { makeArticles, makeFeeds } from '@/test/seed';
import { ReaderPane, type ReaderPaneProps } from './ReaderPane';

const fetchReadable = vi.hoisted(() => vi.fn());
vi.mock('@/features/reader/readability', async (original) => ({ ...(await original<object>()), fetchReadable }));

const feeds = makeFeeds().map((f) => ({ ...f, language: 'ro' }));
const [first, second] = makeArticles(2, feeds).map((a) => ({ ...a, contentRaw: '<p>Body</p>' }));
const INITIAL = useUiStore.getState();

let mobile = false;
let host: HTMLDivElement;
let root: Root;
let row: HTMLButtonElement;

beforeAll(() => setUpReactDom(() => mobile));

beforeEach(async () => {
  mobile = false;
  fetchReadable.mockReset();
  useUiStore.setState(INITIAL, true);
  await db.feeds.bulkPut(feeds);
  await db.articles.bulkPut([first, second]);
  document.body.innerHTML = `<ul id="${TIMELINE_LIST_ID}"><li><button>Row</button></li></ul><div></div>`;
  row = document.querySelector('button')!;
  host = document.querySelector('div')!;
  root = createRoot(host);
});

afterEach(async () => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  await Promise.all([db.feeds.clear(), db.articles.clear()]);
});

const render = (inert?: boolean) => act(() => root.render(createElement<ReaderPaneProps>(ReaderPane, { inert })));
const title = () => host.querySelector('h1');
const select = (id: string, openOnMobile: boolean) =>
  act(() => useUiStore.getState().selectArticle(id, { openOnMobile }));

const shows = (text: string) => eventually(() => expect(title()?.textContent).toBe(text));

describe('a saved page from another device', () => {
  const text = () => host.querySelector('article')?.textContent ?? '';
  const loadButton = () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Load page text');
  const saved = { ...feeds[0]!, id: 'saved', url: 'manual:saved', manual: 1 as const, listKind: 'saved' as const };
  const page = { ...first, id: 'page', feedId: 'saved', guid: 'page', contentRaw: '', summary: '' };

  beforeEach(async () => {
    await db.feeds.put(saved);
    await db.articles.put(page);
  });

  it('offers to load the text, and shows it afterwards with focus on the title', async () => {
    fetchReadable.mockResolvedValue({ contentHtml: '<p>The whole text</p>' });
    render();
    select(page.id, true);
    await eventually(() => expect(loadButton()).toBeDefined());
    expect(text()).toContain('saved on another device');
    // Nothing is fetched before the user asks for it.
    expect(fetchReadable).not.toHaveBeenCalled();
    expect(await axeProblems(host)).toEqual([]);

    loadButton()!.focus();
    act(() => loadButton()!.click());
    await eventually(() => expect(text()).toContain('The whole text'));
    expect(loadButton()).toBeUndefined();
    await eventually(() => expect(document.activeElement).toBe(title()));
  });

  it('keeps the offer when loading fails', async () => {
    fetchReadable.mockRejectedValue(new Error('offline'));
    render();
    select(page.id, true);
    await eventually(() => expect(loadButton()).toBeDefined());
    act(() => loadButton()!.click());
    await eventually(() => expect(fetchReadable).toHaveBeenCalled());
    await eventually(() => expect(loadButton()?.getAttribute('aria-disabled')).toBeNull());
  });

  it('still shows the player of a saved video page', async () => {
    await db.articles.put({ ...page, link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    render();
    select(page.id, true);
    await eventually(() => expect(loadButton()).toBeDefined());
    expect(host.querySelector('.reader-content')).not.toBeNull();
  });

  it('keeps the choice of text for an article that only had a summary', async () => {
    await db.articles.put({ ...first, contentRaw: '', summary: 'Short', fullContent: '<p>Long</p>' });
    render();
    select(first.id, true);
    await eventually(() => expect(text()).toContain('Long'));
    expect(text()).toContain('Original feed text');
  });

  it('is not said of a page that has its text', async () => {
    await db.articles.put({ ...page, contentRaw: '<p>Own text</p>', fullContent: '<p>Own text</p>' });
    render();
    select(page.id, true);
    await eventually(() => expect(text()).toContain('Own text'));
    expect(loadButton()).toBeUndefined();
  });
});

describe('ReaderPane focus', () => {
  it('focuses the title when an article is opened, even from the list', async () => {
    render();
    row.focus();
    select(first.id, true);
    await shows(first.title);
    expect(document.activeElement).toBe(title());
  });

  it('focuses the title again when the same article is reopened', async () => {
    render();
    select(first.id, true);
    await shows(first.title);
    row.focus();
    select(first.id, true);
    expect(document.activeElement).toBe(title());
  });

  it('keeps focus in the list when the selection only moves (J/K)', async () => {
    render();
    row.focus();
    select(first.id, false);
    await shows(first.title);
    expect(document.activeElement).toBe(row);
  });

  it('gives the next article a new, focused title', async () => {
    render();
    select(first.id, true);
    await shows(first.title);
    const before = title();
    select(second.id, false);
    await shows(second.title);
    expect(title()).not.toBe(before);
    expect(document.activeElement).toBe(title());
  });

  it('on mobile, waits for the pane to come on screen', async () => {
    mobile = true;
    render(true);
    select(first.id, false);
    await shows(first.title);
    expect(document.activeElement).toBe(document.body);
    render(undefined);
    expect(document.activeElement).toBe(title());
  });
});

describe('ReaderPane reading order', () => {
  it('starts with the title, in the language of the feed, and has no focusable wrapper', async () => {
    render();
    select(first.id, true);
    await shows(first.title);
    const article = host.querySelector('article')!;
    expect(article.hasAttribute('tabindex')).toBe(false);
    expect(article.querySelector('header')!.firstElementChild).toBe(title());
    await eventually(() => expect(title()!.lang).toBe('ro'));
    expect(host.querySelector<HTMLElement>('.reader-content')!.lang).toBe('ro');
  });
});
