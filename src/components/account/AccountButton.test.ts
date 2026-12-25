import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import type { FeedSyncProblem } from '@/db/schema';
import { setSetting } from '@/features/settings/settings';
import { useUiStore } from '@/store/uiStore';
import { axeProblems } from '@/test/axe';
import { eventually, setUpReactDom } from '@/test/react';
import { AccountButton } from './AccountButton';

const firebase = vi.hoisted(() => ({ loaded: 0 }));
vi.mock('firebase/app', () => {
  firebase.loaded += 1;
  return {};
});

const INITIAL = useUiStore.getState();
let host: HTMLElement;
let root: Root;

beforeAll(() => setUpReactDom());

beforeEach(async () => {
  useUiStore.setState(INITIAL, true);
  await db.settings.clear();
  host = document.body.appendChild(document.createElement('main'));
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

const button = () => host.querySelector('button')!;
const label = () => button().getAttribute('aria-label');
const shape = () => button().querySelector('svg')!.innerHTML;
const render = () => act(() => root.render(createElement(AccountButton)));
const setSync = (problem: FeedSyncProblem | null) =>
  act(() => setSetting('feedSync', { uid: 'u1', on: true, consentAt: 1, base: null, lastSyncAt: 1, problem }));

it('says nothing about the login before it is read', async () => {
  await setSetting('accountProvider', 'google.com');
  render();
  expect(label()).toBe('Account');
  expect(button().className).not.toMatch(/text-(danger|success|warning)/);
  await eventually(() => expect(label()).toBe('Signed in with Google. Account'));
});

it('is red and opens the sign-in when signed out, without loading Firebase', async () => {
  render();
  await eventually(() => expect(label()).toBe('Not signed in. Sign in'));
  expect(button().className).toContain('text-danger');
  act(() => button().click());
  expect(useUiStore.getState().dialogs.settings).toEqual({ section: 'account', signIn: true });
  expect(firebase.loaded).toBe(0);
  expect(await axeProblems(host)).toEqual([]);
});

it('has its own shape, colour and label in every state, and opens Account when signed in', async () => {
  render();
  await eventually(() => expect(label()).toBe('Not signed in. Sign in'));
  const shapes = [shape()];

  await act(() => setSetting('accountProvider', 'github.com'));
  await eventually(() => expect(label()).toBe('Signed in with GitHub. Account'));
  expect(button().className).toContain('text-success');
  shapes.push(shape());

  await setSync('offline');
  await eventually(() => expect(label()).toBe('Sync problem. Account'));
  expect(button().className).toContain('text-warning');
  shapes.push(shape());

  // A new try replaces the old problem.
  act(() => useUiStore.getState().setCloudSyncing(true));
  expect(label()).toBe('Syncing your feeds. Account');
  shapes.push(shape());
  expect(new Set(shapes).size).toBe(4);

  act(() => button().click());
  expect(useUiStore.getState().dialogs.settings).toEqual({ section: 'account', signIn: false });
});

it('shows no sync problem of somebody who has signed out', async () => {
  await setSync('refused');
  render();
  await eventually(() => expect(label()).toBe('Not signed in. Sign in'));
});
