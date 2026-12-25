import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import type { Article } from '@/db/schema';
import { useUiStore } from '@/store/uiStore';
import { axeProblems } from '@/test/axe';
import { makeArticles, makeFeeds } from '@/test/seed';
import { ReaderPane } from './ReaderPane';

const BODY =
  '<h2>Part</h2><p>Text with <a href="https://example.com/a">a link</a>.</p>' +
  '<a href="https://example.com/b"><img src="https://example.com/b.png"></a><img src="https://example.com/c.png">' +
  '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>';

const feeds = makeFeeds();
const base: Article = { ...makeArticles(1, feeds)[0], contentRaw: BODY };
const INITIAL = useUiStore.getState();

let mobile = false;
let host: HTMLElement;
let root: Root;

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
  host = document.body.appendChild(document.createElement('main'));
  root = createRoot(host);
});

afterEach(async () => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  await Promise.all([db.feeds.clear(), db.articles.clear()]);
});

/** Lets database reads and the renders they cause happen until the check passes. */
const eventually = (check: () => void) =>
  vi.waitFor(async () => {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    check();
  });

async function open(article: Article): Promise<void> {
  await db.articles.put(article);
  act(() => root.render(createElement(ReaderPane)));
  act(() => useUiStore.getState().selectArticle(article.id, { openOnMobile: true }));
  await eventually(() => expect(host.querySelector('h1')?.textContent).toBe(article.title));
}

describe('axe on the article reader', () => {
  it('finds no problem when no article is selected', async () => {
    act(() => root.render(createElement(ReaderPane)));
    expect(await axeProblems(host)).toEqual([]);
  });

  it('finds no problem in an article, on desktop and on mobile', async () => {
    await open(base);
    expect(await axeProblems(host)).toEqual([]);
    act(() => root.unmount());
    mobile = true;
    root = createRoot(host);
    await open(base);
    expect(host.querySelector('[role="toolbar"] button')).not.toBeNull();
    expect(await axeProblems(host)).toEqual([]);
  });

  it('finds no problem with a loaded full article', async () => {
    await open({ ...base, fullContent: BODY });
    expect(host.querySelector('[role="radiogroup"]')).not.toBeNull();
    expect(await axeProblems(host)).toEqual([]);
  });

  it('finds no problem in a video article', async () => {
    await open({ ...base, link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    expect(await axeProblems(host)).toEqual([]);
  });

  it('finds no problem with the reading preferences open', async () => {
    await open(base);
    const button = host.querySelector<HTMLButtonElement>('[role="toolbar"] button[aria-haspopup="dialog"]')!;
    act(() => button.click());
    await eventually(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
    expect(await axeProblems(document.body)).toEqual([]);
  });

  it('fails on a toolbar button that lost its label', async () => {
    await open(base);
    const button = host.querySelector('[role="toolbar"] button')!;
    button.removeAttribute('aria-label');
    button.removeAttribute('title');
    expect((await axeProblems(host)).join('\n')).toContain('button-name');
  });
});
