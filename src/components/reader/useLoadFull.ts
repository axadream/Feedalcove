import { useRef, useState } from 'react';
import type { Article } from '@/db/schema';
import { describeLoadError, loadFullArticle } from '@/features/reader/fullArticle';
import { toast } from '@/lib/toast';

/** Loads the full text of an article and reports a failure. Repeat presses while it loads are ignored. */
export function useLoadFull(article: Article): { loading: boolean; load(): Promise<void> } {
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);

  async function load(): Promise<void> {
    if (!article.link || busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      await loadFullArticle(article.id, article.link);
    } catch (err) {
      const info = describeLoadError(err);
      toast.error(info.title, info.detail ? { description: info.detail } : undefined);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }

  return { loading, load };
}
