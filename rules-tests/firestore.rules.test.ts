/*
 * Tests of firestore.rules against Google's local emulator, with a made-up project. Needs Java, so it runs in
 * CI ("rules" job) and not in `npm run check`. To run it: npm run test:rules
 */
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  setLogLevel,
  Timestamp,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;

beforeAll(async () => {
  setLogLevel('error');
  env = await initializeTestEnvironment({
    projectId: 'demo-feedalcove',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
beforeEach(() => env.clearFirestore());
afterAll(() => env.cleanup());

const as = (uid: string) => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const visitor = () => env.unauthenticatedContext().firestore() as unknown as Firestore;
const record = (changes: Record<string, unknown> = {}) => ({
  version: 1,
  updatedAt: serverTimestamp(),
  list: '{"feeds":[]}',
  ...changes,
});

const FEEDS = 'users/ana';
const LINKS = 'users/ana/lists/links';

/** Writes one of Ana's records with the rules off. */
const seed = (path: string) =>
  env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore() as unknown as Firestore, path), { version: 1, updatedAt: Timestamp.now(), list: '{}' });
  });

describe.each([FEEDS, LINKS])('the owner of %s', (path) => {
  it('can create, read, replace and delete the record', async () => {
    const own = doc(as('ana'), path);
    await assertSucceeds(setDoc(own, record()));
    await assertSucceeds(getDoc(own));
    await assertSucceeds(setDoc(own, record({ list: '{"feeds":[1]}' })));
    await assertSucceeds(deleteDoc(own));
  });

  it('can check for a record that does not exist yet', async () => {
    await assertSucceeds(getDoc(doc(as('ana'), path)));
  });
});

describe.each([FEEDS, LINKS])('everyone else, for %s', (path) => {
  it.each([
    ['another user', () => as('bob')],
    ['a signed-out visitor', visitor],
  ])('%s cannot read, write or delete the record', async (_who, connect) => {
    await seed(path);
    const other = doc(connect(), path);
    await assertFails(getDoc(other));
    await assertFails(setDoc(other, record()));
    await assertFails(deleteDoc(other));
  });
});

describe('deleting the account', () => {
  const deleteBoth = (store: Firestore) => writeBatch(store).delete(doc(store, LINKS)).delete(doc(store, FEEDS)).commit();

  it('cannot leave the links behind, as an older app version would', async () => {
    await seed(FEEDS);
    await seed(LINKS);
    await assertFails(deleteDoc(doc(as('ana'), FEEDS)));
  });

  it.each([
    ['both records', [FEEDS, LINKS]],
    ['only feeds', [FEEDS]],
    ['only links', [LINKS]],
    ['nothing', []],
  ])('deletes everything together when there is %s', async (_what, paths) => {
    for (const path of paths) await seed(path);
    await assertFails(deleteBoth(as('bob')));
    await assertSucceeds(deleteBoth(as('ana')));
  });
});

describe('the rest of the database', () => {
  it('nobody can list the users', async () => {
    await seed(FEEDS);
    await seed(LINKS);
    await assertFails(getDocs(collection(as('ana'), 'users/ana/lists')));
    await assertFails(getDocs(collection(as('ana'), 'users')));
    await assertFails(getDocs(collection(visitor(), 'users')));
  });

  it('nobody can use another place in the database', async () => {
    await assertFails(setDoc(doc(as('ana'), 'other/ana'), record()));
    await assertFails(getDoc(doc(as('ana'), 'other/ana')));
    await assertFails(setDoc(doc(as('ana'), 'users/ana/files/1'), record()));
    await assertFails(setDoc(doc(as('ana'), 'users/ana/lists/other'), record()));
    await assertFails(setDoc(doc(as('ana'), 'users/ana/lists/links/more/1'), record()));
  });
});

describe.each([FEEDS, LINKS])('the contents of %s', (path) => {
  it.each([
    ['an unknown field', record({ admin: true })],
    ['a missing field', { version: 1, updatedAt: serverTimestamp() }],
    ['another version', record({ version: 2 })],
    ['a made-up time', record({ updatedAt: Timestamp.fromMillis(1) })],
    ['a list that is not text', record({ list: ['a'] })],
    ['a list that is too long', record({ list: 'x'.repeat(250_001) })],
  ])('%s is refused, for a new and an existing record', async (_what, data) => {
    const own = doc(as('ana'), path);
    await assertFails(setDoc(own, data));
    await seed(path);
    await assertFails(setDoc(own, data));
  });

  it('the longest allowed list is accepted', async () => {
    await assertSucceeds(setDoc(doc(as('ana'), path), record({ list: 'x'.repeat(250_000) })));
  });
});
