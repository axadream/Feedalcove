import { useUiStore } from '@/store/uiStore';
import type { RemovedFeeds } from './removeFeed';

/** Goes to "All" when the open feed or folder is one of the removed ones. */
export function leaveRemovedViews(removed: RemovedFeeds): void {
  const { view, setView } = useUiStore.getState();
  if (
    (view.type === 'feed' && removed.feeds.some((r) => r.feed.id === view.feedId)) ||
    (view.type === 'folder' && removed.folders.some((f) => f.id === view.folderId))
  ) {
    setView({ type: 'all' });
  }
}
