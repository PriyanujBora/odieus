import type { PageRecord, VectorRecord } from './types';

/**
 * On-device semantic search. Pages are embedded with a small sentence model
 * bundled in the extension (public/models), so no text leaves the device and
 * no server is contacted. Vectors are unit length and stored as int8.
 */

export const EMBEDDING_MODEL = 'Xenova/all-MiniLM-L6-v2';
export const EMBEDDING_DIMS = 384;
/**
 * Cosine similarity below which a page is not a semantic match. Measured on
 * real history titles: related pages score ~0.38-0.65; unrelated ones stay
 * under ~0.34 even when they share a word with the question.
 */
export const MIN_SIMILARITY = 0.35;

export interface Embedder {
  /** Unit-length vectors, one per text. */
  embed(texts: string[]): Promise<Float32Array[]>;
}

/** What gets embedded for a page: its title, site and path words, and the start of saved text. */
export function pageEmbeddingText(page: Pick<PageRecord, 'url' | 'title' | 'domain' | 'text'>): string {
  let path = '';
  try {
    path = decodeURIComponent(new URL(page.url).pathname)
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .replace(/\b[\p{N}a-f]{12,}\b/giu, ' ') // ids and hashes say nothing
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    /* keep empty */
  }
  const site = page.domain.replace(/^www\./, '');
  const text = page.text ? ` ${page.text.replace(/\s+/g, ' ').slice(0, 300)}` : '';
  return `${page.title || site} · ${site} ${path}${text}`.slice(0, 600);
}

/** FNV-1a hash, to notice when a page's embedding text changed. */
export function textKey(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function quantize(v: Float32Array): Int8Array {
  const out = new Int8Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = Math.max(-127, Math.min(127, Math.round(v[i]! * 127)));
  return out;
}

/** Pages that need (re-)embedding: new, changed, or embedded by another model. */
export function staleOrMissing(pages: PageRecord[], vectors: Map<string, VectorRecord>): PageRecord[] {
  return pages.filter((p) => {
    const v = vectors.get(p.url);
    return !v || v.model !== EMBEDDING_MODEL || v.key !== textKey(pageEmbeddingText(p));
  });
}

export function toRecord(page: PageRecord, vector: Float32Array): VectorRecord {
  return { url: page.url, v: quantize(vector), model: EMBEDDING_MODEL, key: textKey(pageEmbeddingText(page)) };
}

/** Brute-force nearest neighbours over int8 vectors: ~10 ms for 20,000 pages. */
export class SemanticIndex {
  private vectors = new Map<string, Int8Array>();
  /** Text hash per page, to tell when a page needs embedding again. */
  private keys = new Map<string, string>();

  constructor(records: VectorRecord[] = []) {
    this.upsert(records);
  }

  get size(): number {
    return this.vectors.size;
  }

  upsert(records: VectorRecord[]): void {
    for (const r of records) {
      if (r.model !== EMBEDDING_MODEL) continue;
      this.vectors.set(r.url, r.v);
      this.keys.set(r.url, r.key);
    }
  }

  remove(urls: string[]): void {
    for (const u of urls) {
      this.vectors.delete(u);
      this.keys.delete(u);
    }
  }

  has(url: string): boolean {
    return this.vectors.has(url);
  }

  /** True if the page is missing or its text changed since it was embedded. */
  isStale(page: PageRecord): boolean {
    return this.keys.get(page.url) !== textKey(pageEmbeddingText(page));
  }

  /** Pages most similar to the query vector, best first, above MIN_SIMILARITY. */
  search(query: Float32Array, accept: (url: string) => boolean, limit = 50): Array<{ url: string; similarity: number }> {
    const found: Array<{ url: string; similarity: number }> = [];
    for (const [url, v] of this.vectors) {
      let dot = 0;
      for (let i = 0; i < v.length; i++) dot += v[i]! * query[i]!;
      const similarity = dot / 127;
      if (similarity >= MIN_SIMILARITY && accept(url)) found.push({ url, similarity });
    }
    return found.sort((a, b) => b.similarity - a.similarity).slice(0, limit);
  }
}
