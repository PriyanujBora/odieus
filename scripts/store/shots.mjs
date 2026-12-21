#!/usr/bin/env node
/**
 * Store screenshots and promo tiles, taken from the real built extension.
 *
 * A headless Chrome with a fresh profile visits a made-up but ordinary week
 * of browsing. The pages are served from this machine under their usual
 * addresses (a throwaway certificate covers HTTPS), and the AI provider is a
 * local stand-in that answers a few scripted questions. Nothing leaves the
 * machine and no key is used.
 *
 * Each panel or settings capture is then framed with a caption at the sizes
 * the stores ask for:
 *   store/images/screenshot-<n>.png   1280×800  (Chrome, Edge, Firefox)
 *   store/images/promo-small.png      440×280   (Chrome small promo tile, Edge)
 *   store/images/promo-marquee.png    1400×560  (Chrome marquee)
 *   store/images/logo-300.png         300×300   (Edge store logo)
 *
 *   npm run build && npm run store:shots
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { launchChrome, sleep, waitFor } from '../e2e/cdp.mjs';

const EXT = resolve('.output/chrome-mv3');
const RAW = resolve('.output/store');
const OUT = resolve('store/images');
const PORT = 5920;
const API = 'https://api.provider.test/v1';

const DAY = 86_400_000;
const at = (daysAgo, hh, mm) => {
  const d = new Date(Date.now() - daysAgo * DAY);
  d.setHours(hh, mm, 0, 0);
  return d.getTime();
};

// A week of ordinary browsing. [url, title, favicon letter, favicon colour, when, extra visits]
// The last three are visited in this order, just now: the "right after" question.
const HISTORY = [
  ['https://arxiv.org/abs/1706.03762', 'Attention Is All You Need', 'X', '#b31b1b', at(9, 22, 5)],
  ['https://www.seriouseats.com/brown-butter-miso-cookies', 'Brown Butter Miso Cookies | Serious Eats', 'S', '#c8102e', at(9, 19, 40)],
  ['https://www.reddit.com/r/espresso/comments/1h2k9x/dialing_in_a_light_roast', 'Dialing in a light roast on the Bambino Plus : r/espresso', 'r', '#ff4500', at(8, 8, 20)],
  ['https://www.amazon.com/dp/B0BTXWN4TX', 'Baratza Encore ESP Coffee Grinder : Amazon.com', 'a', '#232f3e', at(8, 8, 31)],
  ['https://www.zillow.com/homedetails/1418-Alder-St/2081736_zpid/', '2-bed on Alder Street, open kitchen | Zillow', 'Z', '#006aff', at(7, 16, 12), 2],
  ['https://www.redfin.com/OR/Portland/2211-Hawthorne-Blvd/unit-4/home/1290', 'Loft near Hawthorne Park, 2 bd | Redfin', 'R', '#a02021', at(7, 15, 48)],
  ['https://www.theverge.com/23172493/best-mechanical-keyboard', 'The best mechanical keyboards to buy right now | The Verge', 'V', '#5200ff', at(6, 13, 2)],
  ['https://www.youtube.com/watch?v=eAXVa__XWZ8', 'Why the Millennium Bridge wobbled - YouTube', '▶', '#ff0000', at(5, 21, 10)],
  ['https://en.wikipedia.org/wiki/Tacoma_Narrows_Bridge_(1940)', 'Tacoma Narrows Bridge (1940) - Wikipedia', 'W', '#333333', at(5, 21, 24)],
  ['https://stripe.com/docs/api/payment_intents', 'Payment Intents | Stripe API Reference', 'S', '#635bff', at(4, 11, 15)],
  ['https://developer.chrome.com/docs/extensions/reference/api/sidePanel', 'chrome.sidePanel | API | Chrome for Developers', 'C', '#1a73e8', at(4, 11, 32)],
  ['https://cooking.nytimes.com/recipes/1023456-sheet-pan-gnocchi', 'Sheet-Pan Gnocchi With Sausage – NYT Cooking', 'N', '#111111', at(3, 18, 30)],
  ['https://www.imdb.com/title/tt11280740/', 'Severance (TV Series 2022– ) - IMDb', 'I', '#d4a300', at(3, 22, 40)],
  ['https://www.airbnb.com/rooms/48213377', 'Cabin in Leavenworth · ★4.94 · 2 bedrooms – Airbnb', 'A', '#ff385c', at(2, 20, 5), 1],
  ['https://www.booking.com/hotel/us/the-lodge-at-leavenworth.html', 'The Lodge at Leavenworth – Booking.com', 'B', '#003580', at(2, 20, 16)],
  ['https://www.notion.so/Trip-plan-Leavenworth-8c1f', 'Trip plan: Leavenworth', 'N', '#191919', at(2, 20, 31)],
  ['https://news.ycombinator.com/item?id=42110933', 'Show HN: A local-first search for your browser history | Hacker News', 'Y', '#ff6600', at(1, 9, 12)],
  ['https://www.figma.com/design/kQ2v/Onboarding-v3', 'Onboarding v3 – Figma', 'F', '#a259ff', at(1, 14, 3)],
  ['https://linear.app/acme/issue/ENG-1204/upload-retries-stall-on-slow-networks', 'ENG-1204 Upload retries stall on slow networks', 'L', '#5e6ad2', at(1, 14, 40)],
  ['https://docs.google.com/document/d/1qXyStandup/edit', 'Team standup notes - Google Docs', 'D', '#4285f4', null],
  ['https://github.com/acme/uploader/pull/482', 'Fix flaky upload test by mzhou · Pull Request #482 · acme/uploader', 'G', '#24292f', null],
  ['https://developer.mozilla.org/en-US/docs/Web/API/AbortController', 'AbortController - Web APIs | MDN', 'M', '#1b1b1b', null],
].map(([url, title, letter, color, when, again = 0]) => ({ url, title, letter, color, when, again }));

const find = (part) => HISTORY.find((p) => p.url.includes(part));
const weekday = (t) => new Date(t).toLocaleDateString('en-US', { weekday: 'long' });

// ---------------------------------------------------------------------------
// The scripted provider: each question gets a fixed series of tool calls,
// then an answer that cites the page ids the app itself gave it.

const SCRIPTS = [
  {
    match: /bridge/,
    steps: [{ name: 'search_history', args: { queries: ['bridge wobbling video', 'pedestrian bridge swaying'] } }],
    answer: (id) =>
      `That’s [${id('youtube.com')}], which you watched on ${weekday(find('youtube.com').when)} evening.\n\nAlso possible:\n- [${id('wikipedia.org')}]`,
  },
  {
    match: /standup/,
    steps: [
      { name: 'search_history', args: { queries: ['standup notes'] } },
      { name: 'get_nearby_visits', args: (id) => ({ page: id('docs.google.com') }) },
    ],
    answer: (id) => `Right after [${id('docs.google.com')}] you opened:\n- [${id('github.com/acme')}]\n- [${id('developer.mozilla.org')}]`,
  },
];

let calls = 0;
async function provider(req, res) {
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
  if (req.method === 'OPTIONS') return res.writeHead(204, CORS).end();
  if (req.url === '/v1/models') {
    res.writeHead(200, { ...CORS, 'content-type': 'application/json' });
    return res.end(JSON.stringify({ data: [{ id: 'deepseek-flash' }] }));
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const { messages } = JSON.parse(raw);
  calls++;
  // The question is the first line of the latest user message; the local matches follow it.
  const question = messages.findLast((m) => m.role === 'user').content.split('\n')[0];
  const script = SCRIPTS.find((s) => s.match.test(question)) ?? SCRIPTS[0];
  // Page ids start lines like "p4 github.com/acme/… — Title · …" in the question and
  // search results, or follow the time in nearby visits: "14:03 p5 github.com/…".
  const id = (part) => {
    for (const m of messages) {
      for (const l of String(m.content ?? '').split('\n')) {
        const ref = /^(?:\d{1,2}:\d{2} )?(p\d+) /.exec(l)?.[1];
        if (ref && l.includes(part)) return ref;
      }
    }
    throw new Error(`No page id for ${part} in: ${question}`);
  };
  // Tool calls made so far for this question: everything after the last user message.
  const sinceQuestion = messages.slice(messages.findLastIndex((m) => m.role === 'user') + 1);
  const done = sinceQuestion.filter((m) => m.role === 'tool').length;
  const step = script.steps[done];
  const deltas = [];
  if (step) {
    const args = typeof step.args === 'function' ? step.args(id) : step.args;
    deltas.push({ tool_calls: [{ index: 0, id: `call_${calls}`, type: 'function', function: { name: step.name, arguments: JSON.stringify(args) } }] });
  } else {
    for (const piece of script.answer(id).match(/[\s\S]{1,5}/g)) deltas.push({ content: piece });
  }
  res.writeHead(200, { ...CORS, 'content-type': 'text/event-stream' });
  await sleep(step ? 420 : 520); // about what DeepSeek takes to start answering
  for (const delta of deltas) {
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta }] })}\n\n`);
    await sleep(18);
  }
  const usage = { prompt_tokens: 1480 + 260 * done, prompt_cache_hit_tokens: 1280 + 256 * done, completion_tokens: step ? 24 : 58 };
  res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: step ? 'tool_calls' : 'stop' }], usage })}\n\n`);
  res.end('data: [DONE]\n\n');
}

// ---------------------------------------------------------------------------
// The local web: every page in HISTORY, with a small letter favicon.

const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const favicons = new Map(
  HISTORY.map((p) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${p.color}"/><text x="16" y="22.5" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="${p.letter === '▶' ? 15 : 19}" fill="#fff">${esc(p.letter)}</text></svg>`;
    return [new URL(p.url).host, new Resvg(svg).render().asPng()];
  }),
);

function site(req, res) {
  if (req.headers.host?.startsWith('api.provider.test')) return provider(req, res);
  const host = req.headers.host?.replace(/:\d+$/, '');
  if (req.url === '/favicon.png' && favicons.has(host)) {
    res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=86400' });
    return res.end(favicons.get(host));
  }
  const page = HISTORY.find((p) => p.url === `https://${host}${req.url}`);
  res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><title>${esc(page?.title ?? 'Not found')}</title><link rel="icon" href="/favicon.png" type="image/png"><h1>${esc(page?.title ?? '')}</h1>`);
}

function certificate(dir) {
  const openssl = ['openssl', 'C:/Program Files/Git/usr/bin/openssl.exe', 'C:/Program Files/Git/mingw64/bin/openssl.exe'];
  const key = join(dir, 'key.pem'), cert = join(dir, 'cert.pem');
  for (const bin of openssl) {
    try {
      execFileSync(bin, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=odieus store shots'], { stdio: 'ignore' });
      return { key: readFileSync(key), cert: readFileSync(cert) };
    } catch {
      /* next */
    }
  }
  throw new Error('openssl not found; it makes the throwaway certificate for the local pages');
}

// ---------------------------------------------------------------------------

async function main() {
  if (!existsSync(join(EXT, 'manifest.json'))) throw new Error('Build first: npm run build');
  await mkdir(RAW, { recursive: true });
  await mkdir(OUT, { recursive: true });
  const profile = await mkdtemp(join(tmpdir(), 'odieus-store-'));
  const server = createServer(certificate(profile), site);
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

  const { cdp, attach, openTab, proc } = launchChrome({
    profile,
    out: RAW,
    hostRules: `MAP * 127.0.0.1:${PORT}`,
    args: ['--ignore-certificate-errors', '--allow-file-access-from-files', '--lang=en-US'],
  });
  const targets = new Map();
  const errors = [];
  cdp.listeners.add((m) => {
    if (m.method === 'Target.targetCreated' || m.method === 'Target.targetInfoChanged') targets.set(m.params.targetInfo.targetId, m.params.targetInfo);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  });
  await cdp.send('Target.setDiscoverTargets', { discover: true });

  try {
    console.log('• Browsing a week of pages');
    const browsing = await openTab('about:blank');
    // Chrome fetches and saves a page's favicon just after it loads, so give it a moment.
    for (const p of HISTORY) for (let i = 0; i <= p.again; i++) await browsing.goto(p.url).then(() => sleep(500));

    console.log('• Installing the extension');
    const { id } = await cdp.send('Extensions.loadUnpacked', { path: EXT });
    const base = `chrome-extension://${id}`;
    const swTarget = await waitFor('service worker', () => [...targets.values()].find((t) => t.type === 'service_worker' && t.url.startsWith(base)));
    const sw = await attach(swTarget.targetId);
    await sw.eval(`chrome.storage.local.set({ consent: { version: 1, at: Date.now() } })`);
    await waitFor('import done', async () => (await sw.eval(`chrome.storage.local.get('importStatus').then((s) => s.importStatus?.state)`)) === 'done');
    const db = (body) =>
      sw.eval(`new Promise((resolve, reject) => {
        const open = indexedDB.open('history-agent');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => { const db = open.result; ${body} };
      })`);
    const count = (store) => db(`const r = db.transaction('${store}').objectStore('${store}').count(); r.onsuccess = () => { db.close(); resolve(r.result); };`);
    await waitFor('pages imported', async () => (await count('pages')) === HISTORY.length);
    await waitFor('pages indexed', async () => (await count('vectors')) === HISTORY.length, 120_000);

    // Every visit happened in the last minute; spread them over the week they describe.
    const when = Object.fromEntries(HISTORY.filter((p) => p.when).map((p) => [p.url, p.when]));
    await db(`
      const when = ${JSON.stringify(when)};
      const tx = db.transaction(['pages', 'visits'], 'readwrite');
      tx.objectStore('pages').getAll().onsuccess = (e) => {
        for (const p of e.target.result) if (when[p.url]) tx.objectStore('pages').put({ ...p, lastVisit: when[p.url] });
      };
      tx.objectStore('visits').getAll().onsuccess = (e) => {
        const n = {};
        for (const v of e.target.result) if (when[v.url]) {
          n[v.url] = (n[v.url] ?? 0) + 1;
          tx.objectStore('visits').put({ ...v, time: when[v.url] - (n[v.url] - 1) * 23 * 60000 });
        }
      };
      tx.oncomplete = () => { db.close(); resolve(); };`);
    await sw.eval(`chrome.storage.local.set({ settings: { apiKey: 'store-shots-placeholder', baseUrl: '${API}' } })`);
    // Close the welcome tab install opened.
    for (const t of targets.values()) if (t.url.includes('options.html#welcome')) await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});

    const PANEL = { width: 400, height: 720 };
    const newPanel = async () => {
      const panel = await openTab(`${base}/sidepanel.html`, PANEL);
      await waitFor('panel ready', async () => /pages/.test(await panel.eval(`document.getElementById('status').textContent`)));
      await panel.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 300 });
      return panel;
    };
    const ask = async (panel, q, turns) => {
      await panel.eval(`document.getElementById('input').focus()`);
      await panel.type(q);
      await panel.key('Enter', 'Enter', 13);
      await waitFor('answer', () => panel.eval(`document.querySelectorAll('.turn .meta:not([hidden]) .stats').length === ${turns}`), 30_000);
      await panel.eval(`document.activeElement.blur()`);
      await sleep(400);
    };

    console.log('• Panel: a question');
    let panel = await newPanel();
    await ask(panel, 'the video about the bridge that wobbled when people walked on it', 1);
    await panel.shot('answer');
    await panel.close();

    console.log('• Panel: matches as you type');
    panel = await newPanel();
    await panel.eval(`document.getElementById('input').focus()`);
    await panel.type('apartment with the big kitchen');
    await waitFor('suggestions', () => panel.eval(`document.querySelectorAll('#suggest [role=option]').length > 2`));
    await sleep(400);
    await panel.shot('suggestions');
    await panel.close();

    console.log('• Panel: what came next, with the steps open');
    panel = await newPanel();
    await ask(panel, 'what did i open right after the standup notes?', 1);
    await panel.eval(`document.querySelector('.turn .trace').open = true`);
    await sleep(400);
    await panel.shot('nearby');
    await panel.close();

    console.log('• Panel: first open, light');
    panel = await newPanel();
    await panel.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await sleep(500);
    await panel.shot('empty-light');
    await panel.close();

    console.log('• Settings');
    const settings = await openTab(`${base}/options.html`, { width: 620, height: 1800 });
    await waitFor('settings stats', async () => /pages/.test(await settings.eval(`document.getElementById('stats').textContent`)));
    await sleep(500);
    // Only the Search and Privacy sections, with the page sized to fit them.
    const height = await settings.eval(`(() => {
      for (const s of document.querySelectorAll('main > *')) {
        if (!['search-h', 'privacy-h'].includes(s.getAttribute('aria-labelledby'))) s.style.display = 'none';
      }
      document.documentElement.style.overflow = 'hidden';
      const last = document.querySelector('[aria-labelledby=privacy-h]');
      return Math.ceil(last.getBoundingClientRect().bottom + scrollY + 40);
    })()`);
    await settings.send('Emulation.setDeviceMetricsOverride', { width: 620, height, deviceScaleFactor: 2, mobile: false });
    await sleep(300);
    await settings.shot('settings');
    await settings.close();

    if (errors.length) throw new Error(`Errors in extension pages:\n${errors.join('\n')}`);

    console.log('• Framing');
    const frame = pathToFileURL(resolve('scripts/store/frame.html')).href;
    const render = async (name, size, params) => {
      const tab = await openTab('about:blank', size);
      await tab.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 1, mobile: false });
      await tab.goto(`${frame}#${encodeURIComponent(JSON.stringify({ ...params, raw: pathToFileURL(RAW).href }))}`);
      await tab.eval(`document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode())))`);
      const { data } = await tab.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
      await tab.close();
    };
    const SHOT = { width: 1280, height: 800 };
    await render('screenshot-1', SHOT, { layout: 'panel', img: 'answer', title: 'Find the page you forgot to bookmark.', sub: 'Describe it in your own words. odieus searches your history on this device and answers with links.' });
    await render('screenshot-2', SHOT, { layout: 'panel', img: 'suggestions', title: 'Matches as you type.', sub: 'Pages from your history appear before you ask anything. No AI, no key, nothing sent.' });
    await render('screenshot-3', SHOT, { layout: 'panel', img: 'nearby', title: 'It knows the order.', sub: 'Ask what came before or after a page, the way you actually remember browsing.' });
    await render('screenshot-4', SHOT, { layout: 'panel', img: 'empty-light', title: 'Ideas from your own week.', sub: 'Examples come from what you actually browse. Light and dark follow your browser.' });
    await render('screenshot-5', SHOT, { layout: 'settings', img: 'settings', title: 'Your history stays on this device.', sub: 'The archive and the search index never leave it. Only your question and its closest matches go to the AI provider you choose.' });
    await render('promo-small', { width: 440, height: 280 }, { layout: 'tile' });
    await render('promo-marquee', { width: 1400, height: 560 }, { layout: 'marquee', img: 'answer', title: 'Find the page you forgot to bookmark.', sub: 'Ask your browser history in your own words.' });
    await render('logo-300', { width: 300, height: 300 }, { layout: 'logo' });
    console.log(`\nDone: ${OUT}`);
  } finally {
    proc.kill();
    server.close();
    await sleep(500);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error(`\n✗ ${err.stack ?? err}`);
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 1000);
});
