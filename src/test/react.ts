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

/** Lets database reads and the renders they cause happen until the check passes. */
export const eventually = (check: () => void) =>
  vi.waitFor(async () => {
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    check();
  });
