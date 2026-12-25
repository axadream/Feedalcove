import { useEffect, useRef } from 'react';
import { db } from '@/db/db';
import { getSetting, setSetting } from '@/features/settings/settings';
import { useIsMobile } from '@/hooks/useIsMobile';
import { useLive } from '@/hooks/useLive';
import { useGuideStep, useMobilePane, useReaderFullscreen } from '@/store/selectors';
import { useUiStore } from '@/store/uiStore';

export type GuideHint = 'feeds' | 'articles' | 'account';

/** So the articles are seen first. */
const START_DELAY_MS = 1000;

export interface GuideState {
  /** The hint to show now; null when the guide is not running or something else is in front. */
  hint: GuideHint | null;
  step: number;
  total: number;
}

/** "Show guide again": from the first hint, on the article list. */
export function restartGuide(): void {
  const ui = useUiStore.getState();
  ui.closeDialog('settings');
  ui.setReaderFullscreen(false);
  ui.setMobilePane('timeline');
  ui.setGuideStep(0);
}

/** Decides when the first-run guide starts and which hint it shows. */
export function useGuide(): GuideState {
  const isMobile = useIsMobile();
  const pane = useMobilePane();
  const fullscreen = useReaderFullscreen();
  const dialogOpen = useUiStore((s) => Object.values(s.dialogs).some(Boolean));
  const step = useGuideStep();
  // Undefined while loading: too early to start.
  const seen = useLive(() => getSetting('onboardingDone'));
  const provider = useLive(() => getSetting('accountProvider'));
  const hasArticles = useLive(async () => (await db.articles.limit(1).count()) > 0, [], false);

  const listShowing = !dialogOpen && !fullscreen && (!isMobile || pane === 'timeline');
  const started = useRef(false);
  const due = seen === false && provider !== undefined && hasArticles && listShowing && step === null;

  useEffect(() => {
    if (!due || started.current) return;
    const timer = window.setTimeout(() => {
      started.current = true;
      useUiStore.getState().setGuideStep(0);
      // Now, not at the end: it must not come back after a reload half way.
      setSetting('onboardingDone', true).catch(() => undefined);
    }, START_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [due]);

  const hints: GuideHint[] = provider === '' ? ['feeds', 'articles', 'account'] : ['feeds', 'articles'];

  // The user signed in while the hint about it was next.
  const past = provider !== undefined && step !== null && step >= hints.length;
  useEffect(() => {
    if (past) useUiStore.getState().setGuideStep(null);
  }, [past]);

  const hint = step === null || provider === undefined || !listShowing ? null : (hints[step] ?? null);
  return { hint, step: step ?? 0, total: hints.length };
}
