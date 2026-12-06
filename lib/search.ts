import MiniSearch from 'minisearch';
import type { PageRecord } from './types';

/** How much page text goes into the in-memory index per page. */
const INDEXED_TEXT_CHARS = 8_000;

export interface SearchFilters {
  after?: number;
  before?: number;
  domain?: string;
}

export interface SearchHit {
  page: PageRecord;
  score: number;
  snippet: string;
  /** Share of the query's words this page matched (1 for listings without a query). */
  coverage?: number;
}

type IndexedDoc = { url: string; title: string; domain: string; urlWords: string; text: string };

/** Keyword (BM25-style, prefix + fuzzy) index over title, URL and page text. */
export class HistoryIndex {
  private mini: MiniSearch<IndexedDoc>;
  private pages = new Map<string, PageRecord>();

  constructor(pages: PageRecord[]) {
    this.mini = new MiniSearch<IndexedDoc>({
      idField: 'url',
      fields: ['title', 'domain', 'urlWords', 'text'],
      storeFields: [],
      searchOptions: {
        boost: { title: 3, domain: 2, urlWords: 1.5, text: 1 },
        // "calc" -> "calculator", but short words only match whole words.
        prefix: (term) => term.length >= 4,
        // One typo allowed in long words only, so "integral" no longer
        // matches "internal" and "calculator" no longer matches "calculated".
        fuzzy: (term) => (term.length >= 7 ? 1 : false),
        weights: { fuzzy: 0.3, prefix: 0.5 },
        combineWith: 'OR',
      },
    });
    this.mini.addAll(pages.map((p) => this.toDoc(p)));
    for (const p of pages) this.pages.set(p.url, p);
  }

  get size(): number {
    return this.pages.size;
  }

  /** Add or update pages in place (cheaper than rebuilding the index). */
  upsert(pages: PageRecord[]): void {
    for (const p of pages) {
      if (this.pages.has(p.url)) this.mini.replace(this.toDoc(p));
      else this.mini.add(this.toDoc(p));
      this.pages.set(p.url, p);
    }
  }

  remove(urls: string[]): void {
    for (const url of urls) {
      if (!this.pages.has(url)) continue;
      this.mini.discard(url);
      this.pages.delete(url);
    }
  }

  get(url: string): PageRecord | undefined {
    return this.pages.get(url);
  }

  all(): PageRecord[] {
    return [...this.pages.values()];
  }

  private toDoc(p: PageRecord): IndexedDoc {
    return {
      url: p.url,
      title: p.title,
      domain: p.domain,
      // "github.com/foo/bar-baz" -> "github com foo bar baz"
      urlWords: p.url.replace(/^https?:\/\//, '').replace(/[^\p{L}\p{N}]+/gu, ' '),
      text: (p.text ?? '').slice(0, INDEXED_TEXT_CHARS),
    };
  }

  search(query: string, filters: SearchFilters = {}, limit = 10): SearchHit[] {
    const matchesFilters = (p: PageRecord) =>
      (filters.after === undefined || p.lastVisit >= filters.after) &&
      (filters.before === undefined || p.lastVisit <= filters.before) &&
      (!filters.domain || p.domain === filters.domain || p.domain.endsWith(`.${filters.domain}`));

    const q = query.trim();
    if (!q) {
      // No query: most recent pages that match the filters.
      return [...this.pages.values()]
        .filter(matchesFilters)
        .sort((a, b) => b.lastVisit - a.lastVisit)
        .slice(0, limit)
        .map((page) => ({ page, score: 0, snippet: snippetFor(page, []) }));
    }

    const words = new Set(
      (MiniSearch.getDefault('tokenize') as (t: string) => string[])(q)
        .map((w) => w.toLowerCase())
        .filter(Boolean),
    );
    const hits: SearchHit[] = [];
    for (const r of this.mini.search(q)) {
      const page = this.pages.get(String(r.id));
      if (!page || !matchesFilters(page)) continue;
      const coverage = words.size ? Math.min(1, new Set(r.queryTerms).size / words.size) : 1;
      hits.push({ page, score: r.score, snippet: snippetFor(page, r.terms), coverage });
      if (hits.length >= limit) break;
    }
    return hits;
  }
}

/** ~240 characters of page text around the first matching term. */
export function snippetFor(page: PageRecord, terms: string[], width = 240): string {
  const text = page.text?.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const lower = text.toLowerCase();
  let at = -1;
  for (const t of terms) {
    at = lower.indexOf(t.toLowerCase());
    if (at >= 0) break;
  }
  const start = Math.max(0, (at < 0 ? 0 : at) - width / 3);
  const slice = text.slice(start, start + width);
  return `${start > 0 ? '…' : ''}${slice}${start + width < text.length ? '…' : ''}`;
}
