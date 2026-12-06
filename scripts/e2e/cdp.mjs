/**
 * Chrome over the DevTools protocol, for the end-to-end checks. Uses the pipe
 * transport, which is what allows loading an unpacked extension.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  const found = candidates.find((c) => c && existsSync(c));
  if (!found) throw new Error('Chrome not found; set CHROME_PATH');
  return found;
}

export class Cdp {
  #id = 0;
  #pending = new Map();
  listeners = new Set();
  constructor(proc) {
    this.out = proc.stdio[3];
    const decoder = new StringDecoder('utf8');
    let buf = '';
    proc.stdio[4].on('data', (d) => {
      buf += decoder.write(d);
      let i;
      while ((i = buf.indexOf('\0')) >= 0) {
        const msg = JSON.parse(buf.slice(0, i));
        buf = buf.slice(i + 1);
        const p = msg.id !== undefined && this.#pending.get(msg.id);
        if (p) {
          this.#pending.delete(msg.id);
          if (msg.error) p.reject(new Error(`${msg.error.message} ${msg.error.data ?? ''}`));
          else p.resolve(msg.result);
        } else for (const l of this.listeners) l(msg);
      }
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.#id;
    this.out.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject }));
  }
  once(predicate, timeout = 15_000) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.listeners.delete(l);
        reject(new Error('Timed out waiting for a DevTools event'));
      }, timeout);
      const l = (m) => {
        if (!predicate(m)) return;
        clearTimeout(t);
        this.listeners.delete(l);
        resolve(m);
      };
      this.listeners.add(l);
    });
  }
}

/**
 * Starts a headless Chrome with the given profile. Returns the protocol
 * connection, helpers to attach to targets and open tabs, and the process.
 * `hostRules` maps test host names to the local server; `args` adds flags.
 */
export function launchChrome({ profile, out, hostRules, args = [] }) {
  const proc = spawn(
    findChrome(),
    [
      '--headless=new',
      `--user-data-dir=${profile}`,
      '--remote-debugging-pipe',
      '--enable-unsafe-extension-debugging',
      ...(hostRules ? [`--host-resolver-rules=${hostRules}`] : []),
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-sync',
      '--disable-background-networking',
      '--disable-component-update',
      ...args,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
  const cdp = new Cdp(proc);

  async function attach(targetId) {
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => cdp.send(method, params, sessionId);
    await send('Runtime.enable');
    return {
      targetId,
      sessionId,
      send,
      async eval(expression) {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value;
      },
    };
  }

  async function openTab(url, size) {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const tab = await attach(targetId);
    await tab.send('Page.enable');
    if (size) await tab.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 2, mobile: false });
    tab.goto = async (to) => {
      const loaded = cdp.once((m) => m.sessionId === tab.sessionId && m.method === 'Page.loadEventFired');
      await tab.send('Page.navigate', { url: to });
      await loaded;
    };
    tab.shot = async (name) => {
      const { data } = await tab.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(out, `${name}.png`), Buffer.from(data, 'base64'));
    };
    tab.type = (text) => tab.send('Input.insertText', { text });
    tab.key = async (key, code = key, keyCode = 0) => {
      await tab.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode });
      await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode });
    };
    tab.close = () => cdp.send('Target.closeTarget', { targetId });
    await tab.goto(url);
    return tab;
  }

  return { cdp, proc, attach, openTab };
}

export async function waitFor(label, fn, timeout = 30_000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(150);
  }
  throw new Error(`Timed out: ${label} (last: ${last instanceof Error ? last.message : JSON.stringify(last)})`);
}
