/* The settings that hold the consent and the last synced list, one for each online list. */
import { db } from '@/db/db';
import type { FeedList, LinkList, Settings, SyncState } from '@/db/schema';
import { getSetting, setSetting } from '@/features/settings/settings';

/** The list kept by each sync setting. */
export interface SyncedLists {
  feedSync: FeedList;
  linkSync: LinkList;
}

export type SyncSetting = keyof SyncedLists;
export type SyncStateOf<K extends SyncSetting> = SyncState<SyncedLists[K]>;

/** Sync was turned off, or belongs to another account now: write nothing. */
export class SyncStoppedError extends Error {
  constructor() {
    super('Sync is off');
    this.name = 'SyncStoppedError';
  }
}

export async function getSyncState<K extends SyncSetting>(setting: K): Promise<SyncStateOf<K> | null> {
  return (await getSetting(setting)) as SyncStateOf<K> | null;
}

/** The sync state, if sync is on for this account. */
export async function requireSyncOn<K extends SyncSetting>(setting: K, uid: string): Promise<SyncStateOf<K>> {
  const state = await getSyncState(setting);
  if (!state?.on || state.uid !== uid) throw new SyncStoppedError();
  return state;
}

/** Changes the sync state, if there is one that `applies`. */
export async function updateSyncState<K extends SyncSetting>(
  setting: K,
  patch: Partial<SyncStateOf<K>>,
  applies: (state: SyncStateOf<K>) => boolean = () => true,
): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    const state = await getSyncState(setting);
    if (state && applies(state)) await setSetting(setting, { ...state, ...patch } as Settings[K]);
  });
}

/** The user agreed to upload this list to this account. */
export async function startSync(setting: SyncSetting, uid: string): Promise<void> {
  await setSetting(setting, { uid, on: true, consentAt: Date.now(), base: null, lastSyncAt: null, problem: null });
}

/** Stops on this device; the online list stays. Turning it on again combines both lists, so nothing gets lost. */
export async function stopSync(setting: SyncSetting): Promise<void> {
  await updateSyncState(setting, { on: false, base: null, problem: null });
}
