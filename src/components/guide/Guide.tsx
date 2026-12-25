import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { TIMELINE_LIST_ID, TIMELINE_TITLE_ID } from '@/components/timeline/timelineDom';
import { Button } from '@/components/ui/Button';
import { useIsMobile } from '@/hooks/useIsMobile';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { t, useIsRtl, useT } from '@/i18n/i18n';
import { announce } from '@/lib/announce';
import { cn } from '@/lib/cn';
import { recoverFocus } from '@/lib/focus';
import { keepOnScreen, placeBeside, placeNear, type Point } from '@/lib/placeNear';
import { useUiStore } from '@/store/uiStore';
import { GuideArt } from './GuideArt';
import { useGuide, type GuideHint } from './useGuide';

/** Length of animate-fade-out. */
const FADE_MS = 120;

function hintText(hint: GuideHint, touch: boolean): { title: string; text: string } {
  switch (hint) {
    case 'feeds':
      return { title: t('guide.feedsTitle'), text: t('guide.feedsText') };
    case 'articles':
      return { title: t('guide.articlesTitle'), text: touch ? t('guide.articlesTouch') : t('guide.articlesMouse') };
    case 'account':
      return { title: t('guide.accountTitle'), text: t('guide.accountText') };
  }
}

/** What the hint explains. */
function findAnchor(hint: GuideHint, isMobile: boolean): Element | null {
  const selector = {
    feeds: isMobile ? '[data-guide="feeds-tab"]' : '[data-guide="feeds"]',
    articles: `#${TIMELINE_LIST_ID} > li`,
    account: '[data-account-button]',
  }[hint];
  return document.querySelector(selector);
}

/** Its place, if the user can see it now. */
function visibleBox(el: Element | null): DOMRect | null {
  if (!el || el.closest('[inert]')) return null;
  const rect = el.getBoundingClientRect();
  return rect.bottom > 0 && rect.top < window.innerHeight ? rect : null;
}

/**
 * First-run guide: one small card at a time beside what it explains. Not a dialog: it never takes focus and
 * the app works on behind it. Early in the page, so Tab and a screen reader reach it soon.
 */
export function Guide() {
  useT();
  const { hint, step, total } = useGuide();
  const isMobile = useIsMobile();
  const rtl = useIsRtl();
  const touch = useMediaQuery('(hover: none) and (pointer: coarse)');
  const reducedMotion = usePrefersReducedMotion();
  const titleId = useId();
  const cardRef = useRef<HTMLElement>(null);
  const [pos, setPos] = useState<Point | null>(null);
  const [leaving, setLeaving] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const said = useRef<GuideHint | null>(null);

  const place = useCallback(() => {
    const card = cardRef.current;
    if (!card || hint === null) return;
    const { offsetWidth: w, offsetHeight: h } = card;
    const anchor = visibleBox(findAnchor(hint, isMobile));
    let next: Point;
    // Out of sight, for example the list in the reading layout: the bottom corner.
    if (!anchor) next = keepOnScreen({ top: window.innerHeight, left: rtl ? 0 : window.innerWidth }, w, h);
    else if (hint === 'feeds' && !isMobile) next = placeBeside(anchor, w, h, rtl);
    else next = placeNear(anchor, w, h, rtl ? 'end' : 'start');
    setPos((now) => (now?.top === next.top && now.left === next.left ? now : next));
  }, [hint, isMobile, rtl]);

  // After every render: the text, and so the size, may have changed.
  useLayoutEffect(place);

  useEffect(() => {
    if (hint === null) return;
    // A pane that slides in or a sidebar that folds moves the anchor without a resize.
    const events = ['resize', 'scroll', 'transitionend'] as const;
    for (const name of events) window.addEventListener(name, place, true);
    // The card with larger text, the first article once its picture is there, the list with a new article on top.
    const anchor = findAnchor(hint, isMobile);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    for (const el of [cardRef.current, anchor, anchor?.parentElement]) if (el) observer?.observe(el);
    return () => {
      for (const name of events) window.removeEventListener(name, place, true);
      observer?.disconnect();
    };
  }, [place, hint, isMobile]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const content = hint === null ? null : hintText(hint, touch);
  const count = t('guide.count', { step: step + 1, total });

  // Once per hint, also when the card was hidden behind a dialog for a while.
  const message = content ? `${content.title}. ${content.text} ${count}` : '';
  useEffect(() => {
    if (hint === null || said.current === hint) return;
    said.current = hint;
    announce(message);
  }, [hint, message]);

  if (hint === null || content === null) return null;
  const last = step === total - 1;

  function goTo(next: number | null): void {
    if (leaving) return;
    setLeaving(true);
    timer.current = window.setTimeout(
      () => {
        if (next === null) {
          said.current = null;
          if (cardRef.current?.contains(document.activeElement)) recoverFocus(() => document.getElementById(TIMELINE_TITLE_ID));
        }
        useUiStore.getState().setGuideStep(next);
        setLeaving(false);
      },
      reducedMotion ? 0 : FADE_MS,
    );
  }

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    goTo(null);
  };

  return (
    <section
      ref={cardRef}
      aria-labelledby={titleId}
      data-hint={hint}
      onKeyDown={onKeyDown}
      // The whole card is a large target for the pointer; the button is the way for everybody else.
      onClick={() => goTo(last ? null : step + 1)}
      style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      className={cn(
        'glass-strong fixed z-[var(--z-popover)] flex max-h-[calc(100dvh-16px)] w-[min(18rem,calc(100vw-16px))] cursor-pointer flex-col gap-2 overflow-y-auto rounded-lg p-3',
        leaving ? 'pointer-events-none animate-fade-out' : 'animate-pop-in',
      )}
    >
      <GuideArt hint={hint} touch={touch} />
      <h2 id={titleId} className="text-base font-semibold text-text">
        {content.title}
      </h2>
      <p className="text-sm text-silver">{content.text}</p>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="me-auto text-xs text-text-muted">{count}</span>
        {last ? null : (
          <Button
            key="skip"
            variant="ghost"
            size="sm"
            className="min-h-11 min-w-11"
            onClick={(e) => {
              e.stopPropagation();
              goTo(null);
            }}
          >
            {t('guide.skip')}
          </Button>
        )}
        {/* No handler: its click reaches the card. The same button in every hint, so focus stays on it. */}
        <Button key="next" variant="primary" size="sm" className="min-h-11 min-w-11">
          {last ? t('guide.done') : t('guide.next')}
        </Button>
      </div>
    </section>
  );
}
