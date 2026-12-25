import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { GuideHint } from './useGuide';

const STAR = 'M0 -6 L1.8 -2 L6 -1.6 L2.8 1.2 L3.8 5.4 L0 3.2 L-3.8 5.4 L-2.8 1.2 L-6 -1.6 L-1.8 -2 Z';

/** Two lines of text on a card. */
const Lines = () => (
  <g className="fill-text-muted">
    <rect x="30" y="20" width="44" height="4" rx="2" />
    <rect x="30" y="30" width="30" height="4" rx="2" />
  </g>
);

const Card = () => <rect x="20" y="10" width="80" height="36" rx="6" className="fill-card stroke-border-strong" />;

/** A mark moves down a list of feeds and back to the first. */
function FeedsArt() {
  return (
    <>
      <rect x="24" y="5" width="72" height="14" rx="4" className="animate-guide-pick fill-accent/30 stroke-accent" />
      {[12, 28, 44].map((y) => (
        <g key={y} className="fill-silver">
          <circle cx="33" cy={y} r="3" />
          <rect x="42" y={y - 2} width="44" height="4" rx="2" />
        </g>
      ))}
    </>
  );
}

/** An article slides one way, then the other, and shows what is behind it. */
function SwipeArt() {
  return (
    <>
      <rect x="20" y="10" width="40" height="36" rx="6" className="fill-danger" />
      <rect x="60" y="10" width="40" height="36" rx="6" className="fill-warning" />
      <path d="M27 24 h10 M30 24 v-2 h4 v2 M28.5 24 l1 10 h5 l1 -10" className="fill-none stroke-bg" strokeWidth="1.5" />
      <path d={STAR} transform="translate(88 28)" className="fill-bg" />
      <g className="animate-guide-swipe">
        <Card />
        <Lines />
      </g>
    </>
  );
}

/** The mouse moves onto an article and its buttons appear. */
function PointArt() {
  return (
    <>
      <Card />
      <Lines />
      <g className="animate-guide-appear">
        <path d={STAR} transform="translate(80 18)" className="fill-warning" />
        <circle cx="92" cy="18" r="4" className="fill-none stroke-success" strokeWidth="2" />
      </g>
      <path d="M0 0 L0 14 L4 10.5 L7 16 L9.5 14.8 L6.8 9.5 L11 9 Z" className="animate-guide-point fill-text stroke-bg" />
    </>
  );
}

/** The cross of the login icon becomes its check mark. */
function AccountArt() {
  return (
    <g className="fill-none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <g className="stroke-silver">
        <circle cx="52" cy="18" r="8" />
        <path d="M36 46 c0 -10 6 -15 16 -15 s16 5 16 15" />
      </g>
      <path d="M75 20 l10 10 M85 20 l-10 10" className="animate-guide-vanish stroke-danger" />
      <path d="M73 26 l5 5 l10 -11" className="animate-guide-appear stroke-success" />
    </g>
  );
}

/** The picture of a hint. Plays once, under 5 s, and stops on a picture that is clear by itself (WCAG 2.2.2). */
export function GuideArt({ hint, touch }: { hint: GuideHint; touch: boolean }) {
  let art: ReactNode;
  if (hint === 'feeds') art = <FeedsArt />;
  else if (hint === 'account') art = <AccountArt />;
  else art = touch ? <SwipeArt /> : <PointArt />;
  return (
    <svg
      key={hint}
      aria-hidden="true"
      viewBox="0 0 120 56"
      // Swipe sides follow the writing direction, like the real ones; a check mark never turns round.
      className={cn('mx-auto h-16 w-full', hint !== 'account' && 'rtl:-scale-x-100')}
    >
      {art}
    </svg>
  );
}
