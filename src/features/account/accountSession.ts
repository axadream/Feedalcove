/* Parts of the login that the app needs without loading Firebase. */
import Dexie from 'dexie';
import type { AccountProviderId } from '@/db/schema';

export const PROVIDER_NAME: Record<AccountProviderId, string> = { 'google.com': 'Google', 'github.com': 'GitHub' };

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
export async function clearAccountSession(): Promise<void> {
  if (!(await Dexie.exists(SESSION_DB))) return;
  const session = await new Dexie(SESSION_DB).open();
  try {
    await session.tables.find((table) => table.name === SESSION_STORE)?.clear();
  } finally {
    session.close();
  }
}
