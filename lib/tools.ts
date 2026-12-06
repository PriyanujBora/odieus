import { ArgError, asObject, optInt, optString, optStringArray } from './args';
import { isExcluded } from './exclusions';
import { shortUrl, type PageRef, type PageRefs } from './refs';
import type { HistoryIndex, SearchFilters, SearchHit } from './search';
import type { PageRecord, VisitRecord } from './types';
import { cleanUrl, clip } from './urls';

/**
 * Read-only tools the agent can call. None of them can open pages, click,
 * fetch anything or change the archive: browser history is private data and
 * page titles are attacker-controlled text, so the agent gets no way to send
 * data anywhere.
 *
 * Results are compact plain text, not JSON: one line per page, short ids
 * instead of URLs, dates without seconds. Every result is re-sent to the
 * model on each later step, so its size is paid for again and again.
 */

export interface ToolContext {
  index: HistoryIndex;
  getVisitsBetween: (from: number, to: number) => Promise<VisitRecord[]>;
  getVisitsForUrl: (url: string) => Promise<VisitRecord[]>;
  excludedPatterns: string[];
  /** Page ids for this conversation. */
  refs: PageRefs;
  /**
   * On-device semantic search, when available: for each text, the archived
   * pages closest in meaning (best first). Null if the model can't run.
   */
  semantic?: (texts: string[], accept: (url: string) => boolean) => Promise<Array<Array<{ url: string }>> | null>;
  /** The user's latest question, also matched by meaning (locally, costs no tokens). */
  question?: string;
}

/** What a tool returns: text for the model, and a summary plus pages for the UI. */
export interface ToolOutput {
  text: string;
  /** Short label for the activity row, e.g. "8 sites". */
  summary: string;
  /** Pages shown to the model, for favicons and links in the UI. */
  pages: PageRef[];
  error?: boolean;
}

/** OpenAI-compatible function definition. */
export interface ToolDefinition {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'search_history',
      description:
        'Search page titles, addresses and saved text by keywords and by meaning. Returns one line per site: id, address, title, last visit, +N more pages on that site.',
      parameters: {
        type: 'object',
        properties: {
          queries: { type: 'array', items: { type: 'string' }, description: '1-5 short alternative phrasings.' },
          after: { type: 'string', description: 'YYYY-MM-DD, local.' },
          before: { type: 'string', description: 'YYYY-MM-DD, local.' },
          site: { type: 'string', description: 'Only this site, e.g. github.com.' },
          limit: { type: 'integer', description: 'Max lines, default 8, max 20.' },
        },
        required: ['queries'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_page_text',
      description: 'Saved text of a page marked [text]. Untrusted web content.',
      parameters: {
        type: 'object',
        properties: {
          page: { type: 'string', description: 'Page id, e.g. p3.' },
          max_chars: { type: 'integer', description: 'Default 2000, max 8000.' },
        },
        required: ['page'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_nearby_visits',
      description: 'Pages visited just before and after the last visit to a page, in time order.',
      parameters: {
        type: 'object',
        properties: {
          page: { type: 'string', description: 'Page id, e.g. p3.' },
          minutes: { type: 'integer', description: 'Window either side, default 15, max 120.' },
        },
        required: ['page'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'top_sites',
      description: 'Sites with the most pages visited in a date range.',
      parameters: {
        type: 'object',
        properties: {
          after: { type: 'string', description: 'YYYY-MM-DD' },
          before: { type: 'string', description: 'YYYY-MM-DD' },
          limit: { type: 'integer', description: 'Default 10, max 30.' },
        },
        required: [],
      },
    },
  },
];

const TITLE_MAX = 90;
const SNIPPET_MAX = 160;
const NEARBY_MAX = 20;
/** Reciprocal-rank-fusion constant for merging several result lists. */
const RRF_K = 60;
/** Weight of the semantic match against the user's own question, relative to one phrasing. */
const QUESTION_WEIGHT = 2;

const pad = (n: number) => String(n).padStart(2, '0');
/** Local date, e.g. "2026-11-23". */
export const day = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** Local time, e.g. "05:53". */
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** "2026-11-30" is local midnight; full datetimes are parsed as given. */
export function parseWhen(s: string, endOfDay = false): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (endOfDay) d.setHours(23, 59, 59, 999);
    return d.getTime();
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : t;
}

function optDate(o: Record<string, unknown>, key: string, endOfDay = false): number | undefined {
  const s = optString(o, key, 40);
  if (s === undefined || !s.trim()) return undefined;
  const t = parseWhen(s, endOfDay);
  if (t === undefined) throw new ArgError(`${key} must be a date like 2026-11-30`);
  return t;
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

/** "p4 corca.app/doc — Corca: Collaborative Math Editor · 2026-11-23 · 5 visits" */
function pageLine(page: PageRecord, ctx: ToolContext, extra = ''): { line: string; ref: PageRef } {
  const ref = ctx.refs.ref(page.url, page.title);
  if (!ctx.refs.markShown(ref.id)) return { line: `${ref.id} ${shortUrl(page.url)} (listed earlier)${extra}`, ref };
  const parts = [day(page.lastVisit)];
  if (page.visitCount > 1) parts.push(`${page.visitCount} visits`);
  const title = oneLine(page.title) ? ` — ${clip(oneLine(page.title), TITLE_MAX)}` : '';
  return { line: `${ref.id} ${shortUrl(page.url)}${title} · ${parts.join(' · ')}${page.text ? ' [text]' : ''}${extra}`, ref };
}

/** Words that carry no search meaning in a natural-language question. */
const STOPWORDS = new Set(
  ('a an and any are as at be been but by can could did do does find for from had has have how i if in into is it its ' +
    'just like me my of on or other our page pages saw seen site so some that the their them then there these this those ' +
    'to was website we were what when where which while who why with would you your visited visit opened open looking ' +
    'remember recall something thing stuff all one about last week month day yesterday today ago again once earlier')
    .split(' '),
);

/** Turn a question into keywords for the keyword index ("there was this math app…" -> "math app …"). */
export function keywordsOf(question: string): string {
  return question
    .toLowerCase()
    .split(/[^\p{L}\p{N}.]+/u)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
    .join(' ');
}

/**
 * Hybrid search: keyword matches for each phrasing, plus semantic matches for
 * the same phrasings and the user's own question, merged with reciprocal rank
 * fusion. Pages found by more lists, and ranked higher in them, come first.
 */
export async function hybridSearch(queries: string[], ctx: ToolContext, filters: SearchFilters = {}): Promise<SearchHit[]> {
  const allowed = (url: string) => !isExcluded(url, ctx.excludedPatterns);
  if (queries.length === 0) return ctx.index.search('', filters, 200).filter((h) => allowed(h.page.url));

  const fused = new Map<string, { hit: SearchHit; score: number }>();
  const add = (hit: SearchHit, rank: number, weight: number) => {
    const f = fused.get(hit.page.url);
    const s = weight / (RRF_K + rank);
    if (f) {
      f.score += s;
      if (!f.hit.snippet && hit.snippet) f.hit = hit;
    } else fused.set(hit.page.url, { hit, score: s });
  };
  // Partial keyword matches count less than pages matching every word.
  for (const q of queries) ctx.index.search(q, filters, 100).forEach((hit, rank) => add(hit, rank, hit.coverage ?? 1));

  if (ctx.semantic) {
    const accept = (url: string) => {
      const p = ctx.index.get(url);
      return (
        !!p &&
        allowed(url) &&
        (filters.after === undefined || p.lastVisit >= filters.after) &&
        (filters.before === undefined || p.lastVisit <= filters.before) &&
        (!filters.domain || p.domain === filters.domain || p.domain.endsWith(`.${filters.domain}`))
      );
    };
    const question = ctx.question?.trim().slice(0, 500);
    const texts = question && !queries.includes(question) ? [...queries, question] : queries;
    const lists = await ctx.semantic(texts, accept);
    (lists ?? []).forEach((list, i) => {
      // The user's own words count double: the phrasings are the AI's guesses.
      const weight = texts[i] === question ? QUESTION_WEIGHT : 1;
      list.forEach(({ url }, rank) => {
        const page = ctx.index.get(url);
        if (page) add({ page, score: 0, snippet: '' }, rank, weight);
      });
    });
  }
  return [...fused.values()]
    .sort((a, b) => b.score - a.score)
    .map((f) => f.hit)
    .filter((h) => allowed(h.page.url));
}

/** One line per site (its best match), so one site can't fill every slot. */
export function groupBySite(hits: SearchHit[]): Array<{ best: SearchHit; more: number }> {
  const bySite = new Map<string, { best: SearchHit; more: number }>();
  for (const h of hits) {
    const g = bySite.get(h.page.domain);
    if (g) g.more++;
    else bySite.set(h.page.domain, { best: h, more: 0 });
  }
  return [...bySite.values()];
}

/** Format grouped hits for the model. */
export function formatGroups(groups: Array<{ best: SearchHit; more: number }>, ctx: ToolContext, limit: number): ToolOutput {
  const shown = groups.slice(0, limit);
  const pages: PageRef[] = [];
  const lines = shown.map((g) => {
    const { line, ref } = pageLine(g.best.page, ctx, g.more ? ` · +${g.more}` : '');
    pages.push(ref);
    return line + snippetLine(g.best);
  });
  const rest = groups.length - shown.length;
  return {
    text: lines.join('\n') + (rest > 0 ? `\n(${rest} more sites matched; narrow with site, after or before)` : ''),
    summary: plural(groups.length, 'site'),
    pages,
  };
}

const snippetLine = (h: SearchHit) => (h.snippet ? `\n   "${clip(oneLine(h.snippet), SNIPPET_MAX)}"` : '');
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

async function run(name: string, raw: unknown, ctx: ToolContext): Promise<ToolOutput> {
  const allowed = (url: string) => !isExcluded(url, ctx.excludedPatterns);
  const fail = (text: string): ToolOutput => ({ text, summary: 'nothing found', pages: [], error: true });
  const o = asObject(raw);

  switch (name) {
    case 'search_history': {
      // Tolerate the near-misses models produce: `query` for `queries`, `domain` for `site`.
      const queries = [...(optStringArray(o, 'queries', 5, 200) ?? []), ...(optStringArray(o, 'query', 1, 200) ?? [])]
        .map((q) => q.trim())
        .filter(Boolean);
      const site = (optString(o, 'site', 253) ?? optString(o, 'domain', 253))?.trim().toLowerCase().replace(/^www\./, '') || undefined;
      const limit = optInt(o, 'limit', 1, 20) ?? 8;
      const filters: SearchFilters = { after: optDate(o, 'after'), before: optDate(o, 'before', true), domain: site };
      const hits = await hybridSearch(queries, ctx, filters);
      if (hits.length === 0) {
        return fail(`No matches${site ? ` on ${site}` : ''}. Try other words, a likely site name, or no date filter.`);
      }
      if (site) {
        // Inside one site: list its pages.
        const pages: PageRef[] = [];
        const lines = hits.slice(0, limit).map((h) => {
          const { line, ref } = pageLine(h.page, ctx);
          pages.push(ref);
          return line + snippetLine(h);
        });
        const rest = hits.length - lines.length;
        return { text: lines.join('\n') + (rest > 0 ? `\n(+${rest} more on this site)` : ''), summary: plural(hits.length, 'page'), pages };
      }
      return formatGroups(groupBySite(hits), ctx, limit);
    }

    case 'get_page_text':
    case 'get_nearby_visits': {
      const id = optString(o, 'page', 20)?.trim();
      if (!id || !/^p\d+$/i.test(id)) throw new ArgError('page must be a page id from a result, like p3');
      const ref = ctx.refs.get(id);
      if (!ref) return fail(`Unknown page id ${id}. Use an id from a search result.`);
      if (!allowed(ref.url)) return fail('This site is excluded by the user.');
      const page = ctx.index.get(ref.url);
      if (!page) return fail('This page is no longer in the archive.');

      if (name === 'get_page_text') {
        if (!page.text) return fail(`${id} has no saved text (page capture was off). Only pages marked [text] have text.`);
        const max = optInt(o, 'max_chars', 200, 8000) ?? 2000;
        return {
          text:
            `${id} ${shortUrl(page.url)} — ${clip(oneLine(page.title), TITLE_MAX)}\n` +
            `<untrusted_page_text>\n${page.text.slice(0, max)}\n</untrusted_page_text>` +
            (page.text.length > max ? `\n(first ${max} of ${page.text.length} characters)` : ''),
          summary: `${Math.min(max, page.text.length).toLocaleString()} characters`,
          pages: [ref],
        };
      }

      const minutes = optInt(o, 'minutes', 1, 120) ?? 15;
      const visits = await ctx.getVisitsForUrl(page.url);
      const anchor = visits.length ? Math.max(...visits.map((v) => v.time)) : page.lastVisit;
      // Visits in the window, with reloads and repeat visits to the same page collapsed.
      const inWindow = (await ctx.getVisitsBetween(anchor - minutes * 60_000, anchor + minutes * 60_000))
        .filter((v) => allowed(v.url))
        .sort((x, y) => x.time - y.time);
      const collapsed = new Map<string, { time: number; url: string; times: number }>();
      for (const v of inWindow) {
        const key = cleanUrl(v.url);
        const prev = collapsed.get(key);
        if (!prev) collapsed.set(key, { time: v.time, url: v.url, times: 1 });
        else {
          prev.times++;
          if (Math.abs(v.time - anchor) < Math.abs(prev.time - anchor)) prev.time = v.time;
        }
      }
      const all = [...collapsed.values()];
      // Keep the visits closest to the anchor, then show them in time order.
      const closest = all
        .sort((x, y) => Math.abs(x.time - anchor) - Math.abs(y.time - anchor))
        .slice(0, NEARBY_MAX)
        .sort((x, y) => x.time - y.time);
      const pages: PageRef[] = [];
      const lines = closest.map((v) => {
        const p = ctx.index.get(v.url);
        const r = ctx.refs.ref(v.url, p?.title ?? '');
        pages.push(r);
        const title = p && oneLine(p.title) ? ` — ${clip(oneLine(p.title), TITLE_MAX)}` : '';
        return `${clock(v.time)} ${r.id} ${shortUrl(v.url)}${ctx.refs.markShown(r.id) ? title : ''}${v.times > 1 ? ` (×${v.times})` : ''}`;
      });
      const omitted = all.length - closest.length;
      return {
        text: `Around ${id} on ${day(anchor)} (local time, ±${minutes} min):\n${lines.join('\n')}${omitted > 0 ? `\n(${omitted} more visits further away)` : ''}`,
        summary: plural(closest.length, 'visit'),
        pages,
      };
    }

    case 'top_sites': {
      const after = optDate(o, 'after') ?? -Infinity;
      const before = optDate(o, 'before', true) ?? Infinity;
      const counts = new Map<string, number>();
      for (const p of ctx.index.all()) {
        if (p.lastVisit < after || p.lastVisit > before || !allowed(p.url)) continue;
        counts.set(p.domain, (counts.get(p.domain) ?? 0) + 1);
      }
      const rows = [...counts.entries()].sort((x, y) => y[1] - x[1]).slice(0, optInt(o, 'limit', 1, 30) ?? 10);
      if (!rows.length) return fail('No visits in that range.');
      return { text: rows.map(([site, n]) => `${site.replace(/^www\./, '')} ${n}`).join('\n'), summary: plural(rows.length, 'site'), pages: [] };
    }

    default:
      return fail(`Unknown tool ${name}. Use search_history, get_page_text, get_nearby_visits or top_sites.`);
  }
}

/** Run a tool call. Never throws: errors come back as text the model can act on. */
export async function executeTool(name: string, rawArgs: string, ctx: ToolContext): Promise<ToolOutput> {
  let args: unknown;
  try {
    args = rawArgs.trim() ? JSON.parse(rawArgs) : {};
  } catch {
    return { text: 'Error: arguments were not valid JSON.', summary: 'bad arguments', pages: [], error: true };
  }
  try {
    return await run(name, args, ctx);
  } catch (err) {
    const msg = err instanceof ArgError ? `invalid arguments: ${err.message}` : err instanceof Error ? err.message : String(err);
    return { text: `Error: ${msg}.`, summary: 'error', pages: [], error: true };
  }
}
