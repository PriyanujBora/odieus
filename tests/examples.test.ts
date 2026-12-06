import { describe, expect, it } from 'vitest';
import { examplesFrom, headingFrom } from '../lib/examples';
import type { PageRecord } from '../lib/types';

const DAY = 86_400_000;
const NOW = new Date('2026-12-04T15:00:00').getTime(); // a Friday afternoon

const page = (url: string, daysAgo: number, visitCount = 1): PageRecord => ({
  url,
  title: url,
  domain: new URL(url).hostname,
  lastVisit: NOW - daysAgo * DAY,
  visitCount,
});

describe('examples from recent history', () => {
  it('names a busy site, an earlier page and the latest other site', () => {
    const pages = [
      page('https://github.com/a', 0.1, 9),
      page('https://github.com/b', 1, 5),
      page('https://www.google.com/search?q=x', 0.05, 40), // search pages are skipped
      page('https://stripe.com/docs', 1),
      page('https://linear.app/method', 3),
      page('https://news.ycombinator.com/', 0.2),
      page('https://shadcn.com/docs', 0.3),
      page('https://booking.com/hotel', 4),
      page('https://airbnb.com/rooms/1', 5),
    ];
    expect(examplesFrom(pages, NOW)).toEqual([
      'What I read on github.com this week',
      'The stripe.com page I opened yesterday',
      'What I opened right after news.ycombinator.com',
    ]);
  });

  it('says the weekday for pages from earlier this week', () => {
    const pages = [
      ...Array.from({ length: 6 }, (_, i) => page(`https://github.com/${i}`, 0.1, 3)),
      page('https://linear.app/method', 2.2),
      page('https://shadcn.com/docs', 0.3),
    ];
    expect(examplesFrom(pages, NOW)?.[1]).toBe('The linear.app page I opened on Wednesday');
  });

  it('keeps the built-in examples when there is too little recent history', () => {
    expect(examplesFrom([page('https://github.com/a', 0.1)], NOW)).toBeNull();
    const old = Array.from({ length: 20 }, (_, i) => page(`https://site${i}.com/`, 30));
    expect(examplesFrom(old, NOW)).toBeNull();
  });
});

describe('heading', () => {
  const pages = [
    ...Array.from({ length: 5 }, (_, i) => page(`https://github.com/${i}`, 0.1, 2)),
    ...Array.from({ length: 5 }, (_, i) => page(`https://news.ycombinator.com/${i}`, 1)),
  ];
  const all = (now: number, list = pages) => new Set(Array.from({ length: 4 }, (_, i) => headingFrom(list, now, () => i / 4)));

  it('offers the time of day, today, yesterday and a busy site', () => {
    expect(all(NOW)).toEqual(
      new Set(['What are you looking for?', 'What did you see today?', 'Something from yesterday?', 'Something on github.com?']),
    );
  });

  it('falls back to the time of day with little history', () => {
    expect(headingFrom([], new Date('2026-12-04T08:00:00').getTime())).toBe('What are you looking for this morning?');
    expect(headingFrom([], new Date('2026-12-04T21:00:00').getTime())).toBe('What are you looking for tonight?');
    expect(headingFrom([], new Date('2026-12-04T02:00:00').getTime())).toBe('Up late? What are you looking for?');
  });
});
