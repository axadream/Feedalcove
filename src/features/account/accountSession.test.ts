import { afterEach, describe, expect, it } from 'vitest';
import { clearAccountSession, isLoginPreview, SESSION_DB, SESSION_STORE } from './accountSession';

function openSession(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SESSION_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(SESSION_STORE, { keyPath: 'fbase_key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const settled = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let open: IDBDatabase | undefined;
afterEach(async () => {
  open?.close();
  open = undefined;
  await settled(indexedDB.deleteDatabase(SESSION_DB));
});

describe('clearAccountSession', () => {
  it('removes a stored login while Firebase still has the database open', async () => {
    open = await openSession();
    await settled(open.transaction(SESSION_STORE, 'readwrite').objectStore(SESSION_STORE).put({ fbase_key: 'user', value: 1 }));
    await clearAccountSession();
    expect(await settled(open.transaction(SESSION_STORE).objectStore(SESSION_STORE).count())).toBe(0);
  });

  it('leaves no database behind when nobody ever signed in', async () => {
    await clearAccountSession();
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(SESSION_DB);
  });
});

describe('isLoginPreview', () => {
  it('is on only with ?account=test', () => {
    expect(isLoginPreview('?account=test')).toBe(true);
    expect(isLoginPreview('?account=1')).toBe(false);
    expect(isLoginPreview('')).toBe(false);
  });
});
