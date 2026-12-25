import { FirebaseError } from 'firebase/app';
import type { User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/db/db';
import { getSetting, setSetting } from '@/features/settings/settings';

const fb = vi.hoisted(() => ({
  auth: { currentUser: null as unknown },
  listeners: [] as ((user: unknown) => void)[],
  onChange: (user: unknown): void => fb.listeners.forEach((listener) => listener(user)),
  signInWithPopup: vi.fn<(auth: unknown, provider: { providerId: string }) => Promise<void>>(),
  reauthenticateWithPopup: vi.fn<(user: unknown, provider: { providerId: string }) => Promise<void>>(),
  signOut: vi.fn<() => Promise<void>>(),
  deleteUser: vi.fn<(user: unknown) => Promise<void>>(),
}));

vi.mock('firebase/auth', () => ({
  getAuth: () => fb.auth,
  GoogleAuthProvider: class {
    providerId = 'google.com';
  },
  GithubAuthProvider: class {
    providerId = 'github.com';
  },
  onAuthStateChanged: (_auth: unknown, onChange: (user: unknown) => void) => {
    fb.listeners.push(onChange);
    return () => undefined;
  },
  signInWithPopup: fb.signInWithPopup,
  reauthenticateWithPopup: fb.reauthenticateWithPopup,
  signOut: fb.signOut,
  deleteUser: fb.deleteUser,
}));

const forgetOnlineList = vi.hoisted(() => vi.fn<(uid: string) => Promise<void>>());
const forgetProblemOfOthers = vi.hoisted(() => vi.fn<(uid: string) => Promise<void>>());
vi.mock('@/features/cloudSync/cloudSync', () => ({ forgetOnlineList, forgetProblemOfOthers }));

const account = await import('./account');

const githubUser = { uid: 'u2', email: null, providerData: [{ providerId: 'github.com' }] } as unknown as User;
const googleUser = { uid: 'u1', email: 'a@example.com', providerData: [{ providerId: 'google.com' }] } as unknown as User;
const fail = (code: string) => new FirebaseError(code, code);

beforeEach(async () => {
  vi.resetAllMocks();
  fb.auth.currentUser = null;
  await db.settings.clear();
});

describe('watchAccount', () => {
  it('reports the user and remembers only the provider', async () => {
    const seen = vi.fn();
    account.watchAccount(seen);
    fb.onChange(googleUser);
    expect(seen).toHaveBeenLastCalledWith({ uid: 'u1', provider: 'google.com', email: 'a@example.com' });
    await vi.waitFor(async () => expect(await getSetting('accountProvider')).toBe('google.com'));
    expect(forgetProblemOfOthers).toHaveBeenCalledWith('u1');
    expect(JSON.stringify(await db.settings.toArray())).not.toContain('example.com');

    fb.onChange(githubUser);
    expect(seen).toHaveBeenLastCalledWith({ uid: 'u2', provider: 'github.com', email: null });
  });

  it('forgets the provider when signed out', async () => {
    await setSetting('accountProvider', 'github.com');
    fb.onChange(null);
    await vi.waitFor(async () => expect(await getSetting('accountProvider')).toBe(''));
  });
});

describe('signing in and out', () => {
  it('opens the window of the chosen provider at once, inside the click', () => {
    void account.signIn('github.com');
    expect(fb.signInWithPopup.mock.calls[0]?.[1].providerId).toBe('github.com');
    void account.signIn('google.com');
    expect(fb.signInWithPopup.mock.calls[1]?.[1].providerId).toBe('google.com');
  });

  it('passes a failure on', async () => {
    fb.signInWithPopup.mockRejectedValue(fail('auth/popup-blocked'));
    await expect(account.signIn('google.com')).rejects.toThrow('auth/popup-blocked');
  });
});

describe('deleting the account', () => {
  it('deletes the signed-in user and keeps local data', async () => {
    await db.folders.add({ id: 'f', name: 'Mine', sortOrder: 0, collapsed: 0, createdAt: 1 });
    fb.auth.currentUser = googleUser;
    await account.deleteAccount();
    expect(fb.deleteUser).toHaveBeenCalledWith(googleUser);
    expect(await db.folders.count()).toBe(1);
    await db.folders.clear();
  });

  it('deletes the online feed list before the login', async () => {
    fb.auth.currentUser = googleUser;
    const order: string[] = [];
    forgetOnlineList.mockImplementation(async (uid) => void order.push(`list ${uid}`));
    fb.deleteUser.mockImplementation(async () => void order.push('login'));
    await account.deleteAccount();
    expect(order).toEqual(['list u1', 'login']);
  });

  it('keeps the login when the online list could not be deleted', async () => {
    fb.auth.currentUser = googleUser;
    forgetOnlineList.mockRejectedValue(fail('unavailable'));
    await expect(account.deleteAccount()).rejects.toThrow('unavailable');
    expect(fb.deleteUser).not.toHaveBeenCalled();
  });

  it('does nothing when nobody is signed in', async () => {
    await account.deleteAccount();
    await account.signInAgainAndDelete();
    expect(fb.deleteUser).not.toHaveBeenCalled();
    expect(fb.reauthenticateWithPopup).not.toHaveBeenCalled();
  });

  it('signs in again with the same provider before it deletes', async () => {
    fb.auth.currentUser = githubUser;
    await account.signInAgainAndDelete();
    expect(fb.reauthenticateWithPopup.mock.calls[0]?.[1].providerId).toBe('github.com');
    expect(fb.deleteUser).toHaveBeenCalledWith(githubUser);
  });

  it('does not delete when signing in again fails', async () => {
    fb.auth.currentUser = githubUser;
    fb.reauthenticateWithPopup.mockRejectedValue(fail('auth/user-mismatch'));
    await expect(account.signInAgainAndDelete()).rejects.toThrow();
    expect(fb.deleteUser).not.toHaveBeenCalled();
  });
});

describe('accountErrorKind', () => {
  it.each([
    ['auth/popup-blocked', 'blocked'],
    ['auth/popup-closed-by-user', 'closed'],
    ['auth/cancelled-popup-request', 'closed'],
    ['auth/network-request-failed', 'offline'],
    ['auth/account-exists-with-different-credential', 'otherProvider'],
    ['auth/user-mismatch', 'otherUser'],
    ['auth/requires-recent-login', 'recentLogin'],
    ['auth/admin-restricted-operation', 'full'],
    ['auth/internal-error', 'unknown'],
  ])('%s is %s', (code, kind) => {
    expect(account.accountErrorKind(fail(code))).toBe(kind);
  });

  it('treats anything else as unknown', () => {
    expect(account.accountErrorKind(new Error('x'))).toBe('unknown');
  });
});
