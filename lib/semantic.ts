import { deleteVectors, getAllVectors, putVectors } from './db';
import { pageEmbeddingText, SemanticIndex, staleOrMissing, toRecord, type Embedder } from './embedding';
import type { EmbedRequest, EmbedResponse } from './embed.worker';
import type { PageRecord } from './types';

/** The model's worker is shut down after this long unused, freeing its memory (~90 MB). */
const IDLE_MS = 60_000;

/** Embedder backed by the model running in a Web Worker, started on first use. */
export class WorkerEmbedder implements Embedder {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: Float32Array[]) => void; reject: (e: Error) => void }>();
  private idle: ReturnType<typeof setTimeout> | undefined;

  private get w(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./embed.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<EmbedResponse>) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        if ('error' in e.data) p.reject(new Error(e.data.error));
        else p.resolve(e.data.vectors);
        this.scheduleIdle();
      };
      this.worker.onerror = (e) => {
        for (const p of this.pending.values()) p.reject(new Error(e.message || 'The on-device model stopped'));
        this.pending.clear();
        this.terminate();
      };
    }
    return this.worker;
  }

  embed(texts: string[]): Promise<Float32Array[]> {
    clearTimeout(this.idle);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.w.postMessage({ id, texts } satisfies EmbedRequest);
    });
  }

  private scheduleIdle() {
    clearTimeout(this.idle);
    if (this.pending.size === 0) this.idle = setTimeout(() => this.terminate(), IDLE_MS);
  }

  terminate(): void {
    clearTimeout(this.idle);
    this.worker?.terminate();
    this.worker = null;
  }
}

export interface IndexProgress {
  done: number;
  total: number;
}

const BATCH = 32;
const QUERY_CACHE = 64;

/**
 * Keeps the semantic index in step with the archive: loads saved vectors,
 * embeds pages that are new or changed, and drops vectors of pages that are
 * gone. Runs while the side panel is open; progress is saved as it goes, so
 * closing the panel loses at most one batch.
 */
export class SemanticSearch {
  readonly index = new SemanticIndex();
  failed: string | null = null;
  private running: Promise<void> | null = null;
  private queries = new Map<string, Float32Array>();

  constructor(private embedder: Embedder & { terminate?: () => void }) {}

  get busy(): boolean {
    return this.running !== null;
  }

  /** Full pass: load saved vectors, embed what is missing, drop orphans. */
  sync(pages: PageRecord[], onProgress: (p: IndexProgress) => void, signal?: AbortSignal): Promise<void> {
    this.running ??= this.doSync(pages, onProgress, signal).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /** Embed pages that were added or changed since the last pass. */
  async update(pages: PageRecord[]): Promise<void> {
    await this.running;
    const todo = pages.filter((p) => this.index.isStale(p));
    if (todo.length) await this.embedBatches(todo, () => {});
  }

  remove(urls: string[]): void {
    this.index.remove(urls);
  }

  private async doSync(pages: PageRecord[], onProgress: (p: IndexProgress) => void, signal?: AbortSignal) {
    const saved = await getAllVectors();
    const live = new Set(pages.map((p) => p.url));
    const orphans = saved.filter((v) => !live.has(v.url)).map((v) => v.url);
    if (orphans.length) await deleteVectors(orphans);
    this.index.upsert(saved.filter((v) => live.has(v.url)));

    // Newest pages first: they are the ones most likely to be asked about.
    const todo = staleOrMissing(pages, new Map(saved.map((v) => [v.url, v]))).sort((a, b) => b.lastVisit - a.lastVisit);
    await this.embedBatches(todo, onProgress, signal);
  }

  private async embedBatches(todo: PageRecord[], onProgress: (p: IndexProgress) => void, signal?: AbortSignal) {
    for (let i = 0; i < todo.length; i += BATCH) {
      if (signal?.aborted || this.failed) return;
      onProgress({ done: i, total: todo.length });
      const batch = todo.slice(i, i + BATCH);
      try {
        const vectors = await this.embedder.embed(batch.map(pageEmbeddingText));
        const records = batch.map((p, j) => toRecord(p, vectors[j]!));
        await putVectors(records);
        this.index.upsert(records);
      } catch (err) {
        this.failed = err instanceof Error ? err.message : String(err);
        return;
      }
    }
    onProgress({ done: todo.length, total: todo.length });
  }

  /** Embed search phrasings (cached: the same words are often searched twice); null if the model can't run. */
  async embedQueries(texts: string[]): Promise<Float32Array[] | null> {
    if (this.failed || this.index.size === 0 || texts.length === 0) return null;
    const missing = [...new Set(texts.filter((t) => !this.queries.has(t)))];
    if (missing.length) {
      try {
        const vectors = await this.embedder.embed(missing);
        missing.forEach((t, i) => this.queries.set(t, vectors[i]!));
        // Oldest first in a Map: trim from the front.
        for (const k of this.queries.keys()) {
          if (this.queries.size <= QUERY_CACHE) break;
          this.queries.delete(k);
        }
      } catch (err) {
        this.failed = err instanceof Error ? err.message : String(err);
        return null;
      }
    }
    return texts.map((t) => this.queries.get(t)!);
  }

  dispose(): void {
    this.embedder.terminate?.();
  }
}
