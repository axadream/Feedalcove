import { parseMarkdownLite, type MdBlock, type MdInline } from './markdownParse.ts';
import { escapeXml } from './text.ts';

/*
 * Turns CHANGELOG.md into the RSS feed of the app (feed.xml). Runs at build time from vite.config.ts,
 * so it imports nothing that needs a browser or the `@/` alias.
 */

export interface ChangelogFeedOptions {
  /** Address of the app, ending in "/". */
  siteUrl: string;
  /** Web page that shows CHANGELOG.md; each release links to its heading there. */
  changelogUrl: string;
}

const RELEASE_RE = /^\[(.+?)\] - (\d{4}-\d{2}-\d{2})$/;

function inlineHtml(nodes: readonly MdInline[]): string {
  return nodes
    .map((node) => {
      switch (node.type) {
        case 'text':
          return escapeXml(node.value);
        case 'strong':
          return `<strong>${inlineHtml(node.children)}</strong>`;
        case 'code':
          return `<code>${escapeXml(node.value)}</code>`;
        case 'link':
          return `<a href="${escapeXml(node.href)}">${inlineHtml(node.children)}</a>`;
      }
    })
    .join('');
}

function blockHtml(block: MdBlock): string {
  switch (block.type) {
    case 'heading':
      return `<h${block.level}>${inlineHtml(block.children)}</h${block.level}>`;
    case 'list':
      return `<ul>${block.items.map((item) => `<li>${inlineHtml(item)}</li>`).join('')}</ul>`;
    case 'paragraph':
      return `<p>${inlineHtml(block.children)}</p>`;
  }
}

/** Version and date of a release heading; null for "[Unreleased]" and any other block. */
function releaseOf(block: MdBlock): { version: string; date: string } | null {
  if (block.type !== 'heading' || block.level !== 2) return null;
  const text = block.children.map((node) => (node.type === 'text' ? node.value : '')).join('');
  const match = RELEASE_RE.exec(text);
  return match?.[1] && match[2] ? { version: match[1], date: match[2] } : null;
}

/** RSS 2.0 with one item per released version, newest first as in the changelog. */
export function changelogFeed(markdown: string, { siteUrl, changelogUrl }: ChangelogFeedOptions): string {
  const items: { version: string; date: string; html: string }[] = [];
  let current: (typeof items)[number] | null = null;
  for (const block of parseMarkdownLite(markdown)) {
    if (block.type === 'heading' && block.level <= 2) {
      const release = releaseOf(block);
      current = release && { ...release, html: '' };
      if (current) items.push(current);
    } else if (current) {
      current.html += blockHtml(block);
    }
  }

  const itemXml = items.map(({ version, date, html }) => {
    // GitHub's id for the heading "[1.2.3] - 2026-01-31" is "123---2026-01-31".
    const link = `${changelogUrl}#${version.toLowerCase().replace(/[^a-z0-9-]/g, '')}---${date}`;
    return `    <item>
      <title>${escapeXml(`Feedalcove ${version}`)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="false">${escapeXml(`feedalcove-${version}`)}</guid>
      <pubDate>${new Date(`${date}T00:00:00Z`).toUTCString()}</pubDate>
      <description>${escapeXml(html)}</description>
    </item>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Feedalcove</title>
    <link>${escapeXml(siteUrl)}</link>
    <atom:link href="${escapeXml(`${siteUrl}feed.xml`)}" rel="self" type="application/rss+xml"/>
    <description>New versions of Feedalcove and what changed in them</description>
    <language>en</language>
${itemXml.join('\n')}
  </channel>
</rss>
`;
}
