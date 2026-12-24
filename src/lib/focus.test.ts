import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { focusWhenReady } from './focus';

let pane: HTMLElement;
let title: HTMLElement;
let other: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<section data-pane="reader"><h1 tabindex="-1">Title</h1><button>Other</button></section>';
  pane = document.querySelector('section')!;
  title = pane.querySelector('h1')!;
  other = pane.querySelector('button')!;
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

/** Makes the title refuse focus for the first `times` tries, like an element in a hidden pane. */
function refuseFocus(times: number) {
  const real = title.focus.bind(title);
  let calls = 0;
  return vi.spyOn(title, 'focus').mockImplementation((options) => {
    if (++calls > times) real(options);
  });
}

describe('focusWhenReady', () => {
  it('focuses at once when it can', () => {
    const focus = refuseFocus(0);
    focusWhenReady(() => title);
    expect(document.activeElement).toBe(title);
    vi.runAllTimers();
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('tries again until the target takes focus', () => {
    const focus = refuseFocus(3);
    focusWhenReady(() => title);
    expect(document.activeElement).toBe(document.body);
    vi.runAllTimers();
    expect(document.activeElement).toBe(title);
    expect(focus).toHaveBeenCalledTimes(4);
  });

  it('leaves focus alone once the user has moved within the pane', () => {
    refuseFocus(1);
    focusWhenReady(() => title);
    other.focus();
    vi.runAllTimers();
    expect(document.activeElement).toBe(other);
  });

  it('gives up after a while', () => {
    const focus = refuseFocus(Infinity);
    focusWhenReady(() => title);
    vi.runAllTimers();
    expect(focus).toHaveBeenCalledTimes(20);
  });

  it('stops when cancelled', () => {
    refuseFocus(1);
    focusWhenReady(() => title)();
    vi.runAllTimers();
    expect(document.activeElement).toBe(document.body);
  });
});
