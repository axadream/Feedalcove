import { useShallow } from 'zustand/react/shallow';
import type { ReaderPrefs } from '@/features/reader/readerPrefs';
import { useUiStore } from './uiStore';
import type { DialogName, DialogSlots, MobilePane, SharePayload, SyncProgress, TimelineFilter, TimelineSort, UIState, View } from './types';

/*
 * Typed selector hooks (ARCHITECTURE §4.1). Each hook subscribes to one primitive or one
 * stable reference. Use useShallow for several values at once.
 */

export const useSelectedArticleId = (): string | null => useUiStore((s) => s.selectedArticleId);
export const useView = (): View => useUiStore((s) => s.view);
export const useMobilePane = (): MobilePane => useUiStore((s) => s.mobilePane);
export const useReaderOpenSeq = (): number => useUiStore((s) => s.readerOpenSeq);
export const useNavCollapsed = (): boolean => useUiStore((s) => s.navCollapsed);
export const useReaderFullscreen = (): boolean => useUiStore((s) => s.readerFullscreen);
export const useTimelineOverlay = (): boolean => useUiStore((s) => s.timelineOverlay);
export const useTimelineFilter = (): TimelineFilter => useUiStore((s) => s.timelineFilter);
export const useTimelineSort = (): TimelineSort => useUiStore((s) => s.timelineSort);
export const useTimelineLimit = (): number => useUiStore((s) => s.timelineLimit);
export const useSearchQuery = (): string => useUiStore((s) => s.searchQuery);
export const useReaderPrefs = (): ReaderPrefs => useUiStore((s) => s.readerPrefs);

/** Filter and sort together, shallow-compared. */
export const useTimelineOptions = (): { filter: TimelineFilter; sort: TimelineSort } =>
  useUiStore(useShallow((s) => ({ filter: s.timelineFilter, sort: s.timelineSort })));

/** Current state of one dialog: its payload when open, its closed value otherwise. */
export function useDialog<K extends DialogName>(name: K): DialogSlots[K] {
  return useUiStore((s) => s.dialogs[name]);
}

export const useShareTarget = (): SharePayload | null => useUiStore((s) => s.dialogs.share);
export const useSyncing = (): boolean => useUiStore((s) => s.syncing);
export const useSyncProgress = (): SyncProgress | null => useUiStore((s) => s.syncProgress);
export const useSyncingFeedIds = (): Set<string> => useUiStore((s) => s.syncingFeedIds);
export const useCloudSyncing = (): boolean => useUiStore((s) => s.cloudSyncing);
export const useGuideStep = (): number | null => useUiStore((s) => s.guideStep);
export const useDbEpoch = (): number => useUiStore((s) => s.dbEpoch);
export const useRecentlyFetchedCutoff = (): number => useUiStore((s) => s.recentlyFetchedCutoff);

/*
 * Named selectors for use with getState() or useUiStore(selector). Module-level so the
 * function identity is stable.
 */
export const selectIsDialogOpen = (s: UIState, name: DialogName): boolean => {
  const v = s.dialogs[name];
  return v !== false && v !== null;
};
export const selectShareTarget = (s: UIState): SharePayload | null => s.dialogs.share;
export const selectReaderPrefs = (s: UIState): ReaderPrefs => s.readerPrefs;

/*
 * Ordered article ids of the timeline currently on screen. Kept outside the store so that
 * ArticleList can publish them on every render without re-rendering subscribers.
 * Keyboard navigation (J/K, arrows) reads them with getTimelineIds().
 */
let timelineIds: readonly string[] = [];

/** The neighbours the open article had when it left the list (read in the Unread view, for example). */
let leftList: { id: string; above: readonly string[]; below: readonly string[] } | null = null;

export function setTimelineIds(ids: readonly string[]): void {
  const selected = useUiStore.getState().selectedArticleId;
  const before = selected === null ? -1 : timelineIds.indexOf(selected);
  if (selected !== null && before >= 0 && !ids.includes(selected)) {
    leftList = { id: selected, above: timelineIds.slice(0, before).reverse(), below: timelineIds.slice(before + 1) };
  }
  timelineIds = ids;
}

export function getTimelineIds(): readonly string[] {
  return timelineIds;
}

/**
 * Next (+1) or previous (-1) article after `selectedId`. When that article has left the list, the
 * neighbours of its old place count. With nothing selected: the first or the last article.
 * Null when there is nowhere to go.
 */
export function neighbourArticleId(selectedId: string | null, delta: 1 | -1): string | null {
  const current = selectedId === null ? -1 : timelineIds.indexOf(selectedId);
  if (current >= 0) return timelineIds[current + delta] ?? null;
  if (selectedId !== null && leftList?.id === selectedId) {
    const listed = new Set(timelineIds);
    const above = leftList.above.find((id) => listed.has(id));
    const below = leftList.below.find((id) => listed.has(id));
    // Neither side is listed any more: this is another list, so start from its edge.
    if (above !== undefined || below !== undefined) return (delta > 0 ? below : above) ?? null;
  }
  return timelineIds[delta > 0 ? 0 : timelineIds.length - 1] ?? null;
}
