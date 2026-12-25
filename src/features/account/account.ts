/*
 * Login with Firebase Authentication. Imports Firebase: load it with import(), so people who never
 * sign in do not download it. Page only, never sw.ts.
 */
import { FirebaseError } from 'firebase/app';
import {
  deleteUser,
  GithubAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import type { AccountProviderId } from '@/db/schema';
import { forgetOnlineList, forgetProblemOfOthers } from '@/features/cloudSync/cloudSync';
import { getSetting, setSetting } from '@/features/settings/settings';
import { auth } from './firebaseAuth';

export interface AccountUser {
  uid: string;
  provider: AccountProviderId;
  /** null when the provider shares no address (GitHub accounts with a private one). */
  email: string | null;
}

/** What went wrong, in terms the UI has a text for. */
export type AccountErrorKind =
  | 'blocked'
  | 'closed'
  | 'full'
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
  // New sign-ups are switched off in the Firebase console (docs/ARCHITECTURE.md 7.4).
  'auth/admin-restricted-operation': 'full',
  'auth/network-request-failed': 'offline',
  unavailable: 'offline',
  'auth/account-exists-with-different-credential': 'otherProvider',
  'auth/user-mismatch': 'otherUser',
  'auth/requires-recent-login': 'recentLogin',
};

export function accountErrorKind(err: unknown): AccountErrorKind {
  return (err instanceof FirebaseError && ERROR_KINDS[err.code]) || 'unknown';
}

// Keeps the `accountProvider` setting in step with every change, also one from another tab.
onAuthStateChanged(auth, (user) => {
  rememberUser(user ? toAccountUser(user) : null).catch(() => undefined);
});

const authProvider = (id: AccountProviderId) =>
  id === 'github.com' ? new GithubAuthProvider() : new GoogleAuthProvider();

function toAccountUser(user: User): AccountUser {
  const provider = user.providerData[0]?.providerId === 'github.com' ? 'github.com' : 'google.com';
  return { uid: user.uid, provider, email: user.email };
}

/** Reports who is signed in: once when the stored session is read, then on every change. Returns a function that stops it. */
export function watchAccount(onChange: (user: AccountUser | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => onChange(user ? toAccountUser(user) : null));
}

async function rememberUser(user: AccountUser | null): Promise<void> {
  if (user) await forgetProblemOfOthers(user.uid);
  const provider = user?.provider ?? '';
  if ((await getSetting('accountProvider')) !== provider) await setSetting('accountProvider', provider);
}

/** Opens the provider's window. Call it directly from a click, or the browser blocks the window. */
export async function signIn(provider: AccountProviderId): Promise<void> {
  await signInWithPopup(auth, authProvider(provider));
}

export async function signOut(): Promise<void> {
  await firebaseSignOut(auth);
}

/**
 * Deletes the online feed list, then the login; local feeds stay. In this order, because nobody could reach the list
 * without the login. Fails with 'recentLogin' when the sign-in is too old.
 */
export async function deleteAccount(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  await forgetOnlineList(user.uid);
  await deleteUser(user);
}

/** For the 'recentLogin' case: signs in again, then deletes. Call it directly from a click. */
export async function signInAgainAndDelete(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  await reauthenticateWithPopup(user, authProvider(toAccountUser(user).provider));
  await deleteAccount();
}
