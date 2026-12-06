import type { PageRecord } from './types';

/**
 * Example questions for the empty panel, made from the user's own recent
 * history on this device, so they show what can be asked about pages the user
 * actually knows. Each one exercises a different kind of search: by site, by
 * day, and by what came after a page. Returns null when there isn't enough
 * recent history, and the panel keeps its built-in examples.
 */

const DAY = 86_400_000;
/** Sites whose pages are search results or a start page, not something one looks for later. */
const SKIP = /(^|\.)(google|bing|duckduckgo|yahoo|baidu|yandex|ecosia|startpage)\.|^search\.|^(newtab|localhost)$/;

const weekday = new Intl.DateTimeFormat('en', { weekday: 'long' });

export function examplesFrom(pages: PageRecord[], now = Date.now()): string[] | null {
  const recent = pages.filter((p) => p.domain && p.lastVisit > now - 14 * DAY && p.lastVisit <= now && !SKIP.test(site(p)));
  if (recent.length < 8) return null;

  // Most visited site this week.
  const visits = new Map<string, number>();
  for (const p of recent) if (p.lastVisit > now - 7 * DAY) visits.set(site(p), (visits.get(site(p)) ?? 0) + p.visitCount);
  const top = [...visits].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!top) return null;

  // A page from an earlier day, on another site.
  const today = new Date(now).setHours(0, 0, 0, 0);
  const earlier = recent
    .filter((p) => p.lastVisit < today && site(p) !== top)
    .sort((a, b) => b.lastVisit - a.lastVisit)[0];
  if (!earlier) return null;

  // The latest site other than those two.
  const latest = recent
    .filter((p) => site(p) !== top && site(p) !== site(earlier))
    .sort((a, b) => b.lastVisit - a.lastVisit)[0];
  if (!latest) return null;

  return [
    `What I read on ${top} this week`,
    `The ${site(earlier)} page I opened ${dayPhrase(earlier.lastVisit, today)}`,
    `What I opened right after ${site(latest)}`,
  ];
}

function site(p: PageRecord): string {
  return p.domain.replace(/^www\./, '');
}

function dayPhrase(time: number, today: number): string {
  const days = Math.ceil((today - time) / DAY);
  if (days <= 1) return 'yesterday';
  if (days < 7) return `on ${weekday.format(time)}`;
  return 'last week';
}

/**
 * The heading above the composer, picked afresh each time the panel opens:
 * about today or yesterday when there was a fair amount of browsing then,
 * about a site visited a lot this week, or about the time of day.
 */
export function headingFrom(pages: PageRecord[], now = Date.now(), pick: () => number = Math.random): string {
  const today = new Date(now).setHours(0, 0, 0, 0);
  const options: string[] = [timeOfDay(new Date(now).getHours())];

  const onToday = pages.filter((p) => p.lastVisit >= today && p.lastVisit <= now).length;
  const onYesterday = pages.filter((p) => p.lastVisit >= today - DAY && p.lastVisit < today).length;
  if (onToday >= 5) options.push('What did you see today?');
  if (onYesterday >= 5) options.push('Something from yesterday?');

  const visits = new Map<string, number>();
  for (const p of pages) {
    if (p.lastVisit <= now - 7 * DAY || !p.domain || SKIP.test(site(p))) continue;
    visits.set(site(p), (visits.get(site(p)) ?? 0) + p.visitCount);
  }
  const [top, count = 0] = [...visits].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (top && count >= 3 && top.length <= 24) options.push(`Something on ${top}?`);

  return options[Math.min(options.length - 1, Math.floor(pick() * options.length))]!;
}

function timeOfDay(hour: number): string {
  if (hour >= 5 && hour < 12) return 'What are you looking for this morning?';
  if (hour >= 12 && hour < 18) return 'What are you looking for?';
  if (hour >= 18 && hour < 23) return 'What are you looking for tonight?';
  return 'Up late? What are you looking for?';
}

