import { useEffect, useId, useRef, useState } from 'react';
import { LogIn, LogOut, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import type { AccountProviderId, FeedSyncState, LinkSyncState } from '@/db/schema';
import type { AccountErrorKind, AccountUser } from '@/features/account/account';
import { PROVIDER_NAME } from '@/features/account/accountSession';
import { turnSyncOff, turnSyncOn } from '@/features/cloudSync/cloudSync';
import { turnLinksOff, turnLinksOn } from '@/features/cloudSync/linkSync';
import { getSetting } from '@/features/settings/settings';
import { useLive } from '@/hooks/useLive';
import { t, useT } from '@/i18n/i18n';
import { formatFull } from '@/lib/time';
import { toast } from '@/lib/toast';
import { PrivacyLink, SignInDialog } from './SignInDialog';
import { Row, Section } from './SettingsParts';
import { SyncConsentDialog, type SyncKind } from './SyncConsentDialog';

type AccountModule = typeof import('@/features/account/account');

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

function errorMessage(kind: AccountErrorKind, tried: string): string {
  if (kind === 'otherProvider') {
    return t('account.error.otherProvider', { provider: PROVIDER_NAME[tried === 'google.com' ? 'github.com' : 'google.com'] });
  }
  return t(`account.error.${kind}`);
}

const SYNC = {
  feeds: { setting: 'feedSync', turnOn: turnSyncOn, turnOff: turnSyncOff },
  links: { setting: 'linkSync', turnOn: turnLinksOn, turnOff: turnLinksOff },
} as const;

function syncText(kind: SyncKind, sync: FeedSyncState | LinkSyncState | null): string {
  const problem = sync?.problem;
  if (problem) {
    const own = kind === 'links' && (problem === 'missing' || problem === 'tooLong');
    return own ? t(`cloud.links.problem.${problem}`) : t(`cloud.problem.${problem}`);
  }
  if (!sync?.on) return t(kind === 'links' ? 'cloud.links.off' : 'cloud.off');
  return sync.lastSyncAt ? t('cloud.lastSynced', { time: formatFull(sync.lastSyncAt) }) : t('cloud.first');
}

interface SyncRowProps {
  kind: SyncKind;
  uid: string;
  asking: boolean;
  onAsk(asking: boolean): void;
}

/** The switch for syncing one list. Turning it on asks for consent first; for feeds also right after signing in. */
function SyncRow({ kind, uid, asking, onAsk }: SyncRowProps) {
  useT();
  const { setting, turnOn, turnOff } = SYNC[kind];
  // Undefined while loading: too early to ask.
  const stored = useLive<FeedSyncState | LinkSyncState | null>(() => getSetting(setting), [setting]);
  // Another account's sync says nothing about this one.
  const sync = stored?.uid === uid ? stored : null;
  const labelId = useId();
  const hintId = useId();

  function change(task: Promise<void>): void {
    task.catch(() => toast.error(t('settings.saveFailed')));
  }

  return (
    <>
      <Row
        label={<span id={labelId}>{t(kind === 'links' ? 'cloud.links.title' : 'cloud.title')}</span>}
        hint={
          <span id={hintId} role="status">
            {syncText(kind, sync)}
          </span>
        }
      >
        <label className="inline-flex min-h-11 min-w-11 items-center justify-center">
          <Switch
            checked={sync?.on === true}
            onCheckedChange={(on) => {
              onAsk(on);
              if (!on) change(turnOff());
            }}
            aria-labelledby={labelId}
            aria-describedby={hintId}
          />
        </label>
      </Row>
      <SyncConsentDialog
        kind={kind}
        open={asking && stored !== undefined && !sync?.on}
        onAccept={() => {
          change(turnOn(uid));
          onAsk(false);
        }}
        onDecline={() => onAsk(false)}
      />
    </>
  );
}

/** Sign in, sign out, delete the account. `signIn` opens the sign-in dialog at once. */
export function AccountSettings({ signIn = false }: { signIn?: boolean }) {
  useT();
  // Undefined while loading: too early to say "Not signed in".
  const provider = useLive(() => getSetting('accountProvider'));
  const [dialogOpen, setDialogOpen] = useState(signIn);
  const state = useAccount(dialogOpen || Boolean(provider));
  const [busy, setBusy] = useState<AccountProviderId | 'signOut' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [signInAgain, setSignInAgain] = useState(false);
  const [askSync, setAskSync] = useState<SyncKind | null>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  const askAfterSignIn = useRef(false);

  // The button that was pressed goes away when the login changes: move focus to the status line, which stays.
  useEffect(() => {
    if (dialogOpen || !moveFocus.current) return;
    moveFocus.current = false;
    statusRef.current?.focus({ preventScroll: true });
    // Only now, so that the consent question gives focus back to the status line.
    if (askAfterSignIn.current) setAskSync('feeds');
    askAfterSignIn.current = false;
  }, [dialogOpen, busy]);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 5000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  if (provider === undefined) return null;

  /** Runs one action. It starts at once, inside the click: a window opened later would be blocked. */
  async function run(
    name: NonNullable<typeof busy>,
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
      setError(errorMessage(kind, name));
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
  const message = state.status === 'failed' ? t('account.loadFailed') : error;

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
              onClick={() => void run('signOut', (account) => account.signOut(), t('account.signedOutDone'))}
            >
              {t('account.signOut')}
            </Button>
          )}
        </Row>
      </div>

      {user
        ? (['feeds', 'links'] as const).map((kind) => (
            <SyncRow
              key={kind}
              kind={kind}
              uid={user.uid}
              asking={askSync === kind}
              onAsk={(asking) => setAskSync(asking ? kind : null)}
            />
          ))
        : null}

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
              if (!signInAgain && !confirming) {
                setConfirming(true);
                return;
              }
              const action = signInAgain ? 'signInAgainAndDelete' : 'deleteAccount';
              void run('delete', (account) => account[action](), t('account.deleted'));
            }}
          >
            {signInAgain ? t('account.deleteAgain') : confirming ? t('settings.confirmDelete') : t('account.delete')}
          </Button>
        </Row>
      )}

      {provider !== '' && !dialogOpen ? (
        <p role="alert" className="text-sm text-danger empty:hidden">
          {message}
        </p>
      ) : null}

      <PrivacyLink />

      <SignInDialog
        open={dialogOpen}
        ready={ready}
        busy={busy}
        error={message}
        onSignIn={(id) => {
          askAfterSignIn.current = true;
          void run(id, (account) => account.signIn(id), t('account.signedIn', { provider: PROVIDER_NAME[id] }));
        }}
        onClose={() => {
          askAfterSignIn.current = false;
          setDialogOpen(false);
          setError(null);
        }}
      />
    </Section>
  );
}
