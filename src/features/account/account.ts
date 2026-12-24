/*
 * Login with Firebase Authentication. The only app module that imports Firebase: load it with import(), so
 * people who never sign in do not download it. Page only, never sw.ts.
 */
import { FirebaseError, initializeApp } from 'firebase/app';
import {
  deleteUser,
  getAuth,
  GithubAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import type { AccountProviderId } from '@/db/schema';
import { getSetting, setSetting } from '@/features/settings/settings';
import { firebaseConfig } from './firebaseConfig';

export interface AccountUser {
  provider: AccountProviderId;
  /** null when the provider shares no address (GitHub accounts with a private one). */
  email: string | null;
}

/** What went wrong, in terms the UI has a text for. */
export type AccountErrorKind =
  | 'blocked'
  | 'closed'
  | 'offline'
  | 'otherProvider'
  | 'otherUser'
  | 'recentLogin'
  | 'unknown';

const ERROR_KINDS: Record<string, AccountErrorKind> = {
  'auth/popup-blocked': 'blocked',
  'auth/popup-closed-by-user': 'closed',
  'auth/cancelled-popup-request': 'closed',
  'auth/user-cancelled': 'closed',
  'auth/network-request-failed': 'offline',
  'auth/account-exists-with-different-credential': 'otherProvider',
  'auth/user-mismatch': 'otherUser',
  'auth/requires-recent-login': 'recentLogin',
};

export function accountErrorKind(err: unknown): AccountErrorKind {
  return (err instanceof FirebaseError && ERROR_KINDS[err.code]) || 'unknown';
}

const auth = getAuth(initializeApp(firebaseConfig));

const authProvider = (id: AccountProviderId) =>
  id === 'github.com' ? new GithubAuthProvider() : new GoogleAuthProvider();

function toAccountUser(user: User): AccountUser {
  const provider = user.providerData[0]?.providerId === 'github.com' ? 'github.com' : 'google.com';
  return { provider, email: user.email };
}

/**
 * Reports who is signed in: once when the stored session is read, then on every change, also from other
 * tabs. Keeps the `accountProvider` setting in step. Returns a function that stops it.
 */
export function watchAccount(onChange: (user: AccountUser | null) => void): () => void {
  return onAuthStateChanged(auth, (firebaseUser) => {
    const user = firebaseUser ? toAccountUser(firebaseUser) : null;
    onChange(user);
    void rememberProvider(user?.provider ?? '').catch(() => undefined);
  });
}

async function rememberProvider(provider: AccountProviderId | ''): Promise<void> {
  if ((await getSetting('accountProvider')) !== provider) await setSetting('accountProvider', provider);
}

/** Opens the provider's window. Call it directly from a click, or the browser blocks the window. */
export async function signIn(provider: AccountProviderId): Promise<void> {
  const { user } = await signInWithPopup(auth, authProvider(provider));
  // Saved here too: the dialog, and with it the watcher, may be gone by now.
  await rememberProvider(toAccountUser(user).provider);
}

export async function signOut(): Promise<void> {
  await firebaseSignOut(auth);
  await rememberProvider('');
}

/** Deletes the login at Firebase; local feeds stay. Fails with 'recentLogin' when the sign-in is too old. */
export async function deleteAccount(): Promise<void> {
  if (auth.currentUser) await deleteUser(auth.currentUser);
  await rememberProvider('');
}

/** For the 'recentLogin' case: signs in again, then deletes. Call it directly from a click. */
export async function signInAgainAndDelete(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  await reauthenticateWithPopup(user, authProvider(toAccountUser(user).provider));
  await deleteAccount();
}
