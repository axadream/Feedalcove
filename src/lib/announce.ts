import { useSyncExternalStore } from 'react';

/** Long enough for a screen reader to pick the text up; then it goes, so the same text can be said again. */
const CLEAR_MS = 5000;

let message = '';
let timer: number | undefined;
const listeners = new Set<() => void>();

function set(next: string): void {
  message = next;
  listeners.forEach((l) => l());
}

/**
 * Says something to screen readers only, politely. For results that everybody else can see in the page.
 * Use a toast when the message is for everyone.
 */
export function announce(text: string): void {
  window.clearTimeout(timer);
  set(text);
  timer = window.setTimeout(() => set(''), CLEAR_MS);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The text to say now, or an empty string. Read by <Announcer /> only. */
export function useAnnouncement(): string {
  return useSyncExternalStore(subscribe, () => message);
}
