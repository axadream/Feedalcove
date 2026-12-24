import { FeedalcoveDB } from './schema';

/** Single database instance, shared by the page and the service worker. */
export const db = new FeedalcoveDB();

/**
 * Deletes everything in the database. In one transaction: a running feed list sync must never see "no feeds" while it
 * still counts as on, or it would empty the online list.
 */
export async function clearAllData(): Promise<void> {
  await db.transaction('rw', db.tables, () => Promise.all(db.tables.map((table) => table.clear())));
}
