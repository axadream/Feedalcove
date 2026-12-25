import { useEffect } from 'react';
import { leaveRemovedViews } from '@/features/feeds/leaveRemovedViews';
import { restoreFeeds } from '@/features/feeds/removeFeed';
import { getSetting } from '@/features/settings/settings';
import { runSyncFromPage } from '@/features/sync/scheduler';
import { useLive } from '@/hooks/useLive';
import { t } from '@/i18n/i18n';
import { toast } from '@/lib/toast';
import { useUiStore } from '@/store/uiStore';
import type { AppliedList } from './applyList';
import { pendingChanges, syncFeedList } from './cloudSync';

const STARTUP_DELAY_MS = 1_000;
const EDIT_DELAY_MS = 5_000;
const VISIBLE_INTERVAL_MS = 5 * 60_000;
/** A shorter sync is not shown, or the login icon would flicker at every check. */
const SHOW_AFTER_MS = 400;

/** Fetches new feeds, leaves views that are gone and says what was removed. */
function showResult({ addedIds, removed, kept }: AppliedList): void {
  if (addedIds.length > 0) runSyncFromPage({ feedIds: addedIds }).catch(() => undefined);

  leaveRemovedViews(removed);

  if (removed.feeds.length > 0) {
    toast.undo(t('plural.cloudRemoved', { count: removed.feeds.length }), {
      label: t('common.undo'),
      description: t('cloud.removedHint'),
      onUndo: () => {
        restoreFeeds(removed).then(
          () => toast.success(t('cloud.restored')),
          () => toast.error(t('feed.couldNotRestore')),
        );
      },
    });
  }
  if (kept.length > 0) {
    toast.info(t('plural.cloudKept', { count: kept.length }), { description: t('cloud.keptHint') });
  }
}

/** The signed-in account that syncs on this device, else ''. A plain text, so other state changes redraw nothing. */
async function activeAccount(): Promise<string> {
  const [provider, state] = await Promise.all([getSetting('accountProvider'), getSetting('feedSync')]);
  return provider !== '' && state?.on ? state.uid : '';
}

let lastRunAt = 0;
/** Syncs wait for each other, so a second one can start before the first ends. */
let running = 0;

function run(): void {
  if (!navigator.onLine) return; // The `online` event starts the next try.
  lastRunAt = Date.now();
  running += 1;
  const timer = window.setTimeout(() => useUiStore.getState().setCloudSyncing(true), SHOW_AFTER_MS);
  void syncFeedList().then((result) => {
    window.clearTimeout(timer);
    running -= 1;
    if (running === 0) useUiStore.getState().setCloudSyncing(false);
    if (result) showResult(result);
  });
}

/**
 * Keeps the feed list in step with the account while somebody is signed in and agreed to it: at start, after an
 * edit, when the connection is back and when the app is shown again. Mount once (AppShell).
 */
export function useCloudSync(): void {
  const uid = useLive(activeAccount, [], '');
  const pending = useLive(pendingChanges, [], '');

  useEffect(() => {
    if (uid === '') return;
    const onVisible = (): void => {
      if (document.visibilityState === 'visible' && Date.now() - lastRunAt >= VISIBLE_INTERVAL_MS) run();
    };
    const timer = window.setTimeout(run, STARTUP_DELAY_MS);
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [uid]);

  // `pending` is a new text after every edit, so the wait starts again; a failed try is not repeated here.
  useEffect(() => {
    if (uid === '' || pending === '') return;
    const timer = window.setTimeout(run, EDIT_DELAY_MS);
    const onHide = (): void => {
      if (document.visibilityState !== 'hidden') return;
      window.clearTimeout(timer);
      run();
    };
    document.addEventListener('visibilitychange', onHide, { once: true });
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [uid, pending]);
}
