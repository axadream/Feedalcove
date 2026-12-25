/*
 * Keeps watch lists and saved links the same on the user's devices (see syncRecord.ts). Only names, titles, links and
 * dates; never page text. The user agrees to it apart from the feed list.
 */
import { getSetting } from '@/features/settings/settings';
import { applyLinks, type RemovedLinks } from './applyLinks';
import { linkFingerprint, localLinkFingerprint, parseLinks, readLocalLinks, sameLinks, serializeLinks } from './linkList';
import { mergeLinks, NO_LINKS } from './mergeLinks';
import { syncRecord } from './syncRecord';
import { startSync, stopSync } from './syncState';

/** Runs one sync. Returns what was deleted on this device, or null when nothing was synced. Never throws. */
export function syncLinks(): Promise<RemovedLinks | null> {
  return syncRecord({
    setting: 'linkSync',
    name: 'links',
    read: readLocalLinks,
    merge: (base, local, online) => mergeLinks(base ?? NO_LINKS, local, online),
    serialize: serializeLinks,
    parse: parseLinks,
    same: sameLinks,
    apply: applyLinks,
  });
}

/** Fingerprint of the local links while they differ from the last synced ones, else ''. Changes with every edit. */
export async function pendingLinks(): Promise<string> {
  const state = await getSetting('linkSync');
  if (!state?.on || !state.base) return '';
  const local = await localLinkFingerprint();
  return local === linkFingerprint(state.base) ? '' : local;
}

export const turnLinksOn = (uid: string): Promise<void> => startSync('linkSync', uid);
export const turnLinksOff = (): Promise<void> => stopSync('linkSync');
