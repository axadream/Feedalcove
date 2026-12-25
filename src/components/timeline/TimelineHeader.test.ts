import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useUiStore } from '@/store/uiStore';
import { axeProblems } from '@/test/axe';
import { setUpReactDom } from '@/test/react';
import { TimelineHeader } from './TimelineHeader';

const INITIAL = useUiStore.getState();
let host: HTMLElement;
let root: Root;

beforeAll(() => setUpReactDom());

beforeEach(() => {
  useUiStore.setState(INITIAL, true);
  host = document.body.appendChild(document.createElement('main'));
  root = createRoot(host);
  act(() => root.render(createElement(TimelineHeader, { view: { type: 'all' }, title: 'All', unreadCount: 3 })));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

const press = (key: string) =>
  act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));

describe('TimelineHeader', () => {
  it('chooses the filter with the arrow keys, like any radio group', () => {
    const [all, unread] = host.querySelectorAll<HTMLButtonElement>('[role="radio"]');
    act(() => all.focus());
    press('ArrowRight');
    expect(document.activeElement).toBe(unread);
    expect(unread.getAttribute('aria-checked')).toBe('true');
    expect(useUiStore.getState().timelineFilter).toBe('unread');
  });

  it('offers the sort order as a choice that says which one is on', () => {
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Sort"]')!.click());
    const items = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    expect(items.map((i) => i.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(items[0].querySelectorAll('svg')).toHaveLength(2);
    // Arrow keys still move between them.
    act(() => items[0].focus());
    press('ArrowDown');
    expect(document.activeElement).toBe(items[1]);
  });

  it('has no problem that axe can find', async () => {
    expect(await axeProblems(host)).toEqual([]);
  });
});
