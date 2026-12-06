/**
 * Shared by the end-to-end checks: test sites served locally under *.test
 * names, and a local stand-in for the AI provider that speaks the
 * OpenAI-compatible streaming API. Nothing leaves the machine.
 */
import { createServer } from 'node:http';

export const PORT = 5918;
export const API = `http://api.provider.test:${PORT}/v1`;

export const SITES = [
  ['corca.test/doc', 'Corca: Collaborative Math Editor'],
  ['wiris.test/en/mathtype', 'MathType Equation Editor | Wiris'],
  ['desmos.test/calculator', 'Desmos | Graphing Calculator'],
  ['stripe-docs.test/api', 'Stripe API Reference'],
  ['stripe-docs.test/payments/checkout', 'Stripe Checkout | Stripe Documentation'],
  ['booking.test/hotel/taj-fort-aguada', 'Taj Fort Aguada Resort & Spa, Goa – Booking.com'],
  ['airbnb.test/rooms/4821', 'Villa in Candolim · 3 bedrooms – Airbnb'],
  ['github.test/sst/opencode', 'sst/opencode: The AI coding agent built for the terminal'],
  ['shadcn.test/docs/components/sidebar', 'Sidebar - shadcn/ui'],
  ['linear.test/method', 'Linear Method – Practices for building'],
  ['news.test/item', 'Show HN: A local-first history search'],
].map(([path, title]) => {
  const [host, ...rest] = path.split('/');
  return { url: `http://${host}:${PORT}/${rest.join('/')}`, title };
});
export const BEFORE_INSTALL = SITES.slice(0, 10);
export const LATER = SITES[10];

// ---------------------------------------------------------------------------
// Local sites and the stand-in AI provider

/** Every request the stand-in provider received, in order. */
export const requests = [];
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const server = createServer(async (req, res) => {
  if (req.headers.host?.startsWith('api.provider.test')) return provider(req, res);
  const site = SITES.find((s) => s.url === `http://${req.headers.host}${req.url}`);
  res.writeHead(site ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><title>${esc(site?.title ?? 'Not found')}</title><h1>${esc(site?.title ?? '')}</h1>`);
});

async function provider(req, res) {
  if (req.method === 'OPTIONS') return res.writeHead(204, CORS).end();
  if (req.url === '/v1/models') {
    res.writeHead(200, { ...CORS, 'content-type': 'application/json' });
    return res.end(JSON.stringify({ data: [{ id: 'deepseek-flash' }] }));
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  requests.push({ auth: req.headers.authorization, body });

  // Scripted model: the first question searches once; anything else answers
  // from the newest results it was given, citing their ids.
  const last = body.messages.at(-1);
  const deltas = [];
  if (last.role === 'user' && requests.length === 1) {
    const args = JSON.stringify({ queries: ['math editor', 'integral calculator'] });
    deltas.push({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'search_history', arguments: args } }] });
  } else {
    const ids = [...last.content.matchAll(/^(p\d+) /gm)].map((m) => m[1]);
    const text = ids.length
      ? `It was most likely [${ids[0]}].${ids[1] ? `\n\nAlso possible:\n- [${ids[1]}]` : ''}`
      : "I couldn't find it.";
    for (const piece of text.match(/[\s\S]{1,6}/g)) deltas.push({ content: piece });
  }
  res.writeHead(200, { ...CORS, 'content-type': 'text/event-stream' });
  res.write(': keep-alive\n\n'); // DeepSeek sends these while it queues
  for (const delta of deltas) {
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\n`);
    await sleep(15);
  }
  const finish = deltas[0].tool_calls ? 'tool_calls' : 'stop';
  const usage = { prompt_tokens: 1200 * requests.length, prompt_cache_hit_tokens: 1024 * requests.length, completion_tokens: 40 };
  res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: finish }], usage })}\n\n`);
  res.end('data: [DONE]\n\n');
}
