import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import { setSetting } from '@/features/settings/settings';
import { useUiStore } from '@/store/uiStore';
import { eventually, setUpReactDom } from '@/test/react';
import { useCloudSync } from './useCloudSync';

const sync = vi.hoisted(() => ({ ends: [] as (() => void)[] }));
vi.mock('./cloudSync', () => ({
  pendingChanges: async () => '',
  syncFeedList: () => new Promise<null>((resolve) => sync.ends.push(() => resolve(null))),
}));

const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const syncing = () => useUiStore.getState().cloudSyncing;
/** The connection is back: a sync starts at once. */
const start = async () => {
  const before = sync.ends.length;
  await eventually(() => {
    if (sync.ends.length === before) window.dispatchEvent(new Event('online'));
    expect(sync.ends).toHaveLength(before + 1);
  });
};
const end = (i: number) => act(async () => sync.ends[i]!());

let root: Root;

beforeAll(() => setUpReactDom());

beforeEach(async () => {
  sync.ends = [];
  await setSetting('accountProvider', 'google.com');
  await setSetting('feedSync', { uid: 'u1', on: true, consentAt: 1, base: null, lastSyncAt: 1, problem: null });
  root = createRoot(document.createElement('div'));
  act(() =>
    root.render(
      createElement(() => {
        useCloudSync();
        return null;
      }),
    ),
  );
});

afterEach(async () => {
  act(() => root.unmount());
  for (const done of sync.ends) await act(async () => done());
  await db.settings.clear();
});

it('does not show a short sync', async () => {
  await start();
  await end(0);
  await wait(450);
  expect(syncing()).toBe(false);
});

it('shows a longer sync until the last one has ended', async () => {
  await start();
  await start();
  await wait(450);
  expect(syncing()).toBe(true);
  await end(0);
  expect(syncing()).toBe(true);
  await end(1);
  expect(syncing()).toBe(false);
});
