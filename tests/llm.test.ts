import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatCompletion } from '../lib/llm';
import { DEFAULT_SETTINGS } from '../lib/settings';

vi.mock('wxt/browser', () => ({ browser: {} }));

/** A streamed response with one tool call and no reasoning. */
function toolCallStream(): Response {
  const chunks = [
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'search_history', arguments: '{"queries":["x"]}' } }] } }] },
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
  ];
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
  return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
}

const ask = (overrides: Partial<typeof DEFAULT_SETTINGS>) =>
  chatCompletion({ ...DEFAULT_SETTINGS, apiKey: 'test', ...overrides }, [{ role: 'user', content: 'hi' }]);

describe('chatCompletion', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('keeps an empty reasoning_content on a tool turn with thinking on, which DeepSeek requires', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => toolCallStream()));
    const { message } = await ask({ reasoningEffort: 'low', baseUrl: 'https://api.deepseek.com' });
    expect(message.tool_calls).toHaveLength(1);
    expect(message.reasoning_content).toBe('');
  });

  it('adds no reasoning_content with thinking off or for other providers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => toolCallStream()));
    expect((await ask({ reasoningEffort: 'none', baseUrl: 'https://api.deepseek.com' })).message.reasoning_content).toBeUndefined();
    expect((await ask({ reasoningEffort: 'low', baseUrl: 'https://api.example.com/v1' })).message.reasoning_content).toBeUndefined();
  });
});
