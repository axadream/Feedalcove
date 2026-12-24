import { describe, expect, it } from 'vitest';
import changelog from '../../CHANGELOG.md?raw';
import { parseFeed } from '@/lib/parser/parseFeed';
import { changelogFeed } from './changelogFeed';

const OPTIONS = { siteUrl: 'https://example.com/app/', changelogUrl: 'https://example.com/CHANGELOG.md' };
const parse = (markdown: string) => parseFeed(changelogFeed(markdown, OPTIONS), 'https://example.com/app/feed.xml');

describe('changelogFeed', () => {
  it('has one item per released version and leaves out unreleased changes', () => {
    const feed = parse(`# Changelog

Intro.

## [Unreleased]

- Secret plans

## [1.2.0] - 2026-02-01

### Added

- A **bold** <tag> & \`a < b\`, see [the docs](https://example.com/?a=1&b=2).

## [1.1.0] - 2026-01-31

First release.
`);
    expect(feed.title).toBe('Feedalcove');
    expect(feed.siteUrl).toBe('https://example.com/app/');
    expect(feed.items.map((i) => i.title)).toEqual(['Feedalcove 1.2.0', 'Feedalcove 1.1.0']);
    expect(feed.items.map((i) => i.publishedAt)).toEqual([Date.UTC(2026, 1, 1), Date.UTC(2026, 0, 31)]);
    expect(feed.items[0]!.link).toBe('https://example.com/CHANGELOG.md#120---2026-02-01');
    expect(feed.items[0]!.contentRaw).toBe(
      '<h3>Added</h3><ul><li>A <strong>bold</strong> &lt;tag&gt; &amp; <code>a &lt; b</code>, see <a href="https://example.com/?a=1&amp;b=2">the docs</a>.</li></ul>',
    );
    expect(JSON.stringify(feed)).not.toContain('Secret plans');
  });

  it('lists every release of the real changelog', () => {
    const releases = changelog.match(/^## \[\d.*$/gm)!;
    const items = parse(changelog).items;
    expect(items).toHaveLength(releases.length);
    expect(new Set(items.map((i) => i.guid)).size).toBe(items.length);
    expect(items.every((i) => i.publishedAt !== null)).toBe(true);
  });
});
