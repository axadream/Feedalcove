import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshAll } from '@/features/sync/refreshAll';
import { useUiStore } from '@/store/uiStore';
import { axeProblems } from '@/test/axe';
import { press, setUpReactDom } from '@/test/react';
import { TimelineHeader } from './TimelineHeader';

vi.mock('@/features/sync/refreshAll', () => ({ refreshAll: vi.fn(async () => undefined) }));

const INITIAL = useUiStore.getState();
let host: HTMLElement;
let root: Root;
let mobile = false;

beforeAll(() => setUpReactDom(() => mobile));

const render = () =>
  act(() => root.render(createElement(TimelineHeader, { view: { type: 'all' }, title: 'All', unreadCount: 3 })));
const inBar = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

beforeEach(() => {
  useUiStore.setState(INITIAL, true);
  host = document.body.appendChild(document.createElement('main'));
  root = createRoot(host);
  render();
});

afterEach(() => {
  mobile = false;
  vi.mocked(refreshAll).mockClear();
  act(() => root.unmount());
  document.body.innerHTML = '';
});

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

  it('keeps refresh in the bar on wider screens, where the sidebar has the login icon', () => {
    expect(inBar('Refresh')).not.toBeNull();
    expect(host.querySelector('[data-account-button]')).toBeNull();
    act(() => inBar('More timeline actions')!.click());
    expect(document.querySelector('[role="menu"]')?.textContent).not.toContain('Refresh');
  });

  it('has the login icon on phones, and refresh in the menu', async () => {
    act(() => root.unmount());
    root = createRoot(host);
    mobile = true;
    render();
    expect(host.querySelector('[data-account-button]')).not.toBeNull();
    expect(inBar('Refresh')).toBeNull();
    const refresh = () => document.querySelector<HTMLButtonElement>('[role="menu"] [role="menuitem"]')!;
    act(() => inBar('More timeline actions')!.click());
    expect(refresh().textContent).toBe('Refresh');
    act(() => useUiStore.getState().setSyncing(true));
    expect(refresh().disabled).toBe(true);
    act(() => useUiStore.getState().setSyncing(false));
    act(() => refresh().click());
    expect(refreshAll).toHaveBeenCalledOnce();
    // Closed at once; it leaves the page when it has faded out.
    expect(document.querySelector('[role="menu"]')?.getAttribute('data-state')).toBe('closed');
    expect(await axeProblems(host)).toEqual([]);
  });

  it('has no problem that axe can find', async () => {
    expect(await axeProblems(host)).toEqual([]);
  });
});
