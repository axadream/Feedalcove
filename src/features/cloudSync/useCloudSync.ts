import { useEffect } from 'react';
import { restoreFeeds } from '@/features/feeds/removeFeed';
import { useSetting } from '@/features/settings/settings';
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

/** Fetches new feeds, leaves views that are gone and says what was removed. */
function showResult({ addedIds, removed, kept }: AppliedList): void {
  if (addedIds.length > 0) runSyncFromPage({ feedIds: addedIds }).catch(() => undefined);

  const ui = useUiStore.getState();
  const view = ui.view;
  if (
    (view.type === 'feed' && removed.feeds.some((r) => r.feed.id === view.feedId)) ||
    (view.type === 'folder' && removed.folders.some((f) => f.id === view.folderId))
  ) {
    ui.setView({ type: 'all' });
  }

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

let lastRunAt = 0;

function run(): void {
  if (!navigator.onLine) return; // The `online` event starts the next try.
  lastRunAt = Date.now();
  void syncFeedList().then((result) => {
    if (result) showResult(result);
  });
}

/**
 * Keeps the feed list in step with the account while somebody is signed in and agreed to it: at start, after an
 * edit, when the connection is back and when the app is shown again. Mount once (AppShell).
 */
export function useCloudSync(): void {
  const provider = useSetting('accountProvider');
  const state = useSetting('feedSync');
  const active = provider !== '' && state?.on === true;
  const uid = state?.uid;
  const pending = useLive(pendingChanges, [], '');

  useEffect(() => {
    if (!active) return;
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
  }, [active, uid]);

  // `pending` is a new text after every edit, so the wait starts again; a failed try is not repeated here.
  useEffect(() => {
    if (!active || pending === '') return;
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
  }, [active, pending]);
}
