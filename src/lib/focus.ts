const RETRY_MS = 30;
const MAX_TRIES = 20;

/**
 * Focus an element as soon as it can take focus. `focus()` does nothing while the element is hidden or
 * not rendered yet, or while a dialog that is about to close still keeps the page inert.
 * Gives up after about 600 ms, or when focus has moved to something else in the target's pane.
 * Returns a cancel function.
 */
export function focusWhenReady(getTarget: () => HTMLElement | null, options?: FocusOptions): () => void {
  let timer: number | undefined;
  let tries = 0;

  const attempt = () => {
    const target = getTarget();
    if (target) {
      if (tries > 0 && target.closest('[data-pane]')?.contains(document.activeElement)) return;
      target.focus(options);
      if (document.activeElement === target) return;
    }
    if (++tries < MAX_TRIES) timer = window.setTimeout(attempt, RETRY_MS);
  };

  attempt();
  return () => window.clearTimeout(timer);
}

/**
 * For when the element with focus is about to be removed (a rename field, a deleted row): focuses the
 * target once that has happened. Does nothing when focus is already somewhere else.
 */
export function recoverFocus(getTarget: () => HTMLElement | null): void {
  window.setTimeout(() => {
    if (document.activeElement === null || document.activeElement === document.body) {
      focusWhenReady(getTarget, { preventScroll: true });
    }
  });
}
