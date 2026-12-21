#!/usr/bin/env node
/**
 * One real question to the AI provider saved in your dev profile, with none of
 * your history involved.
 *
 * It runs the built extension in a fresh, throwaway Chrome profile. The only
 * thing taken from the dev profile (.wxt/chrome-data, used by `npm run dev`)
 * is the extension's settings storage, which holds the provider and API key.
 * The archive of your browsing lives elsewhere (IndexedDB) and is not copied:
 * the archive here holds only the local test pages. The script never reads the
 * key; it checks only that one is saved. The throwaway profile is deleted at
 * the end.
 *
 * Costs two small requests (well under one US cent on deepseek-flash).
 *
 *   npm run build && npm run e2e:live      Screenshots go to .output/e2e/live/.
 *   DEV_PROFILE=... npm run e2e:live       To take the settings from another profile.
 */

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchChrome, sleep, waitFor } from './cdp.mjs';
import { PORT, SITES, server } from './fixtures.mjs';

const EXT = resolve('.output/chrome-mv3');
const OUT = resolve('.output/e2e/live');
const DEV_PROFILE = resolve(process.env.DEV_PROFILE ?? '.wxt/chrome-data');
const DEV_EXT = resolve('.output/chrome-mv3-dev');

const step = (s) => console.log(`\n• ${s}`);
const ok = (s) => console.log(`  ✓ ${s}`);
const errors = [];

/** The id the dev profile knows the extension by (from its install path). */
async function devExtensionId() {
  const prefs = JSON.parse(await readFile(join(DEV_PROFILE, 'Default', 'Secure Preferences'), 'utf8'));
  const entry = Object.entries(prefs.extensions?.settings ?? {}).find(([, v]) => v.path && resolve(v.path) === DEV_EXT);
  if (!entry) throw new Error(`No dev install of the extension found in ${DEV_PROFILE}. Run npm run dev once and save a key in Settings.`);
  return entry[0];
}

async function start(profile) {
  const chrome = launchChrome({ profile, out: OUT, hostRules: 'MAP *.test 127.0.0.1' });
  const targets = new Map();
  chrome.cdp.listeners.add((m) => {
    if (m.method === 'Target.targetCreated' || m.method === 'Target.targetInfoChanged') targets.set(m.params.targetInfo.targetId, m.params.targetInfo);
    if (m.method === 'Target.targetDestroyed') targets.delete(m.params.targetId);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  await chrome.cdp.send('Target.setDiscoverTargets', { discover: true });
  const { id } = await chrome.cdp.send('Extensions.loadUnpacked', { path: EXT });
  const swTarget = await waitFor('service worker', () =>
    [...targets.values()].find((t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${id}/`)),
  );
  const sw = await chrome.attach(swTarget.targetId);
  return { ...chrome, id, sw };
}

async function stop(chrome) {
  const exited = new Promise((r) => chrome.proc.once('exit', r));
  chrome.proc.kill();
  await Promise.race([exited, sleep(5000)]);
}

async function main() {
  if (!existsSync(join(EXT, 'manifest.json'))) throw new Error('Build first: npm run build');
  const devId = await devExtensionId();
  const devStorage = join(DEV_PROFILE, 'Default', 'Local Extension Settings', devId);
  if (!existsSync(devStorage)) throw new Error('The dev profile has no saved settings yet. Run npm run dev and save a key in Settings.');
  await mkdir(OUT, { recursive: true });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
  const profile = await mkdtemp(join(tmpdir(), 'history-agent-live-'));
  let chrome;

  try {
    step('Throwaway profile with only the saved provider settings');
    // First run: learn the id this build gets, then put the settings under it.
    chrome = await start(profile);
    const id = chrome.id;
    await stop(chrome);
    const target = join(profile, 'Default', 'Local Extension Settings', id);
    await rm(target, { recursive: true, force: true });
    await cp(devStorage, target, { recursive: true, filter: (src) => !src.endsWith('LOCK') });
    chrome = await start(profile);
    assert.equal(chrome.id, id);
    // Only whether a key exists, and non-secret details; the key itself is never read out.
    const provider = await chrome.sw.eval(`chrome.storage.local.get('settings').then(({ settings: s }) => s && ({
      hasKey: !!s.apiKey, host: new URL(s.baseUrl).host, model: s.model, thinking: s.reasoningEffort,
    }))`);
    if (!provider?.hasKey) throw new Error('No API key saved in the dev profile. Run npm run dev and save one in Settings.');
    ok(`provider ${provider.host}, model ${provider.model}, thinking ${provider.thinking}; key present (not read)`);

    step('An archive of test pages only');
    await chrome.sw.eval(`chrome.storage.local.set({ consent: { version: 1, at: Date.now() } })`);
    const browsing = await chrome.openTab('about:blank');
    for (const s of SITES) await browsing.goto(s.url);
    const counts = () =>
      chrome.sw.eval(`new Promise((resolve) => {
        const open = indexedDB.open('history-agent');
        open.onsuccess = () => {
          const db = open.result, tx = db.transaction(['pages', 'vectors']);
          const pages = tx.objectStore('pages').count(), vectors = tx.objectStore('vectors').count();
          tx.oncomplete = () => { db.close(); resolve({ pages: pages.result, vectors: vectors.result }); };
        };
      })`);
    await waitFor('test pages archived', async () => (await counts()).pages === SITES.length);
    const untitled = () =>
      chrome.sw.eval(`new Promise((resolve) => {
        const open = indexedDB.open('history-agent');
        open.onsuccess = () => { const db = open.result; const r = db.transaction('pages').objectStore('pages').getAll(); r.onsuccess = () => { db.close(); resolve(r.result.filter((p) => !p.title).length); }; };
      })`);
    await waitFor('every page has its title', async () => (await untitled()) === 0, 30_000);
    ok(`${SITES.length} test pages archived with their titles; nothing else is in this archive`);

    step('Ask the real provider');
    const panel = await chrome.openTab(`chrome-extension://${id}/sidepanel.html`, { width: 380, height: 760 });
    await panel.send('Network.enable');
    const sent = [];
    chrome.cdp.listeners.add((m) => {
      // Request bodies only; headers carry the key and are never looked at.
      if (m.sessionId === panel.sessionId && m.method === 'Network.requestWillBeSent' && m.params.request.method === 'POST') {
        sent.push({ url: m.params.request.url, body: m.params.request.postData ?? '' });
      }
    });
    await waitFor('page count', async () => new RegExp(`^${SITES.length} pages`).test(await panel.eval(`document.getElementById('status').textContent`)));
    // Pages visited while no panel was open are indexed by the panel when it opens.
    await waitFor('panel indexed the new pages', async () => (await counts()).vectors === SITES.length, 60_000);

    const ask = async (question, n) => {
      await panel.eval(`document.getElementById('input').focus()`);
      await panel.type(question);
      await panel.key('Enter', 'Enter', 13);
      await waitFor(
        'answer',
        async () => {
          const failed = await panel.eval(`document.querySelectorAll('.turn')[${n}]?.querySelector(':scope > .error')?.textContent ?? ''`);
          if (failed) throw new Error(`The panel showed an error: ${failed}`);
          return panel.eval(`!!document.querySelectorAll('.turn')[${n}]?.querySelector('.meta:not([hidden]) .stats')`);
        },
        90_000,
      );
      return panel.eval(`(() => {
        const t = document.querySelectorAll('.turn')[${n}];
        return {
          answer: t.querySelector('.answer').innerText.trim(),
          cites: [...t.querySelectorAll('.cite')].map((a) => a.textContent.trim()),
          steps: [...t.querySelectorAll('.step > summary')].map((s) => s.textContent.replace(/\\s+/g, ' ').trim()),
          stats: t.querySelector('.meta .stats').textContent,
          cost: t.querySelector('.meta .stats').dataset.tip,
        };
      })()`);
    };

    const first = await ask('there was this math app where you could type integrals, which site was it?', 0);
    await panel.shot('1-answer');
    ok(`answer: ${first.answer.replace(/\n+/g, ' ')}`);
    ok(`steps: ${first.steps.join(' / ') || 'none'}`);
    ok(`meta: ${first.stats}${first.cost ? ` (${first.cost})` : ''}`);
    assert.ok(first.cites.some((c) => /Corca|MathType|Desmos/.test(c)), `cites a math editor: ${first.cites.join(', ')}`);

    const second = await ask('and the hotel I looked at in goa?', 1);
    await panel.shot('2-follow-up');
    ok(`follow-up: ${second.answer.replace(/\n+/g, ' ')}`);
    ok(`meta: ${second.stats}${second.cost ? ` (${second.cost})` : ''}`);
    assert.ok(second.cites.some((c) => /Taj|Candolim/.test(c)), `cites the Goa stay: ${second.cites.join(', ')}`);

    step('What was sent');
    const calls = sent.filter((r) => r.url.includes('/chat/completions'));
    assert.ok(calls.length >= 2, 'requests went to the provider');
    for (const c of calls) {
      const body = JSON.parse(c.body);
      const users = body.messages.filter((m) => m.role === 'user' || m.role === 'tool').map((m) => m.content).join('\n');
      assert.ok(!/https?:\/\//.test(users), 'no full URLs in what was sent');
    }
    ok(`${calls.length} requests to ${new URL(calls[0].url).host}; no full URLs in any of them`);

    assert.deepEqual(errors, [], 'no errors');
    ok('no errors');
    console.log(`\nLive check passed. Screenshots: ${OUT}`);
  } finally {
    if (chrome) await stop(chrome);
    server.close();
    // The throwaway profile holds a copy of the key: always delete it.
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    if (existsSync(profile)) console.error(`Could not delete ${profile}; delete it by hand (it holds a copy of the key).`);
  }
}

main().catch((err) => {
  console.error(`\n✗ ${err.stack ?? err}`);
  if (errors.length) console.error('Errors seen:\n' + errors.join('\n'));
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 2000);
});
