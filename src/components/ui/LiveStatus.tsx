import { useEffect, useState } from 'react';
import { useAnnouncement } from '@/lib/announce';

/** Loading that ends sooner is not worth saying: it would be heard on every change of view. */
const SLOW_MS = 800;

export interface PaneStatusProps {
  /** Text to say while the pane is loading; undefined when it is not. */
  loading: string | undefined;
  /** Text to say when it is done, for example that the list is empty. */
  text?: string;
}

/**
 * Polite live region of a pane, for screen readers only. Keep it mounted at the same place in every
 * state of the pane: a region that appears together with its text is not announced.
 */
export function PaneStatus({ loading, text = '' }: PaneStatusProps) {
  const isLoading = loading !== undefined;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!isLoading) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [isLoading]);
  return (
    <p role="status" className="sr-only">
      {isLoading ? (slow ? loading : '') : text}
    </p>
  );
}

/** Says what announce() is given. Mounted once in AppShell, outside the panes, which can be inert. */
export function Announcer() {
  const message = useAnnouncement();
  return (
    <p role="status" className="sr-only">
      {message}
    </p>
  );
}
