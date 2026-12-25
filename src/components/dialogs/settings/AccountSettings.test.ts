import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import type { AccountProviderId } from '@/db/schema';
import type { AccountErrorKind, AccountUser } from '@/features/account/account';
import { getSetting, setSetting } from '@/features/settings/settings';
import { axeProblems } from '@/test/axe';
import { AccountSettings } from './AccountSettings';

const fake = vi.hoisted(() => ({
  loaded: 0,
  /** Reports a user to the mounted settings, as Firebase does after signing in. */
  report: (_user: unknown): void => undefined,
  signIn: vi.fn<(provider: string) => Promise<void>>(),
  signOut: vi.fn<() => Promise<void>>(),
  deleteAccount: vi.fn<() => Promise<void>>(),
  signInAgainAndDelete: vi.fn<() => Promise<void>>(),
}));

/** An error the fake module sorts by its message. */
const failure = (kind: AccountErrorKind) => new Error(kind);

vi.mock('@/features/account/account', () => {
  fake.loaded += 1;
  return {
    watchAccount: (onChange: (user: AccountUser | null) => void) => {
      fake.report = onChange as typeof fake.report;
      void getSetting('accountProvider').then((provider) =>
        onChange(provider === '' ? null : { uid: 'u1', provider, email: 'a@example.com' }),
      );
      return () => undefined;
    },
    accountErrorKind: (err: Error) => err.message,
    signIn: fake.signIn,
    signOut: fake.signOut,
    deleteAccount: fake.deleteAccount,
    signInAgainAndDelete: fake.signInAgainAndDelete,
  };
});

let host: HTMLDivElement;
let root: Root;

const button = (text: string) => {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!found) throw new Error(`No button "${text}" in: ${host.textContent}`);
  return found;
};
const press = (text: string) => act(async () => button(text).click());
/** React applies updates when act() ends, so each try gets its own. */
const waitFor = (check: () => void) =>
  vi.waitFor(async () => {
    await act(async () => undefined);
    check();
  });

async function render(provider: AccountProviderId | '' = ''): Promise<void> {
  await setSetting('accountProvider', provider);
  act(() => root.render(createElement(AccountSettings)));
  // Until the setting is read it shows nothing, instead of "Not signed in" to somebody who is.
  expect(host.textContent).toBe('');
  await waitFor(() => expect(host.textContent).toContain(provider === '' ? 'Not signed in' : 'Signed in with'));
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  for (const fn of [fake.signIn, fake.signOut, fake.deleteAccount, fake.signInAgainAndDelete]) fn.mockReset();
  fake.signIn.mockImplementation(async (provider) => {
    await setSetting('accountProvider', provider as AccountProviderId);
    fake.report({ uid: 'u1', provider, email: 'a@example.com' });
  });
  for (const fn of [fake.signOut, fake.deleteAccount, fake.signInAgainAndDelete]) {
    fn.mockImplementation(() => setSetting('accountProvider', ''));
  }
  await db.settings.clear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('AccountSettings', () => {
  // First on purpose: a module loads once per file.
  it('is there for everyone, and loads no Firebase code until the sign-in is opened', async () => {
    await render();
    expect(fake.loaded).toBe(0);
    await press('Sign in');
    await waitFor(() => expect(button('Continue with Google').disabled).toBe(false));
    expect(fake.loaded).toBe(1);
  });

  it('opens the sign-in at once when asked to', async () => {
    act(() => root.render(createElement(AccountSettings, { signIn: true })));
    await waitFor(() => expect(button('Continue with Google').disabled).toBe(false));
    expect(host.querySelector('dialog')?.open).toBe(true);
  });

  it('signs in, closes the dialog and moves focus to the status', async () => {
    await render();
    await press('Sign in');
    await waitFor(() => expect(button('Continue with GitHub').disabled).toBe(false));
    await press('Continue with GitHub');
    expect(fake.signIn).toHaveBeenCalledWith('github.com');
    await waitFor(() => expect(host.textContent).toContain('Signed in with GitHub'));
    expect(button('Continue with GitHub').closest('dialog')?.open).toBe(false);
    expect(document.activeElement?.textContent).toContain('Signed in with GitHub');
  });

  it('asks for consent right after signing in, and syncs only after a yes', async () => {
    const consent = () => [...host.querySelectorAll('dialog')].find((d) => d.open)?.textContent ?? '';
    const toggle = () => host.querySelector<HTMLButtonElement>('[role=switch]')!;
    await render();
    await press('Sign in');
    await waitFor(() => expect(button('Continue with Google').disabled).toBe(false));
    await press('Continue with Google');
    await waitFor(() => expect(consent()).toContain('Sync your feeds?'));
    await press('Not now');
    expect(consent()).toBe('');
    expect(document.activeElement?.textContent).toContain('Signed in with Google');
    expect(await getSetting('feedSync')).toBeNull();

    await act(async () => toggle().click());
    expect(consent()).toContain('Sync your feeds?');
    await press('Turn on sync');
    await waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('true'));
    expect(consent()).toBe('');
    expect(await getSetting('feedSync')).toMatchObject({ uid: 'u1', on: true, base: null });

    await act(async () => toggle().click());
    await waitFor(() => expect(toggle().getAttribute('aria-checked')).toBe('false'));
  });

  it('does not ask again when sync is already on, also not after turning it off', async () => {
    const consentOpen = () => [...host.querySelectorAll('dialog')].some((d) => d.open);
    const toggle = () => host.querySelector<HTMLButtonElement>('[role=switch]');
    await setSetting('feedSync', { uid: 'u1', on: true, consentAt: 1, base: null, lastSyncAt: 1, problem: null });
    await render();
    await press('Sign in');
    await waitFor(() => expect(button('Continue with Google').disabled).toBe(false));
    await press('Continue with Google');
    await waitFor(() => expect(toggle()?.getAttribute('aria-checked')).toBe('true'));
    expect(consentOpen()).toBe(false);
    await act(async () => toggle()!.click());
    await waitFor(() => expect(toggle()?.getAttribute('aria-checked')).toBe('false'));
    expect(consentOpen()).toBe(false);
  });

  it('asks apart for watch lists and saved links, also when feeds already sync', async () => {
    const open = () => [...host.querySelectorAll('dialog')].filter((d) => d.open).map((d) => d.textContent);
    const toggles = () => [...host.querySelectorAll<HTMLButtonElement>('[role=switch]')];
    const checked = () => toggles().map((s) => s.getAttribute('aria-checked'));
    await setSetting('feedSync', { uid: 'u1', on: true, consentAt: 1, base: null, lastSyncAt: 1, problem: null });
    await render('google.com');
    await waitFor(() => expect(checked()).toEqual(['true', 'false']));
    expect(open()).toEqual([]);
    expect(await getSetting('linkSync')).toBeNull();

    await act(async () => toggles()[1]!.click());
    expect(open()).toHaveLength(1);
    expect(open()[0]).toContain('Sync watch lists and saved links?');
    expect(open()[0]).toContain('the text of saved pages');
    expect(await axeProblems(host)).toEqual([]);
    await press('Not now');
    expect(await getSetting('linkSync')).toBeNull();

    await act(async () => toggles()[1]!.click());
    const dialog = [...host.querySelectorAll('dialog')].find((d) => d.open)!;
    await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Turn on sync')!.click());
    await waitFor(() => expect(checked()).toEqual(['true', 'true']));
    expect(await getSetting('linkSync')).toMatchObject({ uid: 'u1', on: true, base: null });

    // Each switch stops only its own sync.
    await act(async () => toggles()[0]!.click());
    await waitFor(() => expect(checked()).toEqual(['false', 'true']));
  });

  it("does not show another account's sync as this one's", async () => {
    await setSetting('feedSync', { uid: 'u9', on: true, consentAt: 1, base: null, lastSyncAt: 1, problem: null });
    await render('google.com');
    await waitFor(() => expect(host.querySelector('[role=switch]')?.getAttribute('aria-checked')).toBe('false'));
  });

  it('says which provider to use when the address already has an account', async () => {
    fake.signIn.mockRejectedValue(failure('otherProvider'));
    await render();
    await press('Sign in');
    await waitFor(() => expect(button('Continue with GitHub').disabled).toBe(false));
    await press('Continue with GitHub');
    await waitFor(() => expect(host.querySelector('dialog [role=alert]')?.textContent).toContain('Use Google instead'));
    expect(host.querySelector('dialog')?.open).toBe(true);
  });

  it('says when registrations are full, and signs nobody in', async () => {
    fake.signIn.mockRejectedValue(failure('full'));
    await render();
    await press('Sign in');
    await waitFor(() => expect(button('Continue with Google').disabled).toBe(false));
    await press('Continue with Google');
    await waitFor(() => expect(host.querySelector('dialog [role=alert]')?.textContent).toContain('Registrations are full'));
    expect([...host.querySelectorAll('dialog')].filter((d) => d.open)).toHaveLength(1);
    expect(await getSetting('accountProvider')).toBe('');
    // Somebody with an account can still try the other service.
    expect(button('Continue with GitHub').disabled).toBe(false);
  });

  it('shows who is signed in, and signs out', async () => {
    await render('google.com');
    await waitFor(() => expect(host.textContent).toContain('a@example.com'));
    await press('Sign out');
    expect(fake.signOut).toHaveBeenCalled();
    await waitFor(() => expect(host.textContent).toContain('Not signed in'));
  });

  it('asks before it deletes, and signs in again when the sign-in is too old', async () => {
    fake.deleteAccount.mockRejectedValue(failure('recentLogin'));
    await render('google.com');
    await waitFor(() => expect(button('Delete my account').disabled).toBe(false));
    await press('Delete my account');
    expect(fake.deleteAccount).not.toHaveBeenCalled();
    await press('Confirm delete');
    await waitFor(() => expect(host.querySelector('[role=alert]')?.textContent).toContain('sign in again'));
    await press('Sign in again and delete');
    expect(fake.signInAgainAndDelete).toHaveBeenCalled();
    await waitFor(() => expect(host.textContent).toContain('Not signed in'));
  });
});
