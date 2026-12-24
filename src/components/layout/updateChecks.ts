import { t } from '@/i18n/i18n';
import type { PageToSw } from '@/features/sync/protocol';
import { toast } from '@/lib/toast';

const UPDATE_CHECK_MS = 60 * 60 * 1000;

export type UpdateCheckResult = 'ready' | 'current' | 'offline' | 'failed';

/**
 * Ask the browser to look for a new service worker hourly, when the app becomes visible
 * again and when it comes back online. A new build only waits; nothing reloads here.
 * `onWaiting` runs each time the app becomes visible while a new build is still waiting.
 * Returns a cleanup function.
 */
export function scheduleUpdateChecks(
  registration: { update(): Promise<unknown>; readonly waiting: ServiceWorker | null },
  onWaiting: () => void,
): () => void {
  const check = () => {
    // Offline the request rejects; the next trigger tries again.
    registration.update().catch(() => {});
  };
  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible') return;
    if (registration.waiting) onWaiting();
    check();
  };

  const timer = window.setInterval(check, UPDATE_CHECK_MS);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('online', check);

  return () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('online', check);
  };
}

async function currentRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  // Missing on insecure origins and in some private windows.
  if (!('serviceWorker' in navigator)) return undefined;
  return navigator.serviceWorker.getRegistration();
}

/** Resolves once the worker has finished installing, or has been discarded. */
function installSettled(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve) => {
    const onStateChange = () => {
      if (worker.state === 'installing') return;
      worker.removeEventListener('statechange', onStateChange);
      resolve();
    };
    worker.addEventListener('statechange', onStateChange);
    onStateChange();
  });
}

/** A first install also passes through `waiting`, but only an update has an active worker beside it. */
const hasUpdate = (registration: ServiceWorkerRegistration): boolean => Boolean(registration.waiting && registration.active);

const failure = (): UpdateCheckResult => (navigator.onLine ? 'failed' : 'offline');

/** Look for a new build now. `ready` means it is downloaded and waiting for a reload. */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  try {
    const registration = await currentRegistration();
    // A build that is already downloaded can be applied without a connection.
    if (registration && hasUpdate(registration)) return 'ready';
    if (!navigator.onLine) return 'offline';
    if (!registration) return 'failed';

    await registration.update();
    const installing = registration.installing;
    if (installing) {
      await installSettled(installing);
      // The download broke off or the new build is faulty: the old one keeps running.
      if (installing.state === 'redundant') return failure();
    }
    return hasUpdate(registration) ? 'ready' : 'current';
  } catch {
    return failure();
  }
}

/** Activate the waiting build and reload once it controls the page. */
export async function applyUpdate(reload: () => void = () => window.location.reload()): Promise<void> {
  const waiting = (await currentRegistration())?.waiting;
  if (!waiting) {
    // Another tab already activated it.
    reload();
    return;
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => reload(), { once: true });
  waiting.postMessage({ type: 'SKIP_WAITING' } satisfies PageToSw);
}

let offerId: string | null = null;

/** Sticky toast offering to reload into the new build. Does nothing while one is already on screen. */
export function offerUpdate(): void {
  if (offerId && toast.isShowing(offerId)) return;
  offerId = toast.info(t('update.available'), {
    description: t('update.availableDesc'),
    duration: 0,
    action: { label: t('update.reload'), onClick: () => void applyUpdate() },
  });
}

/** "Check for updates" in Settings: check, then report the result in a toast. */
export async function checkForUpdateAndReport(): Promise<void> {
  // Take down an earlier offer, so the result is a new toast and is announced.
  if (offerId) toast.dismiss(offerId);
  switch (await checkForUpdate()) {
    case 'ready':
      offerUpdate();
      break;
    case 'current':
      toast.success(t('update.current'), { description: t('settings.version', { version: __APP_VERSION__ }) });
      break;
    case 'offline':
      toast.warning(t('diag.offlineTitle'), { description: t('update.offlineDesc') });
      break;
    case 'failed':
      toast.error(t('update.failed'), { description: t('update.failedDesc') });
      break;
  }
}
