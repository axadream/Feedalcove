import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Article } from '@/db/schema';
import { useUiStore } from '@/store/uiStore';
import { axeProblems } from '@/test/axe';
import { setUpReactDom } from '@/test/react';
import { makeArticles, makeFeeds } from '@/test/seed';
import { ArticleList } from './ArticleList';

const feeds = makeFeeds();
const feedMap = new Map(feeds.map((f) => [f.id, f]));
const articles: Article[] = makeArticles(3, feeds).map((a, i) => ({ ...a, isRead: i === 1 ? 1 : 0 }));

let host: HTMLDivElement;
let root: Root;

beforeAll(() => setUpReactDom());

function render(list: Article[] = articles, selectedId: string | null = null): void {
  act(() =>
    root.render(
      createElement(ArticleList, {
        articles: list,
        feedMap,
        label: 'All',
        density: 'comfortable',
        layout: 'comfortable',
        selectedId,
        recentCutoff: 0,
        canLoadMore: false,
      }),
    ),
  );
}

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  render();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const main = () => [...host.querySelectorAll<HTMLButtonElement>('li > div > button[data-row-main]')];
/** What a screen reader meets: the buttons that are not hidden from it. */
const names = (li: Element) => [...li.querySelectorAll('button:not([aria-hidden])')].map((b) => b.getAttribute('aria-label') ?? '');
const focus = (el: HTMLElement) => act(() => el.focus());

/** Dispatches a keydown on the focused element; false when a handler cancelled the native behaviour. */
function press(key: string): boolean {
  let allowed = true;
  act(() => {
    allowed = document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
  return allowed;
}

describe('ArticleList accessibility', () => {
  it('is a named plain list, without listbox semantics', () => {
    const list = host.querySelector('ul')!;
    expect(list.getAttribute('role')).toBe('list');
    expect(list.getAttribute('aria-label')).toBe('All articles');
    expect(host.querySelector('[role="listbox"], [role="option"], [aria-activedescendant]')).toBeNull();
  });

  it('has one main button per article, named with title, source, date and unread state', () => {
    expect(main()).toHaveLength(3);
    main().forEach((button, i) => {
      const name = button.getAttribute('aria-label')!;
      expect(name.startsWith(`${articles[i].title}. ${feedMap.get(articles[i].feedId)!.title}, `)).toBe(true);
      expect(name).toContain('2026');
      expect(name.includes(', unread')).toBe(i !== 1);
    });
  });

  it('has two stops per article: the article and its actions', () => {
    expect(host.querySelector('button button')).toBeNull();
    host.querySelectorAll('li').forEach((li, i) => {
      expect(names(li)).toEqual([expect.stringContaining(articles[i].title), `Actions for ${articles[i].title}`]);
    });
    const hidden = [...host.querySelectorAll<HTMLElement>('button[aria-hidden]')];
    expect(hidden).toHaveLength(9);
    expect(hidden.every((b) => b.tabIndex === -1)).toBe(true);
  });

  it('says favorite and read later in the name, and the snippet as the description', () => {
    render([{ ...articles[1], isFavorite: 1, isReadLater: 1, summary: 'What it is about' }]);
    expect(main()[0].getAttribute('aria-label')).toMatch(/, favorite, read later$/);
    expect(document.getElementById(main()[0].getAttribute('aria-describedby')!)?.textContent).toBe('What it is about');
  });

  it('has no problem that axe can find', async () => {
    expect(await axeProblems(host)).toEqual([]);
  });

  it('marks the selected article and keeps one row in the Tab order', () => {
    render(articles, articles[1].id);
    expect(main().map((b) => b.getAttribute('aria-current'))).toEqual([null, 'true', null]);
    expect(main().map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
    const tabbable = [...host.querySelectorAll('button')].filter((b) => b.tabIndex === 0);
    expect(new Set(tabbable.map((b) => b.closest('li')))).toEqual(new Set([main()[1].closest('li')]));
  });

  it('moves focus with Down, Up, Home and End', () => {
    focus(main()[0]);
    const after = (key: string) => {
      press(key);
      return main().indexOf(document.activeElement as HTMLButtonElement);
    };
    expect(['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'Home', 'End'].map(after)).toEqual([1, 2, 2, 1, 0, 2]);
    expect(main()[2].tabIndex).toBe(0);
  });

  it('leaves Enter and Space to the native button, which selects once per activation', () => {
    const selectArticle = vi.spyOn(useUiStore.getState(), 'selectArticle');
    focus(main()[1]);
    expect(press('Enter')).toBe(true);
    expect(press(' ')).toBe(true);
    expect(selectArticle).not.toHaveBeenCalled();
    // A native button turns either key into one click.
    act(() => main()[1].click());
    expect(selectArticle).toHaveBeenCalledTimes(1);
    expect(selectArticle).toHaveBeenCalledWith(articles[1].id, { openOnMobile: true });
  });

  it('opens the action sheet from the actions button', () => {
    const openDialog = vi.spyOn(useUiStore.getState(), 'openDialog');
    act(() => host.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!.click());
    expect(openDialog).toHaveBeenCalledWith('articleActions', expect.objectContaining({ articleId: articles[0].id }));
  });

  it('moves focus with the selection when focus is in the list', () => {
    focus(main()[0]);
    render(articles, articles[2].id);
    expect(document.activeElement).toBe(main()[2]);
  });

  it('does not pull focus back after a press outside the list', () => {
    vi.useFakeTimers();
    focus(main()[1]);
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      main()[1].blur();
    });
    render([articles[0], articles[2]]);
    act(() => void vi.runAllTimers());
    expect(document.activeElement).toBe(document.body);
  });

  it('keeps focus in the list when the focused row is removed', () => {
    vi.useFakeTimers();
    focus(main()[1]);
    render([articles[0], articles[2]]);
    act(() => void vi.runAllTimers());
    expect(document.activeElement).toBe(main()[1]);
    expect(document.activeElement!.getAttribute('aria-label')).toContain(articles[2].title);
  });
});
