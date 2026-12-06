import type { ToolDefinition } from './tools';
import type { Settings } from './types';

/**
 * Minimal streaming client for OpenAI-compatible chat completions (DeepSeek by
 * default). Plain fetch + SSE parsing keeps it provider-neutral and tiny.
 */

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | {
      role: 'assistant';
      content: string | null;
      /** DeepSeek thinking mode. Must be sent back on later requests that carry tools. */
      reasoning_content?: string | null;
      tool_calls?: ToolCall[];
    }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  /** DeepSeek: input tokens served from the context cache (billed at a small fraction). */
  prompt_cache_hit_tokens?: number;
  /** OpenAI-style name for the same thing. */
  prompt_tokens_details?: { cached_tokens?: number };
  completion_tokens_details?: { reasoning_tokens?: number };
}

export interface ChatResult {
  message: Extract<ChatMessage, { role: 'assistant' }>;
  finishReason: string;
  usage?: Usage;
}

/** Streamed pieces, for live rendering. */
export type ChatDelta = { kind: 'reasoning' | 'content'; text: string };

export interface ChatOptions {
  tools?: ToolDefinition[];
  toolChoice?: 'auto' | 'none';
  signal?: AbortSignal;
  onDelta?: (d: ChatDelta) => void;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export function chatUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
}

const HINTS: Record<number, string> = {
  400: 'The provider rejected the request.',
  401: 'The API key was rejected. Check it in Settings.',
  402: 'Your API account is out of balance.',
  422: 'The provider rejected a parameter. Check the model name in Settings.',
  429: 'Rate limited. Try again in a moment.',
  500: 'The provider had an error. Try again.',
  503: 'The provider is overloaded. Try again shortly.',
};

/** One retry for transient failures (429/5xx), after a short pause. */
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

export async function chatCompletion(settings: Settings, messages: ChatMessage[], opts: ChatOptions = {}): Promise<ChatResult> {
  if (!settings.apiKey) throw new LlmError('Add your API key in Settings to ask questions.');

  const body: Record<string, unknown> = {
    model: settings.model,
    messages,
    stream: true,
    stream_options: { include_usage: true },
    reasoning_effort: settings.reasoningEffort,
    // Answers here are a few sentences. The cap stops a runaway generation
    // from costing much; thinking needs room for its reasoning as well.
    max_tokens: settings.reasoningEffort === 'none' ? 1500 : 8000,
  };
  // DeepSeek turns thinking on unless told otherwise; other providers may reject the field.
  if (settings.reasoningEffort === 'none' && isDeepSeek(settings.baseUrl)) {
    body.thinking = { type: 'disabled' };
  }
  if (opts.tools?.length) {
    body.tools = opts.tools;
    body.tool_choice = opts.toolChoice ?? 'auto';
  }

  let res: Response | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await fetch(chatUrl(settings.baseUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey}` },
        body: JSON.stringify(body),
        signal: opts.signal,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      throw new LlmError(`Couldn't reach ${hostOf(settings.baseUrl)}. Check your connection.`);
    }
    if (res.ok || !RETRYABLE.has(res.status) || attempt === 1) break;
    await sleep(res.status === 429 ? 2000 : 800, opts.signal);
  }
  if (!res!.ok) {
    let detail = '';
    try {
      detail = ((await res!.json()) as { error?: { message?: string } }).error?.message ?? '';
    } catch {
      /* not JSON */
    }
    throw new LlmError([HINTS[res!.status] ?? `Error ${res!.status}.`, detail].filter(Boolean).join(' '), res!.status);
  }
  const result = await readStream(res!, opts);
  // With thinking on, DeepSeek wants reasoning_content back on every
  // tool-calling turn, even one that produced none: a missing field is a 400.
  const m = result.message;
  if (m.tool_calls && m.reasoning_content === undefined && settings.reasoningEffort !== 'none' && isDeepSeek(settings.baseUrl)) {
    m.reasoning_content = '';
  }
  return result;
}

/** Parse an SSE chat stream into one assistant message, reporting text as it arrives. */
export async function readStream(res: Response, opts: Pick<ChatOptions, 'onDelta'>): Promise<ChatResult> {
  let content = '';
  let reasoning = '';
  let finishReason = 'stop';
  let usage: Usage | undefined;
  const calls: ToolCall[] = [];

  const handle = (data: string) => {
    if (data === '[DONE]') return;
    let chunk: {
      choices?: Array<{
        delta?: {
          content?: string | null;
          reasoning_content?: string | null;
          tool_calls?: Array<{ index: number; id?: string; function?: { name?: string; arguments?: string } }>;
        };
        finish_reason?: string | null;
      }>;
      usage?: Usage;
    };
    try {
      chunk = JSON.parse(data);
    } catch {
      return;
    }
    if (chunk.usage) usage = chunk.usage;
    const choice = chunk.choices?.[0];
    if (!choice) return;
    const d = choice.delta ?? {};
    if (d.reasoning_content) {
      reasoning += d.reasoning_content;
      opts.onDelta?.({ kind: 'reasoning', text: d.reasoning_content });
    }
    if (d.content) {
      content += d.content;
      opts.onDelta?.({ kind: 'content', text: d.content });
    }
    for (const t of d.tool_calls ?? []) {
      const c = (calls[t.index] ??= { id: '', type: 'function', function: { name: '', arguments: '' } });
      if (t.id) c.id = t.id;
      if (t.function?.name) c.function.name += t.function.name;
      if (t.function?.arguments) c.function.arguments += t.function.arguments;
    }
    if (choice.finish_reason) finishReason = choice.finish_reason;
  };

  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith('data:')) handle(line.slice(5).trim());
    }
  }
  if (buf.trim().startsWith('data:')) handle(buf.trim().slice(5).trim());

  const toolCalls = calls.filter((c) => c && c.function.name);
  return {
    message: {
      role: 'assistant',
      content: content || null,
      reasoning_content: reasoning || undefined,
      tool_calls: toolCalls.length ? toolCalls : undefined,
    },
    finishReason,
    usage,
  };
}

/** DeepSeek's own API, where `thinking` is understood. */
export function isDeepSeek(baseUrl: string): boolean {
  try {
    return /(^|\.)deepseek\.com$/.test(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'the provider';
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(signal.reason);
    });
  });
}
