import { useEffect } from 'react';
import { leaveRemovedViews } from '@/features/feeds/leaveRemovedViews';
import { restoreFeeds } from '@/features/feeds/removeFeed';
import { getSetting } from '@/features/settings/settings';
import { runSyncFromPage } from '@/features/sync/scheduler';
import { useLive } from '@/hooks/useLive';
import { t } from '@/i18n/i18n';
import { toast } from '@/lib/toast';
import { useUiStore } from '@/store/uiStore';
import { restoreLinks, type RemovedLinks } from './applyLinks';
import type { AppliedList } from './applyList';
import { pendingChanges, syncFeedList } from './cloudSync';
import { pendingLinks, syncLinks } from './linkSync';

const STARTUP_DELAY_MS = 1_000;
const EDIT_DELAY_MS = 5_000;
const VISIBLE_INTERVAL_MS = 5 * 60_000;
/** A shorter sync is not shown, or the login icon would flicker at every check. */
const SHOW_AFTER_MS = 400;

/** Fetches new feeds, leaves views that are gone and says what was removed. */
function showFeeds({ addedIds, removed, kept }: AppliedList): void {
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

/** Leaves what is gone and says what was removed. */
function showLinks(removed: RemovedLinks): void {
  const articles = [...removed.articles, ...removed.lists.flatMap((list) => list.articles)];
  const count = articles.length + removed.lists.length;
  if (count === 0) return;

  leaveRemovedViews({ feeds: removed.lists, folders: [] });
  // The reader waits for its article; a deleted one must not leave it on a skeleton.
  const ui = useUiStore.getState();
  if (articles.some((a) => a.id === ui.selectedArticleId)) ui.selectArticle(null);

  toast.undo(t('plural.linksRemoved', { count }), {
    label: t('common.undo'),
    description: t('cloud.links.removedHint'),
    onUndo: () => {
      restoreLinks(removed).then(
        () => toast.success(t('cloud.links.restored')),
        () => toast.error(t('article.couldNotRestore')),
      );
    },
  });
}

/** The signed-in account that syncs on this device, else ''. A plain text, so other state changes redraw nothing. */
async function activeAccount(): Promise<string> {
  const [provider, ...states] = await Promise.all([
    getSetting('accountProvider'),
    getSetting('feedSync'),
    getSetting('linkSync'),
  ]);
  return provider === '' ? '' : (states.find((state) => state?.on)?.uid ?? '');
}

let lastRunAt = 0;
/** Syncs wait for each other, so a second one can start before the first ends. */
let running = 0;

function run(sync: () => Promise<void>): void {
  if (!navigator.onLine) return; // The `online` event starts the next try.
  running += 1;
  const timer = window.setTimeout(() => useUiStore.getState().setCloudSyncing(true), SHOW_AFTER_MS);
  void sync().finally(() => {
    window.clearTimeout(timer);
    running -= 1;
    if (running === 0) useUiStore.getState().setCloudSyncing(false);
  });
}

const feeds = async (): Promise<void> => {
  const result = await syncFeedList();
  if (result) showFeeds(result);
};

const links = async (): Promise<void> => {
  const removed = await syncLinks();
  if (removed) showLinks(removed);
};

/** Each does nothing when the user has not turned it on. */
function runAll(): void {
  lastRunAt = Date.now();
  run(feeds);
  run(links);
}

/** Syncs one list soon after an edit. `pending` is a new text after every edit, so the wait starts again. */
function useSyncAfterEdit(uid: string, pending: string, sync: () => Promise<void>): void {
  // A failed try is not repeated here.
  useEffect(() => {
    if (uid === '' || pending === '') return;
    const timer = window.setTimeout(() => run(sync), EDIT_DELAY_MS);
    const onHide = (): void => {
      if (document.visibilityState !== 'hidden') return;
      window.clearTimeout(timer);
      run(sync);
    };
    document.addEventListener('visibilitychange', onHide, { once: true });
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [uid, pending, sync]);
}

/**
 * Keeps the user's lists in step with the account while somebody is signed in and agreed to it: at start, after an
 * edit, when the connection is back and when the app is shown again. Mount once (AppShell).
 */
export function useCloudSync(): void {
  const uid = useLive(activeAccount, [], '');
  useSyncAfterEdit(uid, useLive(pendingChanges, [], ''), feeds);
  useSyncAfterEdit(uid, useLive(pendingLinks, [], ''), links);

  useEffect(() => {
    if (uid === '') return;
    const onVisible = (): void => {
      if (document.visibilityState === 'visible' && Date.now() - lastRunAt >= VISIBLE_INTERVAL_MS) runAll();
    };
    const timer = window.setTimeout(runAll, STARTUP_DELAY_MS);
    window.addEventListener('online', runAll);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', runAll);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [uid]);
}
