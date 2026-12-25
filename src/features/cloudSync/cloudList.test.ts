import { deleteApp, initializeApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore/lite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { changeRecord } from './cloudList';

/* What goes over the network, with a made-up project. The emulator tests in rules-tests/ check that it works. */
const requests: string[] = [];
let app: ReturnType<typeof initializeApp>;

beforeEach(() => {
  requests.length = 0;
  app = initializeApp({ projectId: 'demo-feedalcove', apiKey: 'none' });
  vi.stubGlobal('fetch', async (url: string) => {
    const action = new URL(url).pathname.split(':').at(-1)!;
    requests.push(action);
    const time = '2026-01-01T00:00:00Z';
    const name = 'projects/demo-feedalcove/databases/(default)/documents/users/ana';
    const body = action === 'commit' ? { writeResults: [{ updateTime: time }], commitTime: time } : [{ missing: name, readTime: time }];
    return new Response(JSON.stringify(body), { status: 200 });
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await deleteApp(app);
});

it('sends one read and one write when the list changes', async () => {
  await changeRecord(getFirestore(app), 'ana', async () => '{}');
  expect(requests).toEqual(['batchGet', 'commit']);
});

it('sends only a read when there is nothing to change: writes have a smaller daily limit', async () => {
  await changeRecord(getFirestore(app), 'ana', async () => null);
  expect(requests).toEqual(['batchGet']);
});
