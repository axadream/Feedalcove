import { t } from '@/i18n/i18n';
import { announce } from '@/lib/announce';
import { toast } from '@/lib/toast';
import { useUiStore } from '@/store/uiStore';
import { syncAll, type SyncAllResult } from './syncAll';

/** Articles added by a sync. `newArticles` leaves out the first import of a feed: it is for notifications. */
export const addedCount = (result: SyncAllResult): number => result.results.reduce((sum, r) => sum + r.insertedCount, 0);

/** Says how a refresh ended. Only for one that the user started: a background sync stays silent. */
export function announceRefresh(newCount: number): void {
  const result = newCount > 0 ? t('plural.newArticles', { count: newCount }) : t('timeline.noNew');
  announce(t('timeline.refreshDone', { result }));
}

/** Refresh button: syncs every feed. Progress and the pulse cutoff go into the store. */
export async function refreshAll(): Promise<void> {
  const ui = useUiStore.getState();
  if (ui.syncing) return;
  ui.setSyncing(true, { done: 0, total: 0 });
  try {
    const result = await syncAll({
      onProgress: (done, total) => useUiStore.getState().setSyncing(true, { done, total }),
    });
    if (result.offline) {
      toast.info(t('diag.offlineTitle'));
      return;
    }
    useUiStore.getState().setRecentlyFetchedCutoff(result.startedAt);
    if (result.errorCount > 0) {
      toast.error(t('plural.syncFailed', { count: result.errorCount }));
    }
    announceRefresh(addedCount(result));
  } catch {
    toast.error(t('timeline.syncFailed'));
  } finally {
    useUiStore.getState().setSyncing(false);
  }
}
