import { leaveRemovedViews } from '@/features/feeds/leaveRemovedViews';
import { addMissingStarters, removeAddedStarters } from '@/features/feeds/starterFeeds';
import { runSyncFromPage } from '@/features/sync/scheduler';
import { t } from '@/i18n/i18n';
import { TIMELINE_TITLE_ID } from '@/components/timeline/timelineDom';
import { toast } from '@/lib/toast';

const detail = (err: unknown) => ({ description: err instanceof Error ? err.message : undefined });

/** The "Add starter feeds" buttons: adds the missing ones, fetches their articles and offers Undo. Never throws. */
export async function addStarters(): Promise<void> {
  try {
    const added = await addMissingStarters();
    const count = added.feedIds.length;
    if (count === 0) return;
    toast.undo(t('plural.starterAdded', { count }), {
      label: t('common.undo'),
      onUndo: () => {
        removeAddedStarters(added).then(
          (removed) => {
            leaveRemovedViews(removed);
            toast.success(t('plural.starterRemoved', { count: removed.feeds.length }));
          },
          (err: unknown) => toast.error(t('nav.couldNotUnsubscribe'), detail(err)),
        );
      },
    });
    runSyncFromPage({ feedIds: added.feedIds }).catch(() => undefined);
  } catch (err) {
    toast.error(t('settings.starterAddFailed'), detail(err));
  }
}

/** The same from an empty list, whose button goes away with the first feed: focus moves on in the same pane. */
export function addStartersFromEmptyList(): void {
  const pane = document.activeElement?.closest('[data-pane]');
  pane?.querySelector<HTMLElement>(`#${TIMELINE_TITLE_ID}, [data-nav-item]`)?.focus({ preventScroll: true });
  void addStarters();
}
