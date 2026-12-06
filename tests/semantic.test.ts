import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { clearArchive, closeArchive, deleteUrls, getAllPages, getAllVectors, getPage, getVisitsBetween, getVisitsForUrl, upsertPages } from '../lib/db';
import { EMBEDDING_MODEL, pageEmbeddingText, quantize, SemanticIndex, staleOrMissing, toRecord, type Embedder } from '../lib/embedding';
import { PageRefs } from '../lib/refs';
import { HistoryIndex } from '../lib/search';
import { SemanticSearch } from '../lib/semantic';
import { executeTool, type ToolContext } from '../lib/tools';
import type { PageRecord } from '../lib/types';

const unit = (...xs: number[]) => {
  const v = new Float32Array(384);
  xs.forEach((x, i) => (v[i] = x));
  const n = Math.hypot(...v);
  return v.map((x) => x / n);
};

afterEach(async () => {
  await clearArchive();
  await closeArchive();
});

describe('semantic index', () => {
  it('ranks by cosine similarity and drops weak matches', () => {
    const idx = new SemanticIndex([
      { url: 'a', v: quantize(unit(1, 0)), model: EMBEDDING_MODEL, key: '' },
      { url: 'b', v: quantize(unit(1, 1)), model: EMBEDDING_MODEL, key: '' },
      { url: 'c', v: quantize(unit(0, 1)), model: EMBEDDING_MODEL, key: '' },
      { url: 'old', v: quantize(unit(1, 0)), model: 'other-model', key: '' },
    ]);
    const hits = idx.search(unit(1, 0.1), () => true);
    expect(hits.map((h) => h.url)).toEqual(['a', 'b']); // c is orthogonal; old model ignored
    expect(idx.search(unit(1, 0.1), (u) => u !== 'a').map((h) => h.url)).toEqual(['b']);
  });

  it('re-embeds pages whose title changed', () => {
    const page: PageRecord = { url: 'https://x.com/a', title: 'Old', domain: 'x.com', lastVisit: 1, visitCount: 1 };
    const rec = toRecord(page, unit(1));
    expect(staleOrMissing([page], new Map([[page.url, rec]]))).toHaveLength(0);
    expect(staleOrMissing([{ ...page, title: 'New' }], new Map([[page.url, rec]]))).toHaveLength(1);
  });

  it('embeds title, site and readable path words, not ids', () => {
    const text = pageEmbeddingText({ url: 'https://corca.app/doc/8f3a9c2e1b7d4f60a5/quick-start', title: 'Quick Start', domain: 'corca.app' });
    expect(text).toBe('Quick Start · corca.app doc quick start');
  });

  it('builds and saves vectors, and deleting a page deletes its vector', async () => {
    await upsertPages([
      { url: 'https://a.com/', title: 'A', domain: 'a.com', lastVisit: 2, visitCount: 1 },
      { url: 'https://b.com/', title: 'B', domain: 'b.com', lastVisit: 1, visitCount: 1 },
    ]);
    const calls: string[][] = [];
    const fake: Embedder = { embed: async (t) => (calls.push(t), t.map(() => unit(1))) };
    const s = new SemanticSearch(fake);
    await s.sync(await getAllPages(), () => {});
    expect(s.index.size).toBe(2);
    expect(calls[0]?.[0]).toMatch(/^A ·/); // newest first

    // A second sync embeds nothing new.
    await new SemanticSearch(fake).sync(await getAllPages(), () => {});
    expect(calls).toHaveLength(1);

    await deleteUrls(['https://a.com/']);
    expect((await getAllVectors()).map((v) => v.url)).toEqual(['https://b.com/']);
  });
});

// The real model, from the files bundled with the extension.
const modelDir = resolve('public/models');
const haveModel = existsSync(resolve(modelDir, 'Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx'));

describe.skipIf(!haveModel)('semantic search with the bundled model', () => {
  let embedder: Embedder;
  beforeAll(async () => {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.allowRemoteModels = false;
    env.localModelPath = `${modelDir}/`;
    const extract = await pipeline('feature-extraction', EMBEDDING_MODEL, { dtype: 'q8' });
    embedder = {
      embed: async (texts) => {
        const out = await extract(texts, { pooling: 'mean', normalize: true });
        const d = out.dims[1]!;
        const data = out.data as Float32Array;
        return texts.map((_, i) => data.slice(i * d, (i + 1) * d));
      },
    };
  }, 60_000);

  it('finds the math editor from a vague description that shares no keywords with it', async () => {
    // Titles from a real history. Only "math editor" pages are the answer.
    await upsertPages(
      [
        ['https://corca.app/', 'Corca: Collaborative Math Editor'],
        ['https://x.com/PlanetScale/status/2107150359940764022', 'PlanetScale on X: "Recently, Shopify switched an integral part of their shopping cart system from Redis to MySQL'],
        ['https://elevenlabs.io/pricing/api', 'ElevenAPI Pricing for creators and businesses of all sizes'],
        ['https://www.youtube.com/watch?v=JMDQhvxYQ3U', 'How To Use OpenCode in Zed | Step by Step Guide for 2026! - YouTube'],
        ['https://www.reddit.com/r/codex/comments/1tdidyb/', 'Easy Steps to Activate Codex Remote Control on Windows : r/codex'],
        ['https://jellykit.site/tools/photo-editor/', 'Photo Editor | Jellykit'],
        ['https://www.youtube.com/results?search_query=honda+civic', 'honda civic type r india - YouTube'],
        ['https://www.amazon.com/dp/B0C9S88QV6/', 'Hypermedia Systems: Gross, Carson, Stepinski, Adam: Amazon.com: Books'],
      ].map(([url, title], i) => ({ url: url!, title: title!, domain: new URL(url!).hostname, lastVisit: 1_000 + i, visitCount: 1 })),
    );
    const pages = await getAllPages();
    const s = new SemanticSearch(embedder);
    await s.sync(pages, () => {});

    const ctx: ToolContext = {
      index: new HistoryIndex(pages),
      getVisitsBetween,
      getVisitsForUrl,
      excludedPatterns: [],
      refs: new PageRefs(),
      question: 'there was this math app which i visited, like where you could type integrals and all? which was the site?',
      semantic: async (texts, accept) => {
        const vs = await s.embedQueries(texts);
        return vs && vs.map((v) => s.index.search(v, accept));
      },
    };
    // The keywords the model chose last time, which found only the wrong pages.
    const out = await executeTool('search_history', JSON.stringify({ queries: ['integral calculator'] }), ctx);
    const first = out.text.split('\n')[0]!;
    expect(first).toContain('corca.app');
  }, 60_000);
});
