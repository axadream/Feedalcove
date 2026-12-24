import type { ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import type { AccountProviderId } from '@/db/schema';
import { t, useT } from '@/i18n/i18n';

const PROVIDERS: readonly AccountProviderId[] = ['google.com', 'github.com'];

export interface SignInDialogProps {
  open: boolean;
  /** False until the sign-in code has loaded; the provider's window must open directly from the click. */
  ready: boolean;
  /** The provider whose window is open. */
  busy: AccountProviderId | null;
  error: string | null;
  privacyLink: ReactNode;
  providerNames: Record<AccountProviderId, string>;
  onSignIn(provider: AccountProviderId): void;
  onClose(): void;
}

/** Says what signing in stores and where, then offers the providers. */
export function SignInDialog({ open, ready, busy, error, privacyLink, providerNames, onSignIn, onClose }: SignInDialogProps) {
  useT();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t('account.signIn')}
    >
      <div className="flex flex-col gap-3 text-sm text-silver">
        <p>{t('account.intro')}</p>
        <ul className="flex list-disc flex-col gap-1.5 ps-5">
          <li>{t('account.stores')}</li>
          <li>{t('account.where')}</li>
          <li>{t('account.canDelete')}</li>
        </ul>
        {privacyLink}
        <p role="alert" className="text-danger empty:hidden">
          {error}
        </p>
        {PROVIDERS.map((id) => (
          <Button
            key={id}
            variant="steel"
            className="min-h-11 w-full"
            loading={busy === id}
            disabled={!ready || busy !== null}
            onClick={() => onSignIn(id)}
          >
            {t('account.continueWith', { provider: providerNames[id] })}
          </Button>
        ))}
      </div>
    </Dialog>
  );
}
