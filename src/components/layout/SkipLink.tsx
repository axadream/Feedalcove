import { ACTIVE_ROW_SELECTOR, TIMELINE_TITLE_ID } from '@/components/timeline/timelineDom';
import { useAppearanceStore } from '@/features/appearance/appearanceStore';
import { useT, t } from '@/i18n/i18n';
import { focusWhenReady } from '@/lib/focus';
import { useUiStore } from '@/store/uiStore';

/** Shows the list if it is hidden and focuses its current article, or its title when it is empty. */
function skipToArticles(): void {
  const ui = useUiStore.getState();
  ui.setMobilePane('timeline');
  ui.setReaderFullscreen(false);
  if (useAppearanceStore.getState().layoutMode === 'reading') ui.setTimelineOverlay(true);
  focusWhenReady(() => document.querySelector<HTMLElement>(ACTIVE_ROW_SELECTOR) ?? document.getElementById(TIMELINE_TITLE_ID));
}

/** First focusable element: jumps past the navigation pane to the timeline. Hidden until focused. */
export function SkipLink() {
  useT();
  return (
    <a
      href="#main"
      onClick={(e) => {
        e.preventDefault();
        skipToArticles();
      }}
      className="focus-ring sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-[var(--z-skip-link)] steel rounded-sm px-3 py-2 text-base font-medium text-text"
    >
      {t('common.skipToArticles')}
    </a>
  );
}
