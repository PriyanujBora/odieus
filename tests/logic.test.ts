import { describe, expect, it } from 'vitest';
import { BROWSER_RETENTION_MS, shouldMirrorRemoval } from '../lib/deletions';
import { DEFAULT_EXCLUDED_PATTERNS, isExcluded, parsePatterns } from '../lib/exclusions';
import { HistoryIndex } from '../lib/search';
import type { PageRecord } from '../lib/types';
import { cleanUrl } from '../lib/urls';
import { migrateSettings } from '../lib/settings';

describe('cleanUrl', () => {
  it('keeps only the query on search result pages', () => {
    expect(cleanUrl('https://www.google.com/search?q=wolfram+alpha&oq=wolfram&gs_lcrp=EgZjaH&sourceid=chrome')).toBe(
      'https://www.google.com/search?q=wolfram+alpha',
    );
  });

  it('drops tracking parameters but keeps meaningful ones', () => {
    expect(cleanUrl('https://corca.app/?utm_source=chatgpt.com')).toBe('https://corca.app/');
    expect(cleanUrl('https://example.com/item?id=7&fbclid=abc')).toBe('https://example.com/item?id=7');
  });
});

describe('settings migration', () => {
  it('adds new built-in exclusions to saved settings without losing the user\'s own', () => {
    const { settings, changed } = migrateSettings({ apiKey: 'k', excludedPatterns: ['mysite.com', '*bank*'] });
    expect(changed).toBe(true);
    expect(settings.excludedPatterns).toContain('mysite.com');
    expect(settings.excludedPatterns).toContain('<ip-address>');
    expect(settings.apiKey).toBe('k');
    expect(migrateSettings(settings).changed).toBe(false);
  });

  it('moves earlier default thinking levels to the new one, but keeps a deliberate choice', () => {
    const effort = (s: Parameters<typeof migrateSettings>[0]) => migrateSettings(s).settings.reasoningEffort;
    expect(effort({ reasoningEffort: 'high' })).toBe('none'); // v1 default
    expect(effort({ reasoningEffort: 'low', settingsVersion: 2 })).toBe('none'); // v2 default
    expect(effort({ reasoningEffort: 'high', settingsVersion: 2 })).toBe('high'); // chosen in v2
    expect(effort({ reasoningEffort: 'low', settingsVersion: 3 })).toBe('low'); // chosen in v3
    expect(migrateSettings({ reasoningEffort: 'low', settingsVersion: 2 }).changed).toBe(true);
  });
});

const DAY = 24 * 60 * 60 * 1000;

describe('exclusions', () => {
  it('matches hostnames with wildcards', () => {
    expect(isExcluded('https://www.chase-bank.com/login', ['*bank*'])).toBe(true);
    expect(isExcluded('https://paypal.com/x', ['paypal.com'])).toBe(true);
    expect(isExcluded('https://www.paypal.com/x', ['paypal.com'])).toBe(false);
    expect(isExcluded('https://www.paypal.com/x', ['*.paypal.com'])).toBe(true);
    expect(isExcluded('https://github.com/a', DEFAULT_EXCLUDED_PATTERNS)).toBe(false);
  });

  it('treats regex characters in patterns literally', () => {
    expect(isExcluded('https://axb.com', ['a.b.com'])).toBe(false);
  });

  it('excludes local servers, IP-addressed sites and adult sites by default', () => {
    for (const url of [
      'http://localhost:5173/login',
      'http://127.0.0.1:8080/',
      'http://13.200.176.188/dashboard.php',
      'http://[::1]:3000/',
      'https://www.redgifs.com/watch/x',
      'https://example-porn-site.com/',
    ]) {
      expect(isExcluded(url, DEFAULT_EXCLUDED_PATTERNS), url).toBe(true);
    }
    expect(isExcluded('https://1password.com/', DEFAULT_EXCLUDED_PATTERNS)).toBe(false);
  });

  it('excludes unparseable URLs', () => {
    expect(isExcluded('not a url', [])).toBe(true);
  });

  it('parses one pattern per line with comments', () => {
    expect(parsePatterns(' a.com \n# note\n\n*.b.com # work\n')).toEqual(['a.com', '*.b.com']);
  });
});

describe('deletion mirroring', () => {
  const now = Date.UTC(2026, 11, 4);

  it('mirrors deletions of recent pages', () => {
    expect(shouldMirrorRemoval({ mirrorDeletions: true, archivedLastVisit: now - 3 * DAY, now })).toBe(true);
  });

  it("keeps pages the browser expires on its own after ~90 days", () => {
    expect(shouldMirrorRemoval({ mirrorDeletions: true, archivedLastVisit: now - BROWSER_RETENTION_MS, now })).toBe(false);
    expect(shouldMirrorRemoval({ mirrorDeletions: true, archivedLastVisit: now - 200 * DAY, now })).toBe(false);
  });

  it('does nothing when the setting is off or the page is unknown', () => {
    expect(shouldMirrorRemoval({ mirrorDeletions: false, archivedLastVisit: now, now })).toBe(false);
    expect(shouldMirrorRemoval({ mirrorDeletions: true, archivedLastVisit: undefined, now })).toBe(false);
  });
});

describe('search', () => {
  const page = (url: string, title: string, lastVisit: number, text?: string): PageRecord => ({
    url,
    title,
    domain: new URL(url).hostname,
    lastVisit,
    visitCount: 1,
    text,
  });
  const pages = [
    page('https://blog.example.com/rust-async', 'Understanding async in Rust', 3 * DAY, 'Futures, executors and tokio explained.'),
    page('https://docs.stripe.com/payments', 'Stripe Payments docs', 2 * DAY),
    page('https://news.site/hotels', 'Hotel deals', 1 * DAY, 'Free cancellation until 48 hours before check-in.'),
  ];
  const index = new HistoryIndex(pages);

  it('finds pages by title', () => {
    expect(index.search('rust')[0]?.page.url).toBe('https://blog.example.com/rust-async');
  });

  it('finds pages by saved text and returns a snippet', () => {
    const [hit] = index.search('cancellation');
    expect(hit?.page.url).toBe('https://news.site/hotels');
    expect(hit?.snippet).toContain('cancellation');
  });

  it('does not fuzzy-match different words', () => {
    const idx = new HistoryIndex([
      page('https://x.com/a', 'Shopify switched an internal part of their cart', 1),
      page('https://x.com/b', 'How much I calculated I spend on AI', 1),
    ]);
    expect(idx.search('integral')).toHaveLength(0);
    expect(idx.search('calculator')).toHaveLength(0);
    expect(idx.search('internl')).toHaveLength(1); // one typo in a long word still matches
  });

  it('filters by domain and date', () => {
    expect(index.search('docs', { domain: 'stripe.com' })).toHaveLength(1);
    // Newest first; the hotel page (day 1) is before the cutoff.
    expect(index.search('', { after: 2 * DAY }).map((h) => h.page.title)).toEqual([
      'Understanding async in Rust',
      'Stripe Payments docs',
    ]);
  });
});
