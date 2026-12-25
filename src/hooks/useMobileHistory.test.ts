import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { useUiStore } from '@/store/uiStore';
import { setUpReactDom } from '@/test/react';
import { useMobileHistory } from './useMobileHistory';

const INITIAL = useUiStore.getState();
let root: Root;

function History() {
  useMobileHistory();
  return null;
}

beforeAll(() => setUpReactDom(() => true));

beforeEach(() => {
  useUiStore.setState(INITIAL, true);
  root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(History)));
});

afterEach(() => act(() => root.unmount()));

const pane = () => useUiStore.getState().mobilePane;
const go = (to: 'nav' | 'timeline' | 'reader') => act(() => useUiStore.getState().setMobilePane(to));
const popped = () => new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
async function systemBack(): Promise<void> {
  const done = popped();
  window.history.back();
  await act(async () => void (await done));
}

it('steps back one pane with the system back button', async () => {
  go('reader');
  await systemBack();
  expect(pane()).toBe('timeline');
});

it("does not reopen the article after the app's own Back", async () => {
  go('nav');
  go('timeline'); // back to where the user came from: no new entry
  await popped();
  const start = window.history.length;
  go('reader');
  expect(window.history.length).toBeLessThanOrEqual(start);
  const done = popped();
  go('timeline');
  await done;
  expect(pane()).toBe('timeline');
  expect(window.history.state).toEqual({ ohPane: 'timeline' });
});

it('returns to the list after an article opened from it, also when the reader came before the list', async () => {
  go('nav');
  go('reader'); // the Reader tab
  go('timeline');
  go('reader'); // an article from the list
  await new Promise((resolve) => setTimeout(resolve, 50));
  await systemBack();
  expect(pane()).toBe('timeline');
});

it('keeps up when the user moves on before the browser is done going back', async () => {
  go('reader');
  const done = popped();
  go('timeline');
  go('nav');
  await done;
  await vi.waitFor(() => expect(window.history.state).toEqual({ ohPane: 'nav', ohFrom: 'timeline' }));
  expect(pane()).toBe('nav');
  await systemBack();
  expect(pane()).toBe('timeline');
});
