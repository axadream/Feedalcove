import { useRef, type ComponentPropsWithoutRef } from 'react';
import { Bookmark, CheckCheck, Inbox, ListPlus, Plus, RefreshCw, Rss, Star } from 'lucide-react';
import { addStartersFromEmptyList } from '@/components/dialogs/addStarters';
import { EmptyState, type EmptyStateProps } from '@/components/ui/EmptyState';
import { PaneStatus } from '@/components/ui/LiveStatus';
import { ArticleRowSkeleton } from '@/components/ui/Skeleton';
import { queryUnreadIds, useArticles } from '@/features/articles/articleQueries';
import { useAppearanceStore } from '@/features/appearance/appearanceStore';
import { useFeedMap, useFeeds, useFolders } from '@/features/feeds/feedQueries';
import { useSetting } from '@/features/settings/settings';
import { refreshAll } from '@/features/sync/refreshAll';
import { runSyncFromPage } from '@/features/sync/scheduler';
import { t, useT } from '@/i18n/i18n';
import { useLive } from '@/hooks/useLive';
import { cn } from '@/lib/cn';
import { viewKey, type TimelineFilter, type View } from '@/store/types';
import {
  useRecentlyFetchedCutoff,
  useSelectedArticleId,
  useTimelineLimit,
  useTimelineOptions,
  useView,
} from '@/store/selectors';
import { useUiStore } from '@/store/uiStore';
import { ArticleList } from './ArticleList';
import { PullToRefreshIndicator } from './PullToRefreshIndicator';
import { TimelineHeader, TimelineStatus } from './TimelineHeader';

export type TimelinePaneProps = ComponentPropsWithoutRef<'section'>;

const SKELETON_ROWS = 8;

/**
 * Pull-to-refresh sync. A single feed view syncs only that feed (same as Shift+R); every other view
 * syncs all feeds, which is what the header Refresh button does.
 */
function pullRefresh(view: View): Promise<unknown> {
  return runSyncFromPage({ manual: true, feedIds: view.type === 'feed' ? [view.feedId] : undefined });
}

/** Unread count of the current view, from one live query (includes favorites/read-later views). */
function useViewUnreadCount(view: View): number | undefined {
  return useLive(() => queryUnreadIds(view).then((ids) => ids.length), [viewKey(view)]);
}

function viewTitle(view: View, feedTitle: (feedId: string) => string | undefined, folderName: (folderId: string) => string | undefined): string {
  switch (view.type) {
    case 'all':
      return t('view.all');
    case 'unread':
      return t('view.unread');
    case 'favorites':
      return t('view.favorites');
    case 'readLater':
      return t('view.readLater');
    case 'feed':
      return feedTitle(view.feedId) ?? t('view.feed');
    case 'folder':
      return folderName(view.folderId) ?? t('view.folder');
  }
}

/** Empty-state copy per view (DESIGN §6.4). */
function emptyStateFor(view: View, filter: TimelineFilter, hasFeeds: boolean): EmptyStateProps {
  if (!hasFeeds) {
    return {
      icon: Rss,
      title: t('empty.noFeedsTitle'),
      description: t('empty.noFeedsDesc'),
      action: { label: t('empty.addFirst'), icon: Plus, onClick: () => useUiStore.getState().openDialog('addFeed') },
      secondaryAction: { label: t('settings.addStarter'), icon: ListPlus, onClick: addStartersFromEmptyList },
    };
  }
  if (filter === 'unread' || view.type === 'unread') {
    return { icon: CheckCheck, title: t('empty.caughtUpTitle'), description: t('empty.caughtUpDesc') };
  }
  if (view.type === 'favorites') {
    return { icon: Star, title: t('empty.favoritesTitle'), description: t('empty.favoritesDesc') };
  }
  if (view.type === 'readLater') {
    return { icon: Bookmark, title: t('empty.laterTitle'), description: t('empty.laterDesc') };
  }
  return {
    icon: Inbox,
    title: t('empty.nothingTitle'),
    description: t('empty.nothingDesc'),
    action: { label: t('empty.refresh'), icon: RefreshCw, variant: 'steel', onClick: () => void refreshAll() },
  };
}

/**
 * Timeline pane: header, sub-header, and the article listbox. Reads everything from the store,
 * the appearance settings and live queries; the only props are the pane-level ones AppShell passes.
 */
export function TimelinePane({ className, ...rest }: TimelinePaneProps) {
  useT(); // re-render on language change; the helpers below read the active locale
  const view = useView();
  const { filter, sort } = useTimelineOptions();
  const limit = useTimelineLimit();
  const selectedId = useSelectedArticleId();
  const cutoff = useRecentlyFetchedCutoff();
  const density = useSetting('density');
  const layout = useAppearanceStore((s) => s.layoutMode);
  const feedMap = useFeedMap();
  const feeds = useFeeds();
  const folders = useFolders();
  const articles = useArticles(view, filter, sort, limit);
  const unreadCount = useViewUnreadCount(view);

  const title = viewTitle(
    view,
    (feedId) => feedMap.get(feedId)?.title,
    (folderId) => folders?.find((f) => f.id === folderId)?.name,
  );
  const count = articles?.length ?? 0;
  const canLoadMore = count > 0 && count >= limit;
  const empty = articles && count === 0 ? emptyStateFor(view, filter, feeds === undefined || feeds.length > 0) : null;
  const scrollRef = useRef<HTMLDivElement>(null);

  return (
    <section
      {...rest}
      data-pane="timeline"
      role="region"
      aria-label={t('timeline.label')}
      className={cn('flex min-h-0 flex-col overflow-hidden bg-panel hairline-e', className)}
    >
      <TimelineHeader view={view} title={title} unreadCount={unreadCount} />
      <TimelineStatus count={count} unreadCount={unreadCount} />
      <PaneStatus loading={articles ? undefined : t('timeline.loadingArticles')} text={empty?.title} />

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <PullToRefreshIndicator scrollRef={scrollRef} onRefresh={() => pullRefresh(view)} />
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
          {articles === undefined ? (
            <div aria-busy="true" className="flex flex-col">
              {Array.from({ length: SKELETON_ROWS }, (_, i) => (
                <div key={i} className="hairline-b">
                  <ArticleRowSkeleton />
                </div>
              ))}
            </div>
          ) : empty ? (
            <EmptyState {...empty} />
          ) : (
            <ArticleList
              articles={articles}
              feedMap={feedMap}
              label={title}
              density={density}
              layout={layout}
              selectedId={selectedId}
              recentCutoff={cutoff}
              canLoadMore={canLoadMore}
            />
          )}
        </div>
      </div>
    </section>
  );
}
