import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import type { AccountProviderId } from '@/db/schema';
import { PROVIDER_NAME } from '@/features/account/accountSession';
import { t, useT } from '@/i18n/i18n';

const PROVIDERS = Object.keys(PROVIDER_NAME) as AccountProviderId[];

export function PrivacyLink() {
  useT();
  return (
    <a
      href={`${import.meta.env.BASE_URL}privacy/index.html`}
      target="_blank"
      rel="noopener"
      className="focus-ring inline-flex min-h-11 items-center gap-1.5 self-start rounded-sm text-sm text-silver underline underline-offset-2 hover:text-text"
    >
      {t('account.privacy')}
      <ExternalLink aria-hidden="true" size={14} strokeWidth={1.75} />
    </a>
  );
}

export interface SignInDialogProps {
  open: boolean;
  /** False until the sign-in code has loaded; the provider's window must open directly from the click. */
  ready: boolean;
  /** The running action: a provider id while its window is open. */
  busy: string | null;
  error: string | null;
  onSignIn(provider: AccountProviderId): void;
  onClose(): void;
}

/** Says what signing in stores and where, then offers the providers. */
export function SignInDialog({ open, ready, busy, error, onSignIn, onClose }: SignInDialogProps) {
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
        <PrivacyLink />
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
            {t('account.continueWith', { provider: PROVIDER_NAME[id] })}
          </Button>
        ))}
      </div>
    </Dialog>
  );
}
