#!/usr/bin/env node
/**
 * End-to-end check of the Firefox build in a real, headless Firefox with a
 * fresh profile, driven over Marionette. Same local test sites and
 * stand-in AI provider as the Chrome check; nothing leaves the machine.
 *
 * The add-on is installed as a temporary add-on, the way about:debugging
 * loads it. Firefox opens its sidebar on install; the checks drive the same
 * page in a tab, since automation can't reach into the sidebar, and close the
 * real sidebar to check that indexing moves to the background.
 *
 *   npm run build:firefox && npm run e2e:firefox   Screenshots go to .output/e2e/firefox/.
 *   FIREFOX_PATH=... npm run e2e:firefox      To use another Firefox.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { API, BEFORE_INSTALL, LATER, PORT, SITES, requests, server, sleep } from './fixtures.mjs';

const EXT = resolve('.output/firefox-mv2');
const OUT = resolve('.output/e2e/firefox');
const ADDON_ID = 'odieus@odieus.com';
const UUID = '6f1c2a8e-4b7d-4e0a-9c3f-2d5e8a1b7c90';
const KEY = { Enter: '\uE007', Escape: '\uE00C' };

function findFirefox() {
  const candidates = [
    process.env.FIREFOX_PATH,
    'C:/Program Files/Mozilla Firefox/firefox.exe',
    'C:/Program Files (x86)/Mozilla Firefox/firefox.exe',
    '/Applications/Firefox.app/Contents/MacOS/firefox',
    '/usr/bin/firefox',
    '/snap/bin/firefox',
  ];
  const found = candidates.find((p) => p && existsSync(p));
  if (!found) throw new Error('Firefox not found; set FIREFOX_PATH');
  return found;
}

// ---------------------------------------------------------------------------
// Marionette, Firefox's own automation protocol: length-prefixed JSON over TCP.
// (WebDriver BiDi refuses to navigate to add-on pages; Marionette allows it.)

class Marionette {
  next = 1;
  pending = new Map();
  buf = '';
  constructor(socket) {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', (d) => {
      this.buf += d;
      for (;;) {
        const colon = this.buf.indexOf(':');
        if (colon < 0) return;
        const len = Number(this.buf.slice(0, colon));
        // Lengths count bytes; compare in bytes.
        const rest = Buffer.from(this.buf.slice(colon + 1));
        if (rest.length < len) return;
        const msg = JSON.parse(rest.subarray(0, len).toString());
        this.buf = rest.subarray(len).toString();
        if (!Array.isArray(msg)) continue; // greeting
        const [, id, error, result] = msg;
        const p = this.pending.get(id);
        if (!p) continue;
        this.pending.delete(id);
        if (error) p.reject(new Error(`${p.name}: ${error.error} ${error.message}`));
        else p.resolve(result);
      }
    });
  }
  send(name, params = {}) {
    const id = this.next++;
    const body = JSON.stringify([0, id, name, params]);
    this.socket.write(`${Buffer.byteLength(body)}:${body}`);
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject, name }));
  }
}

/** @type {Marionette} */
let mn;
let current;
const errors = [];

/** Runs a script and returns its JSON-serialisable result. */
async function run(expression) {
  const r = await mn.send('WebDriver:ExecuteScript', {
    script: `return (async () => JSON.stringify(await (${expression})))()`,
    args: [],
  });
  return r.value === undefined || r.value === null ? undefined : JSON.parse(r.value);
}

async function openTab(url, size) {
  const { handle } = await mn.send('WebDriver:NewWindow', { type: 'tab' });
  const use = async () => {
    if (current === handle) return;
    await mn.send('WebDriver:SwitchToWindow', { handle, focus: true });
    current = handle;
  };
  const keys = (values) => mn.send('WebDriver:PerformActions', {
    actions: [{ type: 'key', id: 'keyboard', actions: values.flatMap((v) => [{ type: 'keyDown', value: v }, { type: 'keyUp', value: v }]) }],
  });
  const tab = {
    goto: async (u) => (await use(), u.startsWith('moz-extension:') ? loadAddonPage(u) : mn.send('WebDriver:Navigate', { url: u })),
    eval: async (expression) => (await use(), run(expression)),
    type: async (text) => (await use(), keys([...text])),
    key: async (name) => (await use(), keys([KEY[name]])),
    async shot(name) {
      await use();
      const { value } = await mn.send('WebDriver:TakeScreenshot', { full: false, hash: false });
      await writeFile(join(OUT, `${name}.png`), Buffer.from(value, 'base64'));
    },
    async close() {
      await use();
      const left = await mn.send('WebDriver:CloseWindow');
      // Commands need a current window; fall back to one still open.
      current = (Array.isArray(left) ? left : left.value)[0];
      await mn.send('WebDriver:SwitchToWindow', { handle: current, focus: true });
    },
  };
  await use();
  await tab.goto(url);
  if (size) {
    // Size the page, not the window: the toolbars and the sidebar take room too.
    const inner = await run(`[innerWidth, innerHeight]`);
    const outer = await mn.send('WebDriver:GetWindowRect');
    await mn.send('WebDriver:SetWindowRect', {
      width: outer.width - inner[0] + size.width,
      height: outer.height - inner[1] + size.height,
    });
  }
  return tab;
}

/** Runs a script in the browser's own chrome (its windows, tabs and sidebar). */
async function inChrome(script, args = []) {
  await mn.send('Marionette:SetContext', { value: 'chrome' });
  try {
    return (await mn.send('WebDriver:ExecuteScript', { script, args })).value;
  } finally {
    await mn.send('Marionette:SetContext', { value: 'content' });
  }
}

const sidebarOpen = () => inChrome(`return SidebarController.isOpen && /odieus/.test(SidebarController.currentID ?? '');`);

/**
 * Automation may not navigate to add-on pages, so load one into the selected
 * tab from the browser's own chrome, as about:addons does, and wait for it.
 */
async function loadAddonPage(url) {
  await inChrome(
    `gBrowser.selectedBrowser.fixupAndLoadURIString(arguments[0], {
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });`,
    [url],
  );
  await waitFor(`load ${url}`, () => run(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`));
}

/** Error messages from add-on code (pages, background, workers) in the browser console. */
async function addonErrors() {
  return inChrome(`return Services.console.getMessageArray()
    .filter((m) => m instanceof Ci.nsIScriptError && !(m.flags & Ci.nsIScriptError.warningFlag) && /moz-extension:/.test(m.sourceName || m.errorMessage))
    .map((m) => m.errorMessage + ' (' + m.sourceName + ':' + m.lineNumber + ')');`);
}

async function waitFor(what, fn, timeout = 20_000) {
  const end = Date.now() + timeout;
  let last;
  for (;;) {
    const v = await fn().catch((e) => void (last = e));
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}${last ? ` (last error: ${last.message})` : ''}`);
    await sleep(150);
  }
}

const step = (s) => console.log(`\n• ${s}`);
const ok = (s) => console.log(`  ✓ ${s}`);

// ---------------------------------------------------------------------------

async function main() {
  if (!existsSync(join(EXT, 'manifest.json'))) throw new Error('Build first: npm run build:firefox');
  await mkdir(OUT, { recursive: true });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

  const profile = await mkdtemp(join(tmpdir(), 'history-agent-e2e-ff-'));
  const hosts = [...new Set([...SITES.map((s) => new URL(s.url).hostname), new URL(API).hostname])];
  const prefs = {
    // Resolve the *.test sites to the local server.
    'network.dns.localDomains': hosts.join(','),
    // The test sites are plain http on purpose; don't upgrade them.
    'dom.security.https_first': false,
    'dom.security.https_first_schemeless': false,
    // A fixed internal address for the add-on, so its pages can be opened.
    'extensions.webextensions.uuids': JSON.stringify({ [ADDON_ID]: UUID }),
    // Let the OS pick a free port; Firefox writes it to MarionetteActivePort.
    'marionette.port': 0,
    'browser.shell.checkDefaultBrowser': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    'toolkit.telemetry.reportingpolicy.firstRun': false,
  };
  await writeFile(
    join(profile, 'user.js'),
    Object.entries(prefs)
      .map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`)
      .join('\n'),
  );

  const firefox = spawn(findFirefox(), ['--headless', '--no-remote', '--marionette', '--profile', profile, 'about:blank'], {
    stdio: 'ignore',
    // Lets the script use the browser's own chrome to open add-on pages and
    // read the console. Only this throwaway test browser gets it.
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1' },
  });
  const port = await waitFor('Marionette', () => readFile(join(profile, 'MarionetteActivePort'), 'utf8').then(Number), 30_000);
  const socket = connect(port, '127.0.0.1');
  await new Promise((r, j) => (socket.once('connect', r), socket.once('error', j)));
  mn = new Marionette(socket);
  await sleep(200);
  await mn.send('WebDriver:NewSession', { capabilities: {} });
  const base = `moz-extension://${UUID}`;

  try {
    step('Browse some sites before installing');
    const browsing = await openTab('about:blank');
    for (const s of BEFORE_INSTALL) await browsing.goto(s.url);
    ok(`${BEFORE_INSTALL.length} pages visited`);

    step('Install: nothing is copied before the user agrees');
    const { value: addon } = await mn.send('Addon:Install', { path: EXT, temporary: true });
    assert.equal(addon, ADDON_ID);
    // An add-on page to read the archive from; it doesn't count as an open panel.
    const probe = await openTab(`${base}/options.html`);
    const importState = () => probe.eval(`browser.storage.local.get('importStatus').then((s) => s.importStatus?.state)`);
    await waitFor('the question', () => probe.eval(`!!document.getElementById('agree')`));
    // A visit (to the site that is the busiest anyway) and a forced import, while undecided.
    await browsing.goto(BEFORE_INSTALL.find((s) => s.url.includes('stripe-docs')).url);
    await probe.eval(`browser.runtime.sendMessage({ type: 'reimport' }).catch(() => {})`);
    await sleep(1500);
    assert.deepEqual(await probe.eval(`indexedDB.databases().then((d) => d.map((x) => x.name))`), [], 'no archive before agreeing');
    assert.equal(await importState(), undefined, 'no import before agreeing');
    await probe.shot('0-consent');
    await mn.send('Marionette:SetContext', { value: 'chrome' });
    const { value: asking } = await mn.send('WebDriver:TakeScreenshot', { full: false, hash: false });
    await mn.send('Marionette:SetContext', { value: 'content' });
    await writeFile(join(OUT, '0-consent-sidebar.png'), Buffer.from(asking, 'base64'));
    ok('the settings page asks; a visit and a forced import stored nothing');

    step('Agree: history import, and the open sidebar indexes');
    await probe.eval(`document.getElementById('agree').click()`);
    await waitFor('import done', async () => (await importState()) === 'done').catch(async (e) => {
      console.error('location:', await probe.eval('location.href'), 'has browser:', await probe.eval(`typeof browser`));
      console.error('storage:', await probe.eval(`browser.storage.local.get(null)`));
      console.error('add-on errors:', await addonErrors());
      throw e;
    });
    const counts = () =>
      probe.eval(`new Promise((resolve) => {
        const open = indexedDB.open('history-agent');
        open.onsuccess = () => {
          const db = open.result, tx = db.transaction(['pages', 'vectors']);
          const pages = tx.objectStore('pages').count(), vectors = tx.objectStore('vectors').count();
          tx.oncomplete = () => { db.close(); resolve({ pages: pages.result, vectors: vectors.result }); };
        };
      })`);
    await waitFor('all pages imported', async () => (await counts()).pages === BEFORE_INSTALL.length);
    ok(`${BEFORE_INSTALL.length} pages imported from browser history`);
    await waitFor('background index', async () => (await counts()).vectors === BEFORE_INSTALL.length, 90_000).catch(async (e) => {
      console.error('progress:', await probe.eval(`browser.storage.local.get(['indexProgress', 'settings'])`));
      console.error('counts:', await counts());
      throw e;
    });
    assert.ok(await sidebarOpen(), 'Firefox opened the sidebar on install');
    ok('Firefox opened the sidebar on install; it indexed every page by meaning');
    await mn.send('WebDriver:SetWindowRect', { width: 1280, height: 800 });
    await sleep(500);
    await mn.send('Marionette:SetContext', { value: 'chrome' });
    const { value: shot } = await mn.send('WebDriver:TakeScreenshot', { full: false, hash: false });
    await mn.send('Marionette:SetContext', { value: 'content' });
    await writeFile(join(OUT, '0-sidebar.png'), Buffer.from(shot, 'base64'));

    step('Configure the stand-in provider');
    await probe.eval(`browser.storage.local.set({ settings: { apiKey: 'e2e-placeholder', baseUrl: '${API}' } })`);
    await probe.close();
    ok('provider set');

    step('Open the panel page');
    const panel = await openTab(`${base}/sidepanel.html`, { width: 380, height: 760 });
    const status = () => panel.eval(`document.getElementById('status').textContent`);
    await waitFor('page count shown', async () => /^10 pages/.test(await status())).catch(async (e) => {
      console.error('status:', await status());
      throw e;
    });
    ok('status shows 10 pages');
    await panel.shot('1-empty');

    step('Live update: a visit while the panel is open');
    await browsing.goto(LATER.url);
    await waitFor('panel counted the new page', async () => /^11 pages/.test(await status()));
    ok('the panel added the page in place');

    step('Matches as you type (no AI)');
    await panel.eval(`document.getElementById('input').focus()`);
    await panel.type('math editor integral');
    const options = await waitFor('suggestions', async () => {
      const rows = await panel.eval(`[...document.querySelectorAll('#suggest [role=option]')].map((r) => r.textContent)`);
      return rows.length > 1 && rows;
    });
    assert.match(options[0], /^Ask “math editor integral”/);
    assert.ok(options.some((o) => o.includes('Corca')), 'Corca is suggested');
    ok(`${options.length - 1} pages suggested`);
    await panel.shot('2-suggestions');
    await panel.key('Escape');
    await panel.eval(`document.getElementById('input').value = ''`);

    step('Ask: local matches, one tool step, streamed answer');
    await panel.eval(`document.getElementById('input').focus()`);
    await panel.type('there was this math app where you could type integrals, which site was it?');
    await panel.key('Enter');
    await waitFor('answer finished', () => panel.eval(`!!document.querySelector('.turn .meta:not([hidden]) .stats')`), 30_000).catch(async (e) => {
      console.error('turn:', await panel.eval(`document.querySelector('.turn')?.innerText`));
      throw e;
    });
    const first = await panel.eval(`(() => {
      const t = document.querySelector('.turn');
      return {
        answer: t.querySelector('.answer').innerText,
        cites: [...t.querySelectorAll('.cite')].map((a) => ({ text: a.textContent, href: a.href })),
        stats: t.querySelector('.meta .stats').textContent,
      };
    })()`);
    await panel.shot('3-answer');
    assert.equal(requests.length, 2, 'two model calls: search, then answer');
    const [r1, r2] = requests;
    assert.equal(r1.auth, 'Bearer e2e-placeholder');
    assert.match(r1.body.messages.at(-1).content, /Matches on this device:\np1 /);
    assert.deepEqual(r2.body.messages.slice(0, r1.body.messages.length), r1.body.messages, 'request 2 extends request 1');
    assert.ok(first.cites.length >= 1 && first.cites[0].href.startsWith('http://'), 'answer cites a real link');
    ok(`answer: ${first.answer.replace(/\n+/g, ' ')}`);
    ok(`citations: ${first.cites.map((c) => c.text).join(', ')}; meta "${first.stats}"`);

    step('Closing the sidebar resumes background indexing');
    await probeVectorRebuild(panel, base);

    step('Settings page');
    const settings = await openTab(`${base}/options.html`, { width: 900, height: 1250 });
    await waitFor('stats', async () => /^11 pages/.test(await settings.eval(`document.getElementById('stats').textContent`)));
    assert.equal(await settings.eval(`document.body.innerText.includes('e2e-placeholder')`), false, 'the saved key never appears');
    const test = await settings.eval(
      `(document.getElementById('testKey').click(), new Promise((r) => setTimeout(() => r(document.getElementById('testResult').textContent), 1500)))`,
    );
    assert.match(test, /Connected/);
    ok(`connection test: "${test}"`);
    await settings.shot('5-settings');

    step('Errors');
    errors.push(...(await addonErrors()));
    assert.deepEqual(errors, [], 'no errors from add-on code');
    ok('no console errors');

    console.log(`\nAll checks passed. Screenshots: ${OUT}`);
  } finally {
    await mn?.send('WebDriver:DeleteSession').catch(() => {});
    firefox.kill();
    server.close();
    await sleep(800);
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

/** Deletes one vector, closes the panel, and waits for the background to rebuild it. */
async function probeVectorRebuild(panel, base) {
  await panel.eval(`new Promise((resolve) => {
    const open = indexedDB.open('history-agent');
    open.onsuccess = () => { const db = open.result; const tx = db.transaction('vectors', 'readwrite'); tx.objectStore('vectors').delete('${LATER.url}'); tx.oncomplete = () => { db.close(); resolve(); }; };
  })`);
  await panel.close();
  await inChrome(`SidebarController.hide();`);
  await waitFor('sidebar closed', async () => !(await sidebarOpen()));
  const probe = await openTab(`${base}/options.html`);
  const vectors = () =>
    probe.eval(`new Promise((resolve) => {
      const open = indexedDB.open('history-agent');
      open.onsuccess = () => { const db = open.result; const r = db.transaction('vectors').objectStore('vectors').count(); r.onsuccess = () => { db.close(); resolve(r.result); }; };
    })`);
  await waitFor('missing vector rebuilt', async () => (await vectors()) === BEFORE_INSTALL.length + 1, 60_000).catch(async (e) => {
    console.error('vectors:', await vectors(), 'progress:', await probe.eval(`browser.storage.local.get('indexProgress')`));
    console.error('add-on errors:', await addonErrors());
    throw e;
  });
  await probe.close();
  ok('with no panel open, the background indexer embedded the missing page');
}

main().catch((err) => {
  console.error(`\n✗ ${err.stack ?? err}`);
  if (errors.length) console.error('Errors seen:\n' + errors.join('\n'));
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 1500);
});
