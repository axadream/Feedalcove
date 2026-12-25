import { act } from 'react';
import { vi } from 'vitest';

/** Prepares jsdom for React tests: turns on act() and answers media queries. Call it in beforeAll. */
export function setUpReactDom(isMobile: () => boolean = () => false): void {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  window.matchMedia = (query: string) =>
    ({
      matches: isMobile() && query.includes('max-width'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as MediaQueryList;
}

/** Presses a key on the element, by default the focused one. Returns the event, to see whether it was handled. */
export function press(key: string, target: Element = document.activeElement ?? document.body): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => void target.dispatchEvent(event));
  return event;
}

/** Lets database reads and the renders they cause happen until the check passes. */
export const eventually = (check: () => void) =>
  vi.waitFor(async () => {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    check();
  });
