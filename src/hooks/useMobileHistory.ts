import { useEffect } from 'react';
import { useIsMobile } from '@/hooks/useIsMobile';
import { useUiStore } from '@/store/uiStore';
import type { MobilePane } from '@/store/types';

interface PaneHistoryState {
  ohPane?: MobilePane;
  /** Pane of the entry before this one. Missing on the first entry of the app. */
  ohFrom?: MobilePane;
}

function isPane(value: unknown): value is MobilePane {
  return value === 'nav' || value === 'timeline' || value === 'reader';
}

function push(pane: MobilePane, from: MobilePane): void {
  const entry: PaneHistoryState = { ohPane: pane, ohFrom: from };
  window.history.pushState(entry, '');
}

/**
 * Mobile only: a pane move pushes a history entry, so the browser back button steps back one pane instead
 * of leaving the app. A move to the pane the user came from (the app's own Back) goes back in history, so
 * the browser back button does not return to what was just closed. Desktop is unaffected.
 */
export function useMobileHistory(): void {
  const isMobile = useIsMobile();

  useEffect(() => {
    if (!isMobile) return;

    let restoring = false;
    /** history.back() was called and its popstate has not arrived yet. */
    let goingBack = false;
    const initial: PaneHistoryState = { ohPane: useUiStore.getState().mobilePane };
    window.history.replaceState(initial, '');

    const unsubscribe = useUiStore.subscribe(
      (s) => s.mobilePane,
      (pane, previous) => {
        if (restoring || goingBack || pane === previous) return;
        // Opening an article is always a step forward, even when the reader was also the pane before this one.
        if (pane !== 'reader' && (window.history.state as PaneHistoryState | null)?.ohFrom === pane) {
          goingBack = true;
          window.history.back();
        } else push(pane, previous);
      },
    );

    const onPop = (event: PopStateEvent) => {
      const state = event.state as PaneHistoryState | null;
      const pane: MobilePane = state && isPane(state.ohPane) ? state.ohPane : 'timeline';
      if (goingBack) {
        goingBack = false;
        // The user may have moved on before the browser was done.
        const current = useUiStore.getState().mobilePane;
        if (current !== pane) push(current, pane);
        return;
      }
      restoring = true;
      useUiStore.getState().setMobilePane(pane);
      restoring = false;
    };
    window.addEventListener('popstate', onPop);

    return () => {
      unsubscribe();
      window.removeEventListener('popstate', onPop);
    };
  }, [isMobile]);
}
