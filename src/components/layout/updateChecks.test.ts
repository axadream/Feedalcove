import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastRegion } from '@/components/ui/Toast';
import { applyUpdate, checkForUpdate, checkForUpdateAndReport, offerUpdate, scheduleUpdateChecks } from './updateChecks';

function setVisibility(state: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  document.dispatchEvent(new Event('visibilitychange'));
}

class FakeWorker extends EventTarget {
  state: ServiceWorkerState = 'installing';
  postMessage = vi.fn();
  become(state: ServiceWorkerState) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

interface FakeRegistration {
  active: FakeWorker | null;
  waiting: FakeWorker | null;
  installing: FakeWorker | null;
  update: ReturnType<typeof vi.fn<() => Promise<void>>>;
}

/** Installs a fake navigator.serviceWorker; jsdom has none. */
function stubServiceWorker(registration: FakeRegistration | undefined): EventTarget {
  const container = Object.assign(new EventTarget(), { getRegistration: () => Promise.resolve(registration) });
  Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true });
  return container;
}

function fakeRegistration(): FakeRegistration {
  return { active: new FakeWorker(), waiting: null, installing: null, update: vi.fn<() => Promise<void>>().mockResolvedValue(undefined) };
}

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('scheduleUpdateChecks', () => {
  const update = vi.fn<() => Promise<void>>();
  const onWaiting = vi.fn();
  let registration: { update: typeof update; waiting: ServiceWorker | null };
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    // Rejects as it does offline; an unhandled rejection would fail the run.
    update.mockReset().mockRejectedValue(new TypeError('Failed to fetch'));
    onWaiting.mockReset();
    registration = { update, waiting: null };
    stop = scheduleUpdateChecks(registration, onWaiting);
  });

  afterEach(() => stop());

  it('checks when the app becomes visible, not when it is hidden', () => {
    setVisibility('hidden');
    expect(update).not.toHaveBeenCalled();
    setVisibility('visible');
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('checks when the app comes back online and every hour', () => {
    window.dispatchEvent(new Event('online'));
    expect(update).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('reports a waiting build each time the app becomes visible, and only then', () => {
    setVisibility('visible');
    expect(onWaiting).not.toHaveBeenCalled();
    registration.waiting = new FakeWorker() as unknown as ServiceWorker;
    setVisibility('hidden');
    expect(onWaiting).not.toHaveBeenCalled();
    setVisibility('visible');
    setVisibility('visible');
    expect(onWaiting).toHaveBeenCalledTimes(2);
  });

  it('stops checking after cleanup', () => {
    stop();
    window.dispatchEvent(new Event('online'));
    setVisibility('visible');
    vi.advanceTimersByTime(60 * 60 * 1000);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('checkForUpdate', () => {
  it('is current when the check finds nothing new', async () => {
    const reg = fakeRegistration();
    stubServiceWorker(reg);
    expect(await checkForUpdate()).toBe('current');
    expect(reg.update).toHaveBeenCalledTimes(1);
  });

  it('waits for a new build to finish installing before it is ready', async () => {
    const reg = fakeRegistration();
    const worker = new FakeWorker();
    reg.update.mockImplementation(async () => {
      reg.installing = worker;
    });
    stubServiceWorker(reg);
    const settled = vi.fn();
    const result = checkForUpdate();
    void result.then(settled);
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).not.toHaveBeenCalled();

    reg.installing = null;
    reg.waiting = worker;
    worker.become('installed');
    expect(await result).toBe('ready');
  });

  it('does not report the first install as an update', async () => {
    const reg = fakeRegistration();
    const worker = new FakeWorker();
    reg.active = null;
    reg.installing = worker;
    stubServiceWorker(reg);
    const result = checkForUpdate();
    await new Promise((r) => setTimeout(r, 0));
    reg.installing = null;
    reg.waiting = worker;
    worker.become('installed');
    expect(await result).toBe('current');
  });

  it('fails when the new build is discarded during install', async () => {
    const reg = fakeRegistration();
    const worker = new FakeWorker();
    reg.installing = worker;
    stubServiceWorker(reg);
    const result = checkForUpdate();
    await new Promise((r) => setTimeout(r, 0));
    worker.become('redundant');
    expect(await result).toBe('failed');
  });

  it('is ready offline when a build is already waiting', async () => {
    const reg = fakeRegistration();
    reg.waiting = new FakeWorker();
    stubServiceWorker(reg);
    setOnline(false);
    expect(await checkForUpdate()).toBe('ready');
    expect(reg.update).not.toHaveBeenCalled();
  });

  it('tells offline from a failed check', async () => {
    const reg = fakeRegistration();
    reg.update.mockRejectedValue(new TypeError('Failed to fetch'));
    stubServiceWorker(reg);
    expect(await checkForUpdate()).toBe('failed');
    setOnline(false);
    expect(await checkForUpdate()).toBe('offline');
  });

  it('fails without a registration or service worker support', async () => {
    expect(await checkForUpdate()).toBe('failed');
    stubServiceWorker(undefined);
    expect(await checkForUpdate()).toBe('failed');
  });
});

describe('applyUpdate', () => {
  it('activates the waiting build and reloads once it takes control', async () => {
    const reg = fakeRegistration();
    const worker = new FakeWorker();
    reg.waiting = worker;
    const container = stubServiceWorker(reg);
    const reload = vi.fn();
    await applyUpdate(reload);
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).not.toHaveBeenCalled();
    container.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('just reloads when another tab already activated the build', async () => {
    stubServiceWorker(fakeRegistration());
    const reload = vi.fn();
    await applyUpdate(reload);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe('update toasts', () => {
  let host: HTMLDivElement;
  let root: Root;

  const count = (text: string) => (host.textContent ?? '').split(text).length - 1;
  const dismissAll = () =>
    act(() => {
      host.querySelectorAll<HTMLButtonElement>('button[aria-label="Dismiss"]').forEach((b) => b.click());
      vi.advanceTimersByTime(200);
    });

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers();
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    act(() => root.render(createElement(ToastRegion)));
  });

  afterEach(() => {
    dismissAll();
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('shows one offer at a time and offers again after a dismissal', () => {
    act(() => {
      offerUpdate();
      offerUpdate();
    });
    expect(count('Update available')).toBe(1);
    dismissAll();
    expect(count('Update available')).toBe(0);
    act(() => offerUpdate());
    expect(count('Update available')).toBe(1);
  });

  it('replaces an offer already on screen when the user checks by hand', async () => {
    const reg = fakeRegistration();
    reg.waiting = new FakeWorker();
    stubServiceWorker(reg);
    act(() => offerUpdate());
    const before = host.querySelector('[role="status"] > div');
    await act(async () => {
      await checkForUpdateAndReport();
      vi.advanceTimersByTime(200);
    });
    expect(count('Update available')).toBe(1);
    expect(host.querySelector('[role="status"] > div')).not.toBe(before);
  });

  it('reports up to date, offline and failed', async () => {
    const reg = fakeRegistration();
    stubServiceWorker(reg);
    await act(() => checkForUpdateAndReport());
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Feedalcove is up to date');
    reg.update.mockRejectedValue(new TypeError('Failed to fetch'));
    await act(() => checkForUpdateAndReport());
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not check for updates');
    setOnline(false);
    await act(() => checkForUpdateAndReport());
    expect(host.querySelector('[role="status"]')?.textContent).toContain("You're offline");
  });
});
