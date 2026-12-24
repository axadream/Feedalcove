import { useEffect, useRef, useState } from 'react';
import { ExternalLink, LogIn, LogOut, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { AccountProviderId } from '@/db/schema';
import type { AccountErrorKind, AccountUser } from '@/features/account/account';
import { isLoginPreview } from '@/features/account/accountSession';
import { useSetting } from '@/features/settings/settings';
import { t, useT } from '@/i18n/i18n';
import { toast } from '@/lib/toast';
import { SignInDialog } from './SignInDialog';
import { Row, Section } from './SettingsParts';

type AccountModule = typeof import('@/features/account/account');

const PROVIDER_NAME: Record<AccountProviderId, string> = { 'google.com': 'Google', 'github.com': 'GitHub' };

type AccountState =
  | { status: 'loading' }
  | { status: 'failed' }
  | { status: 'ready'; account: AccountModule; user: AccountUser | null };

/** Loads Firebase and follows the login while `active`. Nothing is downloaded before that. */
function useAccount(active: boolean): AccountState {
  const [state, setState] = useState<AccountState>({ status: 'loading' });
  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let unwatch: (() => void) | undefined;
    import('@/features/account/account').then(
      (account) => {
        if (!stopped) unwatch = account.watchAccount((user) => setState({ status: 'ready', account, user }));
      },
      () => {
        if (!stopped) setState({ status: 'failed' });
      },
    );
    return () => {
      stopped = true;
      unwatch?.();
      setState({ status: 'loading' });
    };
  }, [active]);
  return state;
}

function errorMessage(kind: AccountErrorKind, tried: AccountProviderId): string {
  if (kind === 'otherProvider') {
    return t('account.error.otherProvider', { provider: PROVIDER_NAME[tried === 'google.com' ? 'github.com' : 'google.com'] });
  }
  return t(`account.error.${kind}`);
}

function PrivacyLink() {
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

/** Sign in, sign out, delete the account. Hidden until sync is ready, unless somebody is signed in. */
export function AccountSettings() {
  useT();
  const provider = useSetting('accountProvider');
  const [dialogOpen, setDialogOpen] = useState(false);
  const state = useAccount(dialogOpen || provider !== '');
  const [busy, setBusy] = useState<AccountProviderId | 'signOut' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [signInAgain, setSignInAgain] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);

  // The button that was pressed goes away when the login changes: move focus to the status line, which stays.
  useEffect(() => {
    if (dialogOpen || !moveFocus.current) return;
    moveFocus.current = false;
    statusRef.current?.focus({ preventScroll: true });
  }, [dialogOpen, busy]);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 5000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  if (provider === '' && !dialogOpen && !isLoginPreview()) return null;

  /** Runs one action. It starts at once, inside the click: a window opened later would be blocked. */
  async function run(
    name: NonNullable<typeof busy>,
    tried: AccountProviderId,
    action: (account: AccountModule) => Promise<void>,
    doneText: string,
  ): Promise<void> {
    if (state.status !== 'ready') return;
    const { account } = state;
    const done = action(account);
    setBusy(name);
    setError(null);
    try {
      await done;
      moveFocus.current = true;
      setDialogOpen(false);
      setSignInAgain(false);
      toast.success(doneText);
    } catch (err) {
      const kind = account.accountErrorKind(err);
      if (kind === 'recentLogin') setSignInAgain(true);
      setError(errorMessage(kind, tried));
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  function openDialog(): void {
    setError(null);
    setDialogOpen(true);
  }

  const user = state.status === 'ready' ? state.user : null;
  const ready = state.status === 'ready';

  return (
    <Section id="account" title={t('account.title')}>
      <div ref={statusRef} tabIndex={-1} className="focus-ring rounded-sm">
        <Row
          label={provider === '' ? t('account.signedOut') : t('account.signedIn', { provider: PROVIDER_NAME[provider] })}
          hint={provider === '' ? t('account.optional') : <bdi>{user?.email}</bdi>}
        >
          {provider === '' ? (
            <Button variant="steel" size="sm" className="min-h-11" leadingIcon={LogIn} onClick={openDialog}>
              {t('account.signIn')}
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              className="min-h-11"
              leadingIcon={LogOut}
              loading={busy === 'signOut'}
              disabled={!ready || busy !== null}
              onClick={() => void run('signOut', provider, (account) => account.signOut(), t('account.signedOutDone'))}
            >
              {t('account.signOut')}
            </Button>
          )}
        </Row>
      </div>

      {provider === '' ? null : (
        <Row label={t('account.delete')} hint={t('account.deleteHint')}>
          <Button
            variant="danger"
            size="sm"
            className="min-h-11"
            leadingIcon={Trash2}
            loading={busy === 'delete'}
            disabled={!ready || busy !== null}
            onClick={() => {
              if (signInAgain) {
                void run('delete', provider, (account) => account.signInAgainAndDelete(), t('account.deleted'));
              } else if (confirming) {
                void run('delete', provider, (account) => account.deleteAccount(), t('account.deleted'));
              } else {
                setConfirming(true);
              }
            }}
          >
            {signInAgain ? t('account.deleteAgain') : confirming ? t('settings.confirmDelete') : t('account.delete')}
          </Button>
        </Row>
      )}

      {provider !== '' && !dialogOpen ? (
        <p role="alert" className="text-sm text-danger empty:hidden">
          {state.status === 'failed' ? t('account.loadFailed') : error}
        </p>
      ) : null}

      <PrivacyLink />

      <SignInDialog
        open={dialogOpen}
        ready={ready}
        busy={busy === 'google.com' || busy === 'github.com' ? busy : null}
        error={state.status === 'failed' ? t('account.loadFailed') : error}
        privacyLink={<PrivacyLink />}
        providerNames={PROVIDER_NAME}
        onSignIn={(id) =>
          void run(id, id, (account) => account.signIn(id), t('account.signedIn', { provider: PROVIDER_NAME[id] }))
        }
        onClose={() => {
          setDialogOpen(false);
          setError(null);
        }}
      />
    </Section>
  );
}
