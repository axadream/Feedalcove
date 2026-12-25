/** Smallest distance to the edge of the screen. */
const MARGIN = 8;
const GAP = 6;

export interface Point {
  top: number;
  left: number;
}

type Box = Pick<DOMRect, 'top' | 'left' | 'right' | 'bottom'>;

/** Keeps a box of the given size on screen. */
export function keepOnScreen({ top, left }: Point, width: number, height: number): Point {
  return {
    top: Math.min(Math.max(top, MARGIN), Math.max(MARGIN, window.innerHeight - height - MARGIN)),
    left: Math.min(Math.max(left, MARGIN), Math.max(MARGIN, window.innerWidth - width - MARGIN)),
  };
}

/** Where a floating box goes: below the anchor, or above it when there is more room, never off screen. */
export function placeNear(anchor: Box, width: number, height: number, align: 'start' | 'end' = 'start'): Point {
  const spaceBelow = window.innerHeight - anchor.bottom - GAP - MARGIN;
  const spaceAbove = anchor.top - GAP - MARGIN;
  const above = height > spaceBelow && spaceAbove > spaceBelow;
  return keepOnScreen(
    { top: above ? anchor.top - GAP - height : anchor.bottom + GAP, left: align === 'end' ? anchor.right - width : anchor.left },
    width,
    height,
  );
}

/** Beside a tall anchor such as the sidebar: right of it, or left of it when the page reads from right to left. */
export function placeBeside(anchor: Box, width: number, height: number, rtl: boolean): Point {
  return keepOnScreen({ top: anchor.top, left: rtl ? anchor.left - GAP - width : anchor.right + GAP }, width, height);
}
