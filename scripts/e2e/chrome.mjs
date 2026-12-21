#!/usr/bin/env node
/**
 * End-to-end check of the built extension in a real, headless Chrome with a
 * fresh profile. Nothing leaves the machine: test sites are served locally
 * under *.test names, and the AI provider is a local stand-in that speaks the
 * OpenAI-compatible streaming API (no key needed).
 *
 * Covers: nothing read before the user agrees, history import once they do, indexing in the background while no panel
 * is open, live archive updates in an open panel, as-you-type matches, the
 * agent loop (local matches in the question, a tool step, streamed answer,
 * citations), follow-ups extending the cached prefix, and the settings page.
 *
 *   npm run build && npm run e2e        Screenshots go to .output/e2e/chrome/.
 *   CHROME_PATH=... npm run e2e         To use another Chromium build.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchChrome, sleep, waitFor } from './cdp.mjs';
import { API, BEFORE_INSTALL, LATER, PORT, requests, server } from './fixtures.mjs';

const EXT = resolve('.output/chrome-mv3');
const OUT = resolve('.output/e2e/chrome');

const errors = [];
let cdp, attach, openTab;

const step = (s) => console.log(`\n• ${s}`);
const ok = (s) => console.log(`  ✓ ${s}`);

// ---------------------------------------------------------------------------

async function main() {
  if (!existsSync(join(EXT, 'manifest.json'))) throw new Error('Build first: npm run build');
  await mkdir(OUT, { recursive: true });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const profile = await mkdtemp(join(tmpdir(), 'history-agent-e2e-'));

  const launched = launchChrome({ profile, out: OUT, hostRules: 'MAP *.test 127.0.0.1' });
  ({ cdp, attach, openTab } = launched);
  const chrome = launched.proc;
  const targets = new Map();
  let indexerSeen = 0;
  cdp.listeners.add((m) => {
    if (m.method === 'Target.targetCreated' || m.method === 'Target.targetInfoChanged') {
      const t = m.params.targetInfo;
      const known = targets.get(t.targetId)?.url.endsWith('/offscreen.html');
      targets.set(t.targetId, t);
      if (t.url.endsWith('/offscreen.html') && !known) indexerSeen++;
    }
    if (m.method === 'Target.targetDestroyed') targets.delete(m.params.targetId);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  await cdp.send('Target.setDiscoverTargets', { discover: true });
  const indexerOpen = () => [...targets.values()].some((t) => t.url.endsWith('/offscreen.html'));

  try {
    step('Browse some sites before installing');
    const browsing = await openTab('about:blank');
    for (const s of BEFORE_INSTALL) await browsing.goto(s.url);
    ok(`${BEFORE_INSTALL.length} pages visited`);

    step('Install: nothing is copied before the user agrees');
    const { id } = await cdp.send('Extensions.loadUnpacked', { path: EXT });
    const base = `chrome-extension://${id}`;
    const swTarget = await waitFor('service worker', () =>
      [...targets.values()].find((t) => t.type === 'service_worker' && t.url.startsWith(base)),
    );
    const sw = await attach(swTarget.targetId);
    const importState = () => sw.eval(`chrome.storage.local.get('importStatus').then((s) => s.importStatus?.state)`);
    await waitFor('welcome tab', () => [...targets.values()].some((t) => t.type === 'page' && t.url === `${base}/options.html#welcome`));
    const welcome = await openTab(`${base}/options.html#welcome`, { width: 900, height: 900 });
    await waitFor('the question', () => welcome.eval(`!!document.getElementById('agree')`));
    assert.equal(await welcome.eval(`[...document.querySelectorAll('.settings > section')].some((s) => s.offsetParent)`), false, 'no settings before agreeing');
    const asking = await openTab(`${base}/sidepanel.html`, { width: 380, height: 760 });
    await waitFor('the question in the panel', () => asking.eval(`!!document.getElementById('agree')`));
    assert.equal(await asking.eval(`!!document.getElementById('input').offsetParent`), false, 'no search before agreeing');
    // A visit (to the site that is the busiest anyway) and a forced import, while undecided.
    await browsing.goto(BEFORE_INSTALL.find((s) => s.url.includes('stripe-docs')).url);
    await asking.eval(`chrome.runtime.sendMessage({ type: 'reimport' }).catch(() => {})`);
    await sleep(1500);
    // Not even an empty archive exists. (Opening it here would create it.)
    assert.deepEqual(await sw.eval(`indexedDB.databases().then((d) => d.map((x) => x.name))`), [], 'no archive before agreeing');
    assert.equal(await importState(), undefined, 'no import before agreeing');
    assert.equal(indexerSeen, 0, 'no indexer before agreeing');
    await welcome.shot('0-consent');
    await asking.shot('0-consent-panel');
    for (const [tab, name] of [[welcome, '0-consent-light'], [asking, '0-consent-panel-light']]) {
      await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await sleep(300);
      await tab.shot(name);
      await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    }
    ok('the welcome tab and the panel both ask; a visit and a forced import stored nothing');
    await asking.eval(`document.getElementById('notNow').click()`).catch(() => {}); // closes the page
    await sleep(500);
    assert.equal(await importState(), undefined, '"Not now" copies nothing');
    if ([...targets.values()].some((t) => t.url === `${base}/sidepanel.html`)) await asking.close();
    ok('"Not now" copies nothing');

    step('Agree: history import and background indexing');
    await welcome.eval(`document.getElementById('agree').click()`);
    await waitFor('import done', async () => (await importState()) === 'done');
    const counts = () =>
      sw.eval(`new Promise((resolve) => {
        const open = indexedDB.open('history-agent');
        open.onsuccess = () => {
          const db = open.result, tx = db.transaction(['pages', 'vectors']);
          const pages = tx.objectStore('pages').count(), vectors = tx.objectStore('vectors').count();
          tx.oncomplete = () => { db.close(); resolve({ pages: pages.result, vectors: vectors.result }); };
        };
      })`);
    await waitFor('all pages imported', async () => (await counts()).pages === BEFORE_INSTALL.length);
    ok(`${BEFORE_INSTALL.length} pages imported from browser history`);

    // The question makes way for the welcome steps.
    await waitFor('import step ticked', () => welcome.eval(`document.getElementById('stepImport').classList.contains('done')`));
    const welcomeText = await welcome.eval(`document.getElementById('welcome').innerText`);
    assert.match(welcomeText, new RegExp(`${BEFORE_INSTALL.length} pages copied`));
    assert.match(welcomeText, /Alt\s*Shift\s*H/);
    assert.equal(await welcome.eval(`document.getElementById('stepKey').classList.contains('done')`), false, 'key step open without a key');
    await welcome.shot('0-welcome');
    ok('the welcome steps followed; the import step ticked itself off');
    await waitFor('background index', async () => (await counts()).vectors === BEFORE_INSTALL.length, 60_000).catch(async (e) => {
      console.error('targets:', [...targets.values()].map((t) => `${t.type} ${t.url}`));
      console.error('contexts:', await sw.eval(`chrome.runtime.getContexts({}).then((c) => c.map((x) => x.contextType + ' ' + x.documentUrl))`));
      console.error('progress:', await sw.eval(`chrome.storage.local.get(['indexProgress', 'settings']).then(JSON.stringify)`));
      console.error('counts:', await counts(), 'indexerSeen', indexerSeen);
      const doc = [...targets.values()].find((t) => t.url.endsWith('/offscreen.html'));
      if (doc) {
        const page = await attach(doc.targetId);
        await sleep(500);
        console.error('indexer errors:', errors);
        console.error('indexer state:', await page.eval(`JSON.stringify({ ready: document.readyState, scripts: [...document.scripts].map((s) => s.src) })`));
        await page.send('Log.enable').catch(() => {});
        await sleep(500);
      }
      throw e;
    });
    assert.ok(indexerSeen >= 1, 'the offscreen indexer ran');
    await waitFor('indexer closed when done', () => !indexerOpen());
    ok('every page indexed by meaning with no panel open; the indexer closed itself');

    step('Configure the stand-in provider');
    await sw.eval(`chrome.storage.local.set({ settings: { apiKey: 'e2e-placeholder', baseUrl: '${API}' } })`);
    ok('provider set');

    step('Examples from recent history');
    // Every test visit happened just now; move a few to earlier days, as a real archive would have.
    await sw.eval(`new Promise((resolve) => {
      const open = indexedDB.open('history-agent');
      open.onsuccess = () => {
        const db = open.result, tx = db.transaction('pages', 'readwrite'), store = tx.objectStore('pages');
        const back = { 'stripe-docs.test': 1, 'booking.test': 3, 'airbnb.test': 4 };
        store.getAll().onsuccess = (e) => {
          for (const p of e.target.result) {
            const days = back[new URL(p.url).hostname];
            if (days) store.put({ ...p, lastVisit: p.lastVisit - days * 86400000 });
          }
        };
        tx.oncomplete = () => { db.close(); resolve(); };
      };
    })`);
    ok('moved three sites to earlier days');

    step('Open the side panel');
    const panel = await openTab(`${base}/sidepanel.html`, { width: 380, height: 760 });
    await waitFor('page count shown', async () => /^10 pages/.test(await panel.eval(`document.getElementById('status').textContent`)));
    ok('status shows 10 pages');

    step('Tooltips: a delay for the first, then instant');
    const center = (sel) => panel.eval(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    const moveTo = async ([x, y]) => panel.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    const tipState = () => panel.eval(`(() => { const t = document.getElementById('tooltip'); return t ? { state: t.dataset.state, animate: t.dataset.animate, text: t.textContent } : { state: 'none' }; })()`);
    await moveTo([200, 400]);
    await moveTo(await center('#newChat'));
    await sleep(250);
    assert.notEqual((await tipState()).state, 'open', 'the first tooltip waits');
    await waitFor('first tooltip', async () => (await tipState()).state === 'open', 2000);
    const firstTip = await tipState();
    assert.equal(firstTip.animate, 'true');
    assert.equal(firstTip.text, `New searchCtrlK`);
    await panel.shot('0-tooltip');
    await moveTo(await center('#openSettings'));
    const second = await tipState();
    assert.deepEqual(second, { state: 'open', animate: 'false', text: 'Settings' }, 'the next tooltip opens at once, without animation');
    await moveTo([200, 400]);
    assert.equal((await tipState()).state, 'closed', 'leaving closes it at once');
    await sleep(600);
    await moveTo(await center('#newChat'));
    await sleep(250);
    assert.notEqual((await tipState()).state, 'open', 'after a pause, the delay is back');
    await moveTo([200, 160]); // empty space, so no hover shows in the shots below
    ok('first after 500 ms with a fade; the next at once; the delay returns after a pause');
    const examples = await panel.eval(`[...document.querySelectorAll('.example > span')].map((s) => s.textContent)`);
    assert.equal(examples[0], 'What I read on stripe-docs.test this week'); // two pages: the busiest site
    assert.match(examples[1], /^The booking\.test page I opened on \w+day$/); // three days ago
    assert.match(examples[2], /^What I opened right after [\w.-]+$/);
    ok(`examples from this archive: ${examples.join(' | ')}`);
    await panel.shot('1-empty');
    const light = (tab, on) => tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'light' : 'dark' }] });
    await light(panel, true);
    await sleep(300); // let colour transitions finish
    await panel.shot('1-empty-light');
    await light(panel, false);

    step('Live update: a visit while the panel is open');
    await browsing.goto(LATER.url);
    await waitFor('panel counted the new page', async () => /^11 pages/.test(await panel.eval(`document.getElementById('status').textContent`)));
    assert.equal(indexerOpen(), false, 'no background indexer while a panel is open');
    // The visit is reported before the page has its title; it is filled in afterwards.
    const laterTitle = () =>
      sw.eval(`new Promise((resolve) => {
        const open = indexedDB.open('history-agent');
        open.onsuccess = () => { const db = open.result; const r = db.transaction('pages').objectStore('pages').get('${LATER.url}'); r.onsuccess = () => { db.close(); resolve(r.result?.title); }; };
      })`);
    await waitFor('title of the new page', async () => (await laterTitle()) === LATER.title);
    ok('the panel added the page in place, with its title; the background indexer stayed off');

    step('Matches as you type (no AI)');
    await panel.eval(`document.getElementById('input').focus()`);
    await panel.type('math editor integral');
    const options = await waitFor('suggestions', async () => {
      const rows = await panel.eval(`[...document.querySelectorAll('#suggest [role=option]')].map((r) => r.textContent)`);
      return rows.length > 1 && rows;
    });
    assert.match(options[0], /^Ask “math editor integral”/);
    assert.ok(options.some((o) => o.includes('Corca')), 'Corca is suggested');
    ok(`${options.length - 1} pages suggested: ${options.slice(1, 4).map((o) => o.split('corca.test')[0].slice(0, 30)).join(' | ')}`);
    await panel.shot('2-suggestions');
    await panel.key('Escape');
    await panel.eval(`document.getElementById('input').value = ''`);

    step('Ask: local matches, one tool step, streamed answer');
    await panel.eval(`document.getElementById('input').focus()`);
    await panel.type('there was this math app where you could type integrals, which site was it?');
    await panel.key('Enter', 'Enter', 13);
    await waitFor('answer finished', () => panel.eval(`!!document.querySelector('.turn .meta:not([hidden]) .stats')`), 30_000);
    const first = await panel.eval(`(() => {
      const t = document.querySelector('.turn');
      return {
        answer: t.querySelector('.answer').innerText,
        cites: [...t.querySelectorAll('.cite')].map((a) => ({ text: a.textContent, href: a.href })),
        steps: [...t.querySelectorAll('.step > summary')].map((s) => s.textContent),
        trace: t.querySelector('.trace > summary').textContent,
        stats: t.querySelector('.meta .stats').textContent,
      };
    })()`);
    await panel.shot('3-answer');
    assert.equal(requests.length, 2, 'two model calls: search, then answer');
    const [r1, r2] = requests;
    assert.equal(r1.auth, 'Bearer e2e-placeholder');
    assert.equal(r1.body.stream, true);
    assert.equal(r1.body.tools.length, 4);
    assert.equal(r1.body.reasoning_effort, 'none');
    assert.equal(r1.body.thinking, undefined, 'thinking flag only goes to DeepSeek');
    const q1 = r1.body.messages.at(-1).content;
    assert.match(q1, /Matches on this device:\np1 /);
    assert.ok(q1.includes('corca.test/doc'), 'local matches include the right page');
    assert.ok(!/https?:\/\//.test(q1), 'no full URLs are sent');
    assert.deepEqual(r2.body.messages.slice(0, r1.body.messages.length), r1.body.messages, 'request 2 extends request 1');
    assert.equal(r2.body.messages.at(-1).role, 'tool');
    assert.ok(first.cites.length >= 1 && first.cites[0].href.startsWith('http://'), 'answer cites a real link');
    assert.match(first.stats, /tokens · \d+% cached/);
    ok(`steps: ${first.steps.map((s) => s.replace(/\s+/g, ' ').trim()).join(' / ')}`);
    ok(`answer: ${first.answer.replace(/\n+/g, ' ')}`);
    ok(`citations: ${first.cites.map((c) => c.text).join(', ')}`);
    ok(`trace "${first.trace}", meta "${first.stats}"`);

    step('Follow-up reuses the conversation');
    await panel.type('and the hotel in goa?');
    await panel.key('Enter', 'Enter', 13);
    await waitFor('second answer', () => panel.eval(`document.querySelectorAll('.turn .meta:not([hidden]) .stats').length === 2`), 30_000);
    const r3 = requests[2];
    assert.ok(r3, 'third request sent');
    assert.deepEqual(r3.body.messages.slice(0, r2.body.messages.length), r2.body.messages, 'follow-up extends the cached prefix');
    const followCites = await panel.eval(`[...document.querySelectorAll('.turn')].at(-1).querySelectorAll('.cite').length`);
    assert.ok(followCites >= 1);
    ok(`answered from the matches sent with the question (${requests.length} calls in total)`);
    await panel.shot('4-follow-up');

    step('Closing the panel resumes background indexing');
    assert.equal((await counts()).vectors, BEFORE_INSTALL.length + 1, 'the open panel embedded the new page');
    await sw.eval(`new Promise((resolve) => {
      const open = indexedDB.open('history-agent');
      open.onsuccess = () => { const db = open.result; const tx = db.transaction('vectors', 'readwrite'); tx.objectStore('vectors').delete('${LATER.url}'); tx.oncomplete = () => { db.close(); resolve(); }; };
    })`);
    const seenBefore = indexerSeen;
    await panel.close();
    await waitFor('indexer restarted', () => indexerSeen > seenBefore);
    await waitFor('missing vector rebuilt', async () => (await counts()).vectors === BEFORE_INSTALL.length + 1);
    await waitFor('indexer closed', () => !indexerOpen());
    ok('the indexer ran on close, embedded the missing page and closed');

    step('Settings page');
    const settings = await openTab(`${base}/options.html`, { width: 900, height: 1250 });
    await waitFor('stats', async () => /^11 pages/.test(await settings.eval(`document.getElementById('stats').textContent`)));
    const keyShown = await settings.eval(`document.body.innerText.includes('e2e-placeholder')`);
    assert.equal(keyShown, false, 'the saved key never appears on the page');
    const test = await settings.eval(`document.getElementById('testKey').click(), new Promise((r) => setTimeout(() => r(document.getElementById('testResult').textContent), 1500))`);
    assert.match(test, /Connected/);
    ok(`stats and key status shown; connection test: "${test}"`);
    await settings.shot('5-settings');
    await light(settings, true);
    await sleep(300);
    await settings.shot('5-settings-light');

    step('Errors');
    assert.deepEqual(errors, [], 'no errors in extension pages');
    ok('no uncaught errors or console errors');

    console.log(`\nAll checks passed. Screenshots: ${OUT}`);
  } finally {
    chrome.kill();
    server.close();
    await sleep(500);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error(`\n✗ ${err.stack ?? err}`);
  if (errors.length) console.error('Errors seen in extension pages:\n' + errors.join('\n'));
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 1000);
});
