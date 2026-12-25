import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type UIEvent } from 'react';
import { BookOpen, Bookmark, Share2 } from 'lucide-react';
import { TIMELINE_LIST_ID } from '@/components/timeline/timelineDom';
import { FeedAvatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { PaneStatus } from '@/components/ui/LiveStatus';
import { ReaderSkeleton } from '@/components/ui/Skeleton';
import { FullArticleToggle, type ReaderTextSource } from '@/components/reader/FullArticleToggle';
import { PageTextMissing } from '@/components/reader/PageTextMissing';
import { ReaderContent } from '@/components/reader/ReaderContent';
import { ReaderToolbar } from '@/components/reader/ReaderToolbar';
import { useAiPanelArticleId, useAiPanelStore } from '@/features/ai/aiPanelStore';
import { markRead, setReadLater } from '@/features/articles/articleActions';
import { useArticle } from '@/features/articles/articleQueries';
import { useAppearanceStore } from '@/features/appearance/appearanceStore';
import { useFeedMap } from '@/features/feeds/feedQueries';
import { readerPrefsToCssVars } from '@/features/reader/readerPrefs';
import { share } from '@/features/sharing/share';
import { t, useT } from '@/i18n/i18n';
import { cn } from '@/lib/cn';
import { focusWhenReady } from '@/lib/focus';
import { youTubeVideoIdOf } from '@/lib/youtube';
import { formatFull } from '@/lib/time';
import { useIsMobile } from '@/hooks/useIsMobile';
import { useWakeLock } from '@/hooks/useWakeLock';
import { useMobilePane, useReaderFullscreen, useReaderOpenSeq, useReaderPrefs, useSelectedArticleId } from '@/store/selectors';
import { useUiStore } from '@/store/uiStore';

/** Delay before an opened unread article is marked read (DESIGN §6.4). */
export const AUTO_READ_MS = 800;

/** Scroll offset after which the toolbar switches from steel to glass. */
const SCROLLED_THRESHOLD = 8;

/** The AI summary panel is loaded only when it is opened (the AI modules stay out of the reader chunk). */
const AiSummaryPanel = lazy(() => import('@/components/reader/AiSummaryPanel').then((m) => ({ default: m.AiSummaryPanel })));

export interface ReaderPaneProps {
  className?: string;
  /** Set by AppShell ("active" | "left" | "right"). */
  'data-state'?: string;
  /** Set by AppShell on mobile when the pane is not the active one. */
  inert?: boolean;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

/**
 * Reader pane (DESIGN §6.6). Shows the selected article: toolbar, header, sanitized body and
 * footer. Marks the article read after AUTO_READ_MS. Named export, no required props.
 */
export function ReaderPane({ className, 'data-state': dataState, inert }: ReaderPaneProps = {}) {
  useT();
  const selectedId = useSelectedArticleId();
  const article = useArticle(selectedId);
  const feeds = useFeedMap();
  const prefs = useReaderPrefs();
  const fullscreen = useReaderFullscreen();
  const isMobile = useIsMobile();
  const mobilePane = useMobilePane();
  const layoutMode = useAppearanceStore((s) => s.layoutMode);

  // Keep the screen on while an article is open in the reader. On mobile only when the reader pane is showing.
  useWakeLock(selectedId !== null && prefs.keepScreenOn && (!isMobile || mobilePane === 'reader'));

  const showImages = prefs.images;
  const setShowImages = (on: boolean) => useUiStore.getState().setReaderPrefs({ images: on });
  const [scrolled, setScrolled] = useState(false);
  // Which text to show when a full article is stored: the full text by default, per article.
  const [textSource, setTextSource] = useState<ReaderTextSource>('full');
  const scrollRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const aiArticleId = useAiPanelArticleId();

  const articleId = article?.id;

  // The AI summary panel belongs to one article: close it when the reader moves on.
  useEffect(() => {
    if (articleId) useAiPanelStore.getState().syncArticle(articleId);
  }, [articleId]);

  // New article: scroll to top.
  useEffect(() => {
    if (!articleId) return;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setScrolled(false);
    setTextSource('full');
  }, [articleId]);

  // Move focus to the title, so a screen reader announces it and reads on from there: whenever an
  // article is opened (the same one again included) and, on mobile, whenever this pane comes on screen.
  // J/K on desktop is not an open: focus stays in the timeline list when it is there.
  const openSeq = useReaderOpenSeq();
  const focusedFor = useRef({ articleId: '', openSeq: 0 });
  useEffect(() => {
    if (!articleId || articleId !== selectedId || inert) return;
    const last = focusedFor.current;
    const opened = last.openSeq !== openSeq;
    const changed = last.articleId !== articleId;
    focusedFor.current = { articleId, openSeq };
    const inList = document.activeElement?.closest(`#${TIMELINE_LIST_ID}`) != null;
    if (!isMobile && !opened && (!changed || inList)) return;
    return focusWhenReady(() => headingRef.current, { preventScroll: true });
  }, [articleId, selectedId, openSeq, inert, isMobile]);

  // Auto mark-read: keyed on the article id only, so flipping read state by hand afterwards
  // does not trigger it again. markRead() skips articles that are already read.
  useEffect(() => {
    if (!articleId) return;
    const timer = window.setTimeout(() => {
      void markRead(articleId);
    }, AUTO_READ_MS);
    return () => window.clearTimeout(timer);
  }, [articleId]);

  // Escape (fullscreen exit included) is handled by the Esc chain in useKeyboardShortcuts.

  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    setScrolled(e.currentTarget.scrollTop > SCROLLED_THRESHOLD);
  };

  const paneClass = cn('flex min-h-0 flex-col overflow-hidden bg-bg', className);
  const readerLabel = t('common.reader');

  if (!selectedId) {
    return (
      <section aria-label={readerLabel} data-pane="reader" data-state={dataState} inert={inert} className={paneClass}>
        <PaneStatus loading={undefined} />
        <EmptyState icon={BookOpen} title={t('empty.selectTitle')} description={t('empty.selectDesc')} />
      </section>
    );
  }

  if (!article) {
    return (
      <section aria-label={readerLabel} data-pane="reader" data-state={dataState} inert={inert} className={paneClass}>
        <PaneStatus loading={t('reader.loading')} />
        <div className="steel h-[var(--toolbar-h)] shrink-0 border-b border-border" aria-hidden="true" />
        <div className="min-h-0 flex-1 overflow-hidden px-4 py-6 md:px-8 md:py-10">
          <ReaderSkeleton />
        </div>
      </section>
    );
  }

  const feed = feeds.get(article.feedId);
  const shareUrl = article.link || feed?.siteUrl || '';
  // A video article shows its player (with the thumbnail) instead of the hero image.
  const videoId = youTubeVideoIdOf(article.link);
  const showHero =
    showImages && !!article.thumbnailUrl && !article.contentRaw.includes(article.thumbnailUrl) && videoId === null;
  const cssVars = readerPrefsToCssVars(prefs) as CSSProperties;
  // A page saved on another device arrives as a title and a link.
  const textMissing = feed?.listKind === 'saved' && !article.contentRaw && !article.fullContent;

  return (
    <section aria-label={readerLabel} data-pane="reader" data-state={dataState} inert={inert} className={paneClass}>
      <PaneStatus loading={undefined} />
      <ReaderToolbar
        article={article}
        feed={feed}
        isMobile={isMobile}
        fullscreen={fullscreen}
        readingLayout={layoutMode === 'reading'}
        scrolled={scrolled}
        showImages={showImages}
        onShowImagesChange={setShowImages}
      />

      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-6 md:px-8 md:py-10"
      >
        {/* Keyed: every article gets its own title element, so focusing it is announced. */}
        <article key={article.id} aria-labelledby="reader-title" className="mx-auto w-full" style={cssVars}>
          {/* The title comes first in reading order; the source line is only shown above it. */}
          <header className="mx-auto mb-6 flex max-w-[var(--reader-measure)] flex-col">
            <h1
              id="reader-title"
              ref={headingRef}
              dir="auto"
              lang={feed?.language}
              tabIndex={-1}
              className="mt-2 font-sans text-2xl font-bold leading-tight tracking-[-0.01em] text-text outline-none lg:text-3xl"
            >
              {article.link ? (
                <a href={article.link} target="_blank" rel="noopener noreferrer" className="hover:text-accent">
                  {article.title}
                </a>
              ) : (
                article.title
              )}
            </h1>
            <div className="order-first flex min-w-0 flex-wrap items-center gap-2 text-sm text-text-muted">
              <FeedAvatar title={feed?.title ?? ''} src={feed?.faviconUrl} size={16} />
              <span className="min-w-0 truncate">{feed?.title ?? t('common.unknownFeed')}</span>
              <span aria-hidden="true">·</span>
              <time dateTime={new Date(article.publishedAt).toISOString()}>{formatFull(article.publishedAt)}</time>
              {article.author ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="min-w-0 truncate">{article.author}</span>
                </>
              ) : null}
            </div>
            {showHero ? (
              <img
                src={article.thumbnailUrl}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="mt-5 w-full rounded-lg ring-1 ring-border"
              />
            ) : null}
          </header>

          {aiArticleId === article.id ? (
            <Suspense fallback={null}>
              <AiSummaryPanel key={article.id} article={article} />
            </Suspense>
          ) : null}

          {article.fullContent && (article.contentRaw || article.summary) ? (
            <FullArticleToggle value={textSource} onChange={setTextSource} />
          ) : null}
          {textMissing ? <PageTextMissing article={article} headingRef={headingRef} /> : null}
          {/* A saved video page still has its player. */}
          {!textMissing || videoId !== null ? (
            <ReaderContent article={article} prefs={prefs} showImages={showImages} useFull={textSource === 'full'} lang={feed?.language} />
          ) : null}

          <footer className="mx-auto mt-10 flex max-w-[var(--reader-measure)] flex-wrap items-center gap-2 border-t border-border pt-6">
            {article.link ? (
              <a
                href={article.link}
                target="_blank"
                rel="noopener noreferrer"
                className="steel focus-ring inline-flex h-9 pointer-coarse:min-h-[44px] items-center gap-2 rounded-sm px-3 text-base font-medium text-text hover:brightness-110"
              >
                {t('reader.readOn', { host: hostOf(article.link) || t('reader.theWeb') })}
              </a>
            ) : null}
            <Button
              variant="ghost"
              leadingIcon={Share2}
              disabled={!shareUrl}
              onClick={() => void share({ title: article.title, url: shareUrl, text: article.title })}
            >
              {t('reader.share')}
            </Button>
            <Button
              variant="ghost"
              leadingIcon={Bookmark}
              onClick={() => void setReadLater(article.id, article.isReadLater !== 1)}
              title={article.isReadLater === 1 ? t('reader.removeReadLater') : t('reader.readLater')}
            >
              {article.isReadLater === 1 ? t('reader.removeReadLater') : t('reader.readLater')}
            </Button>
            {!isMobile ? (
              <p className="w-full pt-2 text-xs text-text-faint">{t('reader.keyHint')}</p>
            ) : null}
          </footer>
        </article>
      </div>
    </section>
  );
}
