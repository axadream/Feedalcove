import { useEffect, type RefObject } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { Article } from '@/db/schema';
import { t, useT } from '@/i18n/i18n';
import { recoverFocus } from '@/lib/focus';
import { useLoadFull } from './useLoadFull';

export interface PageTextMissingProps {
  article: Article;
  /** Gets the focus when the button goes away with it. */
  headingRef: RefObject<HTMLElement | null>;
}

/**
 * For a saved page that came from another device as a title and a link. The text is loaded only on request,
 * because that contacts the site or a proxy.
 */
export function PageTextMissing({ article, headingRef }: PageTextMissingProps) {
  useT();
  const { loading, load } = useLoadFull(article);
  useEffect(() => () => recoverFocus(() => headingRef.current), [headingRef]);
  return (
    <div className="mx-auto flex max-w-[var(--reader-measure)] flex-col items-start gap-3 rounded-lg border border-border p-4">
      <p className="text-base text-silver">{t('reader.noPageText')}</p>
      <Button
        variant="steel"
        className="min-h-11"
        leadingIcon={Download}
        // Not `disabled`: that would drop focus while the text loads.
        aria-disabled={loading || undefined}
        aria-busy={loading || undefined}
        onClick={() => void load()}
      >
        {loading ? t('reader.loadingFull') : t('reader.loadPageText')}
      </Button>
    </div>
  );
}
