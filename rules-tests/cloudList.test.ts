/* The app's own code for the online list, with two devices of one user, against the emulator and firestore.rules. */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore/lite';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { FeedList } from '@/db/schema';
import { changeRecord, deleteRecords, MAX_LIST_LENGTH, type OnlineListName } from '@/features/cloudSync/cloudList';
import { parseList, serializeList } from '@/features/cloudSync/feedList';
import { mergeLists } from '@/features/cloudSync/merge';

const projectId = 'demo-feedalcove';
let env: RulesTestEnvironment;
const apps: FirebaseApp[] = [];

function device(name: string, uid: string): Firestore {
  const app = initializeApp({ projectId, apiKey: 'none' }, name);
  apps.push(app);
  const store = getFirestore(app);
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
  connectFirestoreEmulator(store, host!, Number(port), { mockUserToken: { user_id: uid } });
  return store;
}

let laptop: Firestore;
let phone: Firestore;
let stranger: Firestore;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
  laptop = device('laptop', 'ana');
  phone = device('phone', 'ana');
  stranger = device('stranger', 'bob');
});
beforeEach(() => env.clearFirestore());
afterAll(async () => {
  await Promise.all(apps.map((app) => deleteApp(app)));
  await env.cleanup();
});

const EMPTY: FeedList = { feeds: [], folders: [] };
const list = (id: string): FeedList => ({
  feeds: [
    { url: `https://example.com/${id}.xml`, title: id, renamed: 0, folder: 'News', favorite: 0, starter: 0, order: 1 },
  ],
  folders: [{ name: 'News', order: 1 }],
});
const add = (store: Firestore, id: string) =>
  changeRecord(store, 'ana', async (text) =>
    serializeList(mergeLists(EMPTY, list(id), text === null ? EMPTY : parseList(text))),
  );

async function read(store: Firestore, name: OnlineListName = 'feeds'): Promise<string | null> {
  const seen: (string | null)[] = [];
  const look = async (text: string | null) => {
    seen.push(text);
    return null;
  };
  await changeRecord(store, 'ana', look, name);
  return seen.at(-1) ?? null;
}

it('takes the lists of two devices that write at the same time', async () => {
  await Promise.all([add(laptop, 'a'), add(phone, 'b')]);
  const online = parseList((await read(phone))!);
  expect(online.feeds.map((f) => f.title).sort()).toEqual(['a', 'b']);
});

it('refuses another user', async () => {
  await add(laptop, 'a');
  await expect(read(stranger)).rejects.toMatchObject({ code: 'permission-denied' });
  await expect(add(stranger, 'b')).rejects.toMatchObject({ code: 'permission-denied' });
});

it('stops before the rules do when the list is too long', async () => {
  const write = (length: number) => changeRecord(laptop, 'ana', async () => 'x'.repeat(length));
  await expect(write(MAX_LIST_LENGTH + 1)).rejects.toMatchObject({ problem: 'tooLong' });
  await write(MAX_LIST_LENGTH);
  expect((await read(phone))?.length).toBe(MAX_LIST_LENGTH);
});

it('keeps the feeds and the links apart, and deletes both with the account', async () => {
  await add(laptop, 'a');
  await changeRecord(laptop, 'ana', async () => 'links', 'links');
  // An older app version only knows this record, and replaces it as a whole.
  await add(phone, 'b');
  expect(await read(phone, 'links')).toBe('links');
  expect(parseList((await read(laptop))!).feeds).toHaveLength(2);

  await expect(deleteRecords(stranger, 'ana')).rejects.toMatchObject({ code: 'permission-denied' });
  await deleteRecords(laptop, 'ana');
  expect(await read(phone)).toBeNull();
  expect(await read(phone, 'links')).toBeNull();
});
