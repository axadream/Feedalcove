import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { AppSettings } from '@/components/dialogs/settings/AppSettings';
import { TIMELINE_TITLE_ID } from '@/components/timeline/timelineDom';
import { db } from '@/db/db';
import { getSetting, setSetting } from '@/features/settings/settings';
import { announce } from '@/lib/announce';
import { useUiStore } from '@/store/uiStore';
import { axeProblems } from '@/test/axe';
import { press, setUpReactDom } from '@/test/react';
import { makeArticles, makeFeeds } from '@/test/seed';
import { Guide } from './Guide';

const firebase = vi.hoisted(() => ({ loaded: 0 }));
vi.mock('firebase/app', () => {
  firebase.loaded += 1;
  return {};
});
vi.mock('@/lib/announce', () => ({ announce: vi.fn() }));

const INITIAL = useUiStore.getState();
let host: HTMLElement;
let root: Root;
let mobile = false;

const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const card = () => host.querySelector<HTMLElement>('[data-hint]');
const hint = () => card()?.dataset.hint ?? null;
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;
const render = () => act(() => root.render(createElement(Fragment, null, createElement(Guide), createElement('h2', { id: TIMELINE_TITLE_ID, tabIndex: -1 }, 'All'))));
const shown = () => vi.waitFor(async () => (await wait(20), expect(card()).not.toBeNull()), { timeout: 3000 });
/** Presses the button and waits until the card has faded. */
const click = async (el: HTMLElement) => {
  act(() => el.click());
  await wait(200);
};

beforeAll(() => setUpReactDom(() => mobile));

beforeEach(async () => {
  mobile = false;
  useUiStore.setState(INITIAL, true);
  vi.mocked(announce).mockClear();
  await Promise.all([db.settings.clear(), db.articles.clear()]);
  await db.articles.bulkPut(makeArticles(2, makeFeeds()));
  host = document.body.appendChild(document.createElement('main'));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

it('shows three hints when signed out, says each one once and loads no Firebase', async () => {
  render();
  await shown();
  expect(hint()).toBe('feeds');
  expect(card()!.textContent).toContain('1 of 3');
  expect(document.activeElement).toBe(document.body);
  expect(await act(() => axeProblems(host))).toEqual([]);

  act(() => button('Next').focus());
  await click(button('Next'));
  expect(hint()).toBe('articles');
  expect(document.activeElement).toBe(button('Next'));
  // The card itself works too.
  await click(card()!);
  expect(hint()).toBe('account');
  expect(card()!.textContent).toContain('3 of 3');
  act(() => button('Done').focus());
  await click(button('Done'));
  expect(card()).toBeNull();
  expect(document.activeElement?.id).toBe(TIMELINE_TITLE_ID);

  expect(vi.mocked(announce).mock.calls.map(([text]) => text.split('.')[0])).toEqual([
    'Your feeds',
    'Article actions',
    'Your account',
  ]);
  expect(firebase.loaded).toBe(0);
  await wait(1200);
  expect(card()).toBeNull();
});

it('leaves the login out when signed in', async () => {
  await setSetting('accountProvider', 'google.com');
  render();
  await shown();
  expect(card()!.textContent).toContain('1 of 2');
  await click(button('Next'));
  await click(button('Done'));
  expect(card()).toBeNull();
});

it('ends when the user signs in at the hint about it', async () => {
  render();
  await shown();
  await click(button('Next'));
  await click(button('Next'));
  await act(() => setSetting('accountProvider', 'google.com'));
  await wait(50);
  expect(card()).toBeNull();
  expect(useUiStore.getState().guideStep).toBeNull();
});

it('does not come back after a reload half way', async () => {
  render();
  await shown();
  expect(await getSetting('onboardingDone')).toBe(true);
  act(() => root.unmount());
  useUiStore.setState(INITIAL, true);
  root = createRoot(host);
  render();
  await wait(1300);
  expect(card()).toBeNull();
});

it.each(['Skip', 'Escape'])('closes at once with %s', async (how) => {
  render();
  await shown();
  if (how === 'Skip') await click(button('Skip'));
  else {
    act(() => button('Next').focus());
    expect(press('Escape').defaultPrevented).toBe(true);
    await wait(200);
  }
  expect(card()).toBeNull();
  expect(useUiStore.getState().guideStep).toBeNull();
});

it('waits for articles', async () => {
  await db.articles.clear();
  render();
  await wait(1300);
  expect(card()).toBeNull();
  expect(await getSetting('onboardingDone')).toBe(false);
});

it('waits for the list on a phone, and hides while something else is in front', async () => {
  mobile = true;
  useUiStore.getState().setMobilePane('reader');
  render();
  await wait(1300);
  expect(card()).toBeNull();
  act(() => useUiStore.getState().setMobilePane('timeline'));
  await shown();
  act(() => useUiStore.getState().openDialog('settings'));
  expect(card()).toBeNull();
  act(() => useUiStore.getState().closeDialog('settings'));
  expect(hint()).toBe('feeds');
  expect(announce).toHaveBeenCalledOnce();
});

it('starts again from Settings, on the article list', async () => {
  await setSetting('onboardingDone', true);
  useUiStore.setState({ mobilePane: 'nav', readerFullscreen: true });
  useUiStore.getState().openDialog('settings');
  act(() => root.render(createElement(Fragment, null, createElement(Guide), createElement(AppSettings))));
  await wait(50);
  await click(button('Show guide again'));
  expect(useUiStore.getState()).toMatchObject({ mobilePane: 'timeline', readerFullscreen: false, guideStep: 0 });
  expect(useUiStore.getState().dialogs.settings).toBe(false);
  expect(hint()).toBe('feeds');
});
