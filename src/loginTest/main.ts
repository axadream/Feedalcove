/*
 * Login test page (/login-test/): does the Firebase pop-up sign-in work on this device, in a tab and
 * installed? Separate from the app, which loads none of this. Remove it once login ships.
 */
import { FirebaseError, initializeApp } from 'firebase/app';
import {
  deleteUser,
  getAuth,
  GithubAuthProvider,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type AuthProvider,
} from 'firebase/auth';
import { firebaseConfig } from '@/features/account/firebaseConfig';

const HINTS: Record<string, string> = {
  'auth/popup-blocked': 'The browser blocked the sign-in window.',
  'auth/popup-closed-by-user': 'The sign-in window was closed before it finished.',
  'auth/cancelled-popup-request': 'Another sign-in window was opened.',
  'auth/unauthorized-domain': 'This address is not on the list of authorized domains in Firebase.',
  'auth/account-exists-with-different-credential':
    'This email address already signed in with the other provider. Sign in with that one, use "Delete my test login", then try again.',
  'auth/requires-recent-login': 'Sign in again, then delete.',
  'auth/network-request-failed': 'No connection to the sign-in service.',
};

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusLine = byId('status');
const report = byId('report');
const googleButton = byId<HTMLButtonElement>('google');
const githubButton = byId<HTMLButtonElement>('github');
const signOutButton = byId<HTMLButtonElement>('sign-out');
const deleteButton = byId<HTMLButtonElement>('delete');
const copyButton = byId<HTMLButtonElement>('copy');
const actionButtons = [googleButton, githubButton, signOutButton, deleteButton];

const installed =
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

report.textContent = `Opened: ${installed ? 'installed' : 'in a browser tab'}\nBrowser: ${navigator.userAgent}`;

function log(line: string): void {
  report.textContent += `\n${new Date().toISOString().slice(11, 19)} ${line}`;
}

function describe(err: unknown): string {
  if (!(err instanceof FirebaseError)) return err instanceof Error ? err.message : String(err);
  const hint = HINTS[err.code];
  return hint ? `${err.code}: ${hint}` : err.code;
}

const auth = getAuth(initializeApp(firebaseConfig));

/** Runs one action; the buttons stay off meanwhile, so results cannot mix. */
async function run(name: string, action: () => Promise<unknown>): Promise<void> {
  const startedAt = Date.now();
  statusLine.textContent = `${name}…`;
  // The pop-up must open directly from the click, so nothing is awaited before the action.
  const done = action();
  for (const b of actionButtons) b.disabled = true;
  try {
    await done;
    log(`${name}: OK (${Math.round((Date.now() - startedAt) / 1000)} s)`);
  } catch (err) {
    log(`${name}: FAILED, ${describe(err)}`);
    statusLine.textContent = `${name} failed. ${describe(err)}`;
  } finally {
    for (const b of actionButtons) b.disabled = false;
  }
}

const signIn = (name: string, provider: AuthProvider) => () =>
  void run(`Sign in with ${name}`, () => signInWithPopup(auth, provider));

googleButton.addEventListener('click', signIn('Google', new GoogleAuthProvider()));
githubButton.addEventListener('click', signIn('GitHub', new GithubAuthProvider()));
signOutButton.addEventListener('click', () => void run('Sign out', () => signOut(auth)));
deleteButton.addEventListener('click', () => {
  const user = auth.currentUser;
  if (user) void run('Delete test login', () => deleteUser(user));
});
copyButton.addEventListener('click', () => {
  navigator.clipboard.writeText(report.textContent ?? '').then(
    () => (copyButton.textContent = 'Copied'),
    () => (copyButton.textContent = 'Could not copy: select the text above'),
  );
});

let first = true;
onAuthStateChanged(auth, (user) => {
  const providers = user?.providerData.map((p) => p.providerId).join(', ');
  statusLine.textContent = user ? `Signed in with ${providers}.` : 'Signed out.';
  signOutButton.hidden = deleteButton.hidden = !user;
  if (first) {
    first = false;
    googleButton.disabled = githubButton.disabled = false;
    log(user ? `Page opened: still signed in (${providers})` : 'Page opened: signed out');
  }
});
