/// <reference lib="webworker" />
import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import { EMBEDDING_MODEL } from './embedding';
// The ONNX runtime, bundled as extension files (Vite emits them into /assets).
import ortMjsUrl from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url';
import ortWasmUrl from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url';

/**
 * Runs the embedding model off the UI thread. Everything is loaded from the
 * extension's own files: the model from /models, the ONNX runtime from /assets.
 * Remote loading is switched off, so this never contacts a server.
 */

const origin = self.location.origin; // chrome-extension://<id>
env.allowRemoteModels = false;
env.allowLocalModels = true;
// Root-relative, not a full URL: transformers 4.3 skips its local file check for http(s) URLs.
env.localModelPath = '/models/';
env.useBrowserCache = false; // files are already local
env.useWasmCache = false; // it would load the runtime from a blob: URL, which the extension CSP blocks
const onnx = env.backends.onnx;
if (onnx.wasm) {
  onnx.wasm.wasmPaths = {
    mjs: new URL(ortMjsUrl, origin).href,
    wasm: new URL(ortWasmUrl, origin).href,
  };
  onnx.wasm.numThreads = 1; // threads need cross-origin isolation, which extension pages don't have
}

let extractor: Promise<FeatureExtractionPipeline> | null = null;
const load = () =>
  (extractor ??= pipeline('feature-extraction', EMBEDDING_MODEL, { dtype: 'q8', device: 'wasm' }) as Promise<FeatureExtractionPipeline>);

export type EmbedRequest = { id: number; texts: string[] };
export type EmbedResponse = { id: number; vectors: Float32Array[] } | { id: number; error: string };

self.onmessage = async (e: MessageEvent<EmbedRequest>) => {
  const { id, texts } = e.data;
  try {
    const out = await (await load())(texts, { pooling: 'mean', normalize: true });
    const dims = out.dims[1]!;
    const data = out.data as Float32Array;
    const vectors = texts.map((_, i) => data.slice(i * dims, (i + 1) * dims));
    (self as unknown as Worker).postMessage({ id, vectors } satisfies EmbedResponse, vectors.map((v) => v.buffer));
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) } satisfies EmbedResponse);
  }
};
