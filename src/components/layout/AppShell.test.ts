import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAYOUT_MODES } from '@/features/appearance/appearance';
import { useAppearanceStore } from '@/features/appearance/appearanceStore';
import { useUiStore } from '@/store/uiStore';
import { setUpReactDom } from '@/test/react';
import { AppShell } from './AppShell';

// These start network or service worker work and take no part in the layout.
vi.mock('@/components/layout/UpdatePrompt', () => ({ UpdatePrompt: () => null }));
vi.mock('@/features/sync/scheduler', async (original) => ({ ...(await original<object>()), useSyncScheduler() {} }));
vi.mock('@/features/cloudSync/useCloudSync', () => ({ useCloudSync() {} }));

const INITIAL_UI = useUiStore.getState();
const INITIAL_APPEARANCE = useAppearanceStore.getState();
let mobile = false;
let root: Root;

const pane = (name: string) => document.querySelector(`[data-pane="${name}"]`)!;
const render = () => act(() => root.render(createElement(AppShell)));

beforeAll(() => setUpReactDom(() => mobile));

beforeEach(() => {
  mobile = false;
  useUiStore.setState(INITIAL_UI, true);
  useAppearanceStore.setState(INITIAL_APPEARANCE, true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
});

// jsdom has no layout, so these check the placement class, not the width.
describe('AppShell grid', () => {
  it.each(LAYOUT_MODES)('keeps the reader in the third column in the %s layout', (layoutMode) => {
    useAppearanceStore.setState({ layoutMode });
    render();
    expect(pane('reader').classList).toContain('col-start-3');
    act(() => useUiStore.getState().setReaderFullscreen(true));
    expect(pane('reader').classList).toContain('col-start-3');
  });

  it('takes the timeline out of the grid in the reading layout', () => {
    useAppearanceStore.setState({ layoutMode: 'reading' });
    render();
    expect(pane('timeline').classList).toContain('absolute');
  });

  it('stacks the panes on a phone, without a column', () => {
    mobile = true;
    useAppearanceStore.setState({ layoutMode: 'reading' });
    render();
    expect(pane('reader').classList).toContain('absolute');
    expect(pane('reader').classList).not.toContain('col-start-3');
  });
});
