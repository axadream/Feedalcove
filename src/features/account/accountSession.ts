/* Parts of the login that the app needs without loading Firebase. */

/** Login stays hidden until sync is ready; `?account=test` shows it. Remove this when sync ships. */
export function isLoginPreview(search: string = window.location.search): boolean {
  return new URLSearchParams(search).get('account') === 'test';
}

/** Where Firebase Authentication keeps the session (its own names, not ours). */
export const SESSION_DB = 'firebaseLocalStorageDb';
export const SESSION_STORE = 'firebaseLocalStorage';

/**
 * Forgets the login on this device, also offline. For "Delete all data": Firebase keeps the session in a
 * database of its own. It is emptied, not deleted, because an open connection would block a delete.
 */
export function clearAccountSession(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SESSION_DB);
    let missing = false;
    request.onupgradeneeded = () => {
      // Nobody signed in here: cancel, so no empty database is left behind.
      missing = true;
      request.transaction?.abort();
    };
    request.onerror = (event) => {
      event.preventDefault();
      if (missing) resolve();
      else reject(request.error ?? new Error('Could not open the login session'));
    };
    request.onsuccess = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(SESSION_STORE)) {
        database.close();
        resolve();
        return;
      }
      const tx = database.transaction(SESSION_STORE, 'readwrite');
      tx.objectStore(SESSION_STORE).clear();
      tx.oncomplete = () => {
        database.close();
        resolve();
      };
      tx.onabort = () => {
        database.close();
        reject(tx.error ?? new Error('Could not clear the login session'));
      };
    };
  });
}
