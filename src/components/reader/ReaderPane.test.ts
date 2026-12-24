import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TIMELINE_LIST_ID } from '@/components/timeline/timelineDom';
import { db } from '@/db/db';
import { useUiStore } from '@/store/uiStore';
import { makeArticles, makeFeeds } from '@/test/seed';
import { ReaderPane, type ReaderPaneProps } from './ReaderPane';

const feeds = makeFeeds().map((f) => ({ ...f, language: 'ro' }));
const [first, second] = makeArticles(2, feeds).map((a) => ({ ...a, contentRaw: '<p>Body</p>' }));
const INITIAL = useUiStore.getState();

let mobile = false;
let host: HTMLDivElement;
let root: Root;
let row: HTMLButtonElement;

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.matchMedia = (query: string) =>
    ({
      matches: mobile && query.includes('max-width'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as MediaQueryList;
});

beforeEach(async () => {
  mobile = false;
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

/** Lets database reads and the renders they cause happen until the check passes. */
const eventually = (check: () => void) =>
  vi.waitFor(async () => {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    check();
  });

const shows = (text: string) => eventually(() => expect(title()?.textContent).toBe(text));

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
