import { useEffect, useRef, type CSSProperties } from 'react';
import { ACTIVE_ROW_SELECTOR, openArticleRow, TIMELINE_TITLE_ID } from '@/components/timeline/timelineDom';
import { Guide } from '@/components/guide/Guide';
import { ReaderPane } from '@/components/reader/ReaderPane';
import { TimelinePane } from '@/components/timeline/TimelinePane';
import { ActivityBar } from '@/components/layout/ActivityBar';
import { BottomNav } from '@/components/layout/BottomNav';
import { SkipLink } from '@/components/layout/SkipLink';
import { UpdatePrompt } from '@/components/layout/UpdatePrompt';
import { currentNavItem, NavPane, TABLET_QUERY, useNavRail } from '@/components/nav/NavPane';
import { AppDialogs } from '@/components/dialogs/AppDialogs';
import { ShareSheet } from '@/components/sharing/ShareSheet';
import { Announcer } from '@/components/ui/LiveStatus';
import { ToastRegion } from '@/components/ui/Toast';
import { db } from '@/db/db';
import { useAppearanceSync } from '@/features/appearance/useAppearanceSync';
import { useAppearanceStore } from '@/features/appearance/appearanceStore';
import { OPEN_ARTICLE_EVENT } from '@/features/sync/protocol';
import { useCloudSync } from '@/features/cloudSync/useCloudSync';
import { useSyncScheduler } from '@/features/sync/scheduler';
import { useServiceWorkerBridge } from '@/features/sync/swBridge';
import { useAppBadge } from '@/hooks/useAppBadge';
import { useBootUrl } from '@/hooks/useBootUrl';
import { useIsMobile } from '@/hooks/useIsMobile';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useLaunchParams } from '@/hooks/useLaunchParams';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useMobileHistory } from '@/hooks/useMobileHistory';
import { useStoragePersistence } from '@/features/system/storage';
import { t, useT } from '@/i18n/i18n';
import { cn } from '@/lib/cn';
import { focusWhenReady } from '@/lib/focus';
import { toast } from '@/lib/toast';
import { useMobilePane, useReaderFullscreen, useTimelineOverlay } from '@/store/selectors';
import { useUiStore } from '@/store/uiStore';
import type { MobilePane } from '@/store/types';

type PaneState = 'active' | 'left' | 'right';

const PANE_ORDER: readonly MobilePane[] = ['nav', 'timeline', 'reader'];

/** Mobile stack position of a pane relative to the active one (DESIGN 4.3). */
function paneState(pane: MobilePane, active: MobilePane): PaneState {
  const i = PANE_ORDER.indexOf(pane);
  const a = PANE_ORDER.indexOf(active);
  if (i === a) return 'active';
  return i < a ? 'left' : 'right';
}

/*
 * A pane becomes visible at once when it enters and hidden only when its exit ends. Animating
 * `visibility` on the way in would keep it hidden until the first animation frame, and focus() on
 * anything inside a hidden pane is ignored.
 */
const ENTER_TRANSITION = 'visible transition-[transform,opacity]';
const EXIT_TRANSITION = 'invisible transition-[transform,opacity,visibility]';

/* Earlier panes leave towards the start edge, later ones enter from the end edge (mirrored in RTL). */
const PANE_STATE_CLASS: Record<PaneState, string> = {
  active: `z-[var(--z-pane)] translate-x-0 opacity-100 pointer-events-auto ${ENTER_TRANSITION}`,
  left: `-translate-x-[30%] rtl:translate-x-[30%] opacity-0 pointer-events-none ${EXIT_TRANSITION}`,
  right: `translate-x-full rtl:-translate-x-full opacity-0 pointer-events-none ${EXIT_TRANSITION}`,
};

/** Mobile-only absolute stacking classes for a pane; desktop panes lay out in the grid instead. */
function mobilePaneClass(state: PaneState, fullscreen: boolean): string {
  return cn(
    'absolute inset-x-0 top-0 min-h-0',
    fullscreen ? 'bottom-0' : 'bottom-[calc(var(--bottom-nav-h)+env(safe-area-inset-bottom))]',
    PANE_STATE_CLASS[state],
    'duration-[var(--duration-slow)] ease-standard will-change-transform motion-reduce:transition-none',
  );
}

/** Reading layout: the timeline is a slide-over on the start edge of the reader. */
function readingOverlayClass(open: boolean): string {
  return cn(
    'absolute inset-y-0 start-[var(--nav-w-collapsed)] z-[var(--z-pane)] w-[min(var(--timeline-w),calc(100%-var(--nav-w-collapsed)))] shadow-[var(--shadow-3)]',
    open
      ? `translate-x-0 opacity-100 pointer-events-auto ${ENTER_TRANSITION}`
      : `ltr:-translate-x-full rtl:translate-x-full opacity-0 pointer-events-none ${EXIT_TRANSITION}`,
    'duration-[var(--duration-slow)] ease-standard motion-reduce:transition-none',
  );
}

/**
 * Root layout. Desktop and tablet: a 3-column grid (nav 260 px or 64 px rail, timeline 380/340/420 px,
 * reader 1fr). Mobile: a single-pane stack driven by `mobilePane`. Reader fullscreen collapses the
 * nav and timeline columns and makes them inert. The reading layout keeps the rail, drops the timeline
 * column and shows the timeline as a slide-over. `main` uses display: contents so the grid still applies.
 */
export function AppShell() {
  useT(); // re-render the shell when the language changes
  useAppearanceSync();
  useSyncScheduler();
  useCloudSync();
  useServiceWorkerBridge();
  useBootUrl();
  useLaunchParams();
  useMobileHistory();
  useKeyboardShortcuts();
  useAppBadge();
  useStoragePersistence();

  // Notification clicks (relayed by the service worker) open the article in the reader.
  useEffect(() => {
    const onOpenArticle = (event: Event) => {
      const articleId = (event as CustomEvent<{ articleId?: unknown }>).detail?.articleId;
      if (typeof articleId !== 'string') return;
      db.articles.get(articleId).then(
        (article) => {
          if (article) useUiStore.getState().selectArticle(article.id, { openOnMobile: true });
          else toast.error(t('article.noLonger'));
        },
        () => toast.error(t('article.openFailed')),
      );
    };
    window.addEventListener(OPEN_ARTICLE_EVENT, onOpenArticle);
    return () => window.removeEventListener(OPEN_ARTICLE_EVENT, onOpenArticle);
  }, []);

  const isMobile = useIsMobile();
  const tablet = useMediaQuery(TABLET_QUERY);
  const wide = useMediaQuery('(min-width: 1440px)');
  const rail = useNavRail();
  const fullscreen = useReaderFullscreen();
  const mobilePane = useMobilePane();
  const layoutMode = useAppearanceStore((s) => s.layoutMode);
  const overlayOpen = useTimelineOverlay();

  const reading = !isMobile && layoutMode === 'reading' && !fullscreen;
  const navState: PaneState = isMobile ? paneState('nav', mobilePane) : 'active';
  const timelineState: PaneState = isMobile ? paneState('timeline', mobilePane) : 'active';
  const readerState: PaneState = isMobile ? paneState('reader', mobilePane) : 'active';

  // The slide-over takes focus when it opens, so the arrow keys work straight away.
  useEffect(() => {
    if (!reading || !overlayOpen) return;
    return focusWhenReady(() => document.querySelector<HTMLElement>(ACTIVE_ROW_SELECTOR));
  }, [reading, overlayOpen]);

  // Mobile: the pane that leaves turns inert and would drop focus, so focus goes along. Closing the reader
  // returns to the article that was open, choosing a feed to the name of the list, and going back to the
  // feeds to the one that is showing. The reader focuses its own title.
  const previousPane = useRef(mobilePane);
  useEffect(() => {
    const from = previousPane.current;
    previousPane.current = mobilePane;
    if (!isMobile || from === mobilePane || mobilePane === 'reader') return;
    // Something in the pane asked for focus first (the search field).
    if (document.activeElement?.closest(`[data-pane="${mobilePane}"]`)) return;
    const target =
      mobilePane === 'nav' ? currentNavItem : from === 'reader' ? openArticleRow : () => document.getElementById(TIMELINE_TITLE_ID);
    // The pane kept its scroll position and is still sliding in.
    return focusWhenReady(target, { preventScroll: true });
  }, [isMobile, mobilePane]);

  const navWidth = fullscreen ? 0 : rail ? 64 : 260;
  const timelineWidth = fullscreen || reading ? 0 : tablet ? 340 : wide ? 420 : 380;
  const gridStyle: CSSProperties | undefined = isMobile
    ? undefined
    : { gridTemplateColumns: `${navWidth}px ${timelineWidth}px minmax(0,1fr)` };

  const navInert = (isMobile && navState !== 'active') || fullscreen;
  const timelineHidden = fullscreen || (reading && !overlayOpen);
  const timelineInert = (isMobile && timelineState !== 'active') || timelineHidden;
  const readerInert = isMobile && readerState !== 'active';

  let timelineClass: string | undefined;
  if (isMobile) timelineClass = mobilePaneClass(timelineState, fullscreen);
  else if (reading) timelineClass = readingOverlayClass(overlayOpen);

  return (
    <>
      <SkipLink />
      <Guide />
      <div
        className={cn(
          'wco-shell relative h-dvh overflow-hidden bg-bg',
          !isMobile &&
            'grid grid-rows-[minmax(0,1fr)] transition-[grid-template-columns] duration-[var(--duration-slow)] ease-standard motion-reduce:transition-none',
        )}
        style={gridStyle}
      >
        <NavPane
          className={isMobile ? mobilePaneClass(navState, fullscreen) : undefined}
          data-state={navState}
          inert={navInert || undefined}
        />
        <main id="main" className="contents">
          <TimelinePane
            className={timelineClass}
            data-state={timelineState}
            data-layout={reading ? 'overlay' : undefined}
            inert={timelineInert || undefined}
          />
          <ReaderPane
            // Explicit column: the reading layout takes the timeline out of the grid, and the reader would move into its 0 px column.
            className={isMobile ? mobilePaneClass(readerState, fullscreen) : 'col-start-3'}
            data-state={readerState}
            inert={readerInert || undefined}
          />
        </main>
      </div>
      {/* Window Controls Overlay drag strip (installed desktop app only; hidden everywhere else, see theme.css). */}
      <div aria-hidden="true" className="wco-titlebar" />

      <BottomNav />
      <ShareSheet />
      <AppDialogs />
      <ActivityBar />
      <ToastRegion />
      <Announcer />
      <UpdatePrompt />
    </>
  );
}
