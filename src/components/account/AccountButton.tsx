import { Loader2, TriangleAlert, UserRound, UserRoundCheck, UserRoundX } from 'lucide-react';
import { IconButton, type IconButtonProps } from '@/components/ui/IconButton';
import { PROVIDER_NAME } from '@/features/account/accountSession';
import { getSetting } from '@/features/settings/settings';
import { useLive } from '@/hooks/useLive';
import { t, useT } from '@/i18n/i18n';
import { useCloudSyncing } from '@/store/selectors';
import { useUiStore } from '@/store/uiStore';

const openAccount = (signIn: boolean) => useUiStore.getState().openDialog('settings', { section: 'account', signIn });

/** Another shape for each state, so the colour is never the only sign. */
function useLook(): Pick<IconButtonProps, 'icon' | 'label' | 'className'> & { signedOut?: boolean } {
  const provider = useLive(() => getSetting('accountProvider'));
  const failed = useLive(async () => {
    const states = await Promise.all([getSetting('feedSync'), getSetting('linkSync')]);
    return states.some((state) => Boolean(state?.problem));
  });
  const syncing = useCloudSyncing();

  // Undefined while loading: too early to say who is signed in.
  if (provider === undefined || failed === undefined) return { icon: UserRound, label: t('account.title') };
  if (provider === '') {
    return { icon: UserRoundX, label: t('account.icon.signedOut'), className: 'text-danger hover:text-danger', signedOut: true };
  }
  const green = 'text-success hover:text-success';
  if (syncing) {
    return { icon: Loader2, label: t('account.icon.syncing'), className: `${green} [&>svg]:animate-spin-slow` };
  }
  if (failed) {
    return { icon: TriangleAlert, label: t('account.icon.problem'), className: 'text-warning hover:text-warning' };
  }
  return { icon: UserRoundCheck, label: t('account.icon.signedIn', { provider: PROVIDER_NAME[provider] }), className: green };
}

/** Shows whether somebody is signed in and whether sync works. Opens the sign-in, or Account in Settings. Loads no Firebase. */
export function AccountButton() {
  useT();
  const { signedOut = false, ...look } = useLook();
  return <IconButton data-account-button {...look} onClick={() => openAccount(signedOut)} />;
}
