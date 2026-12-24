import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { offerUpdate, scheduleUpdateChecks } from '@/components/layout/updateChecks';
import { t } from '@/i18n/i18n';
import { toast } from '@/lib/toast';

/**
 * Service worker lifecycle UI (registerType 'prompt'). Renders nothing itself:
 * a sticky toast offers "Reload" when a new build is waiting, and a short toast
 * confirms the offline shell is ready. A dismissed offer returns the next time the
 * app becomes visible. Mount once, inside AppShell.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh],
    offlineReady: [offlineReady, setOfflineReady],
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (registration) scheduleUpdateChecks(registration, offerUpdate);
    },
  });

  useEffect(() => {
    if (needRefresh) offerUpdate();
  }, [needRefresh]);

  useEffect(() => {
    if (!offlineReady) return;
    toast.success(t('update.offlineReady'), { duration: 4000 });
    setOfflineReady(false);
  }, [offlineReady, setOfflineReady]);

  return null;
}
