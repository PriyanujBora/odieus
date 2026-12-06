import { Readability } from '@mozilla/readability';
import { browser } from 'wxt/browser';
import { isExcluded } from '@/lib/exclusions';
import { MAX_TEXT_CHARS } from '@/lib/db';
import { migrateSettings } from '@/lib/settings';
import type { Settings } from '@/lib/types';

/** Wait for client-rendered pages to settle before reading them. */
const SETTLE_MS = 2500;

export default defineContentScript({
  // Registered at runtime by the background script, and only after the user
  // turns page capture on and grants access to all sites.
  registration: 'runtime',
  main() {
    void capture();
  },
});

async function capture() {
  if (window.top !== window) return;
  if (location.protocol !== 'https:' && location.protocol !== 'http:') return;

  const stored = await browser.storage.local.get('settings');
  const { settings } = migrateSettings((stored.settings as Partial<Settings>) ?? {});
  if (!settings.captureEnabled || isExcluded(location.href, settings.excludedPatterns)) return;

  await new Promise((r) => setTimeout(r, SETTLE_MS));
  const text = extractText();
  if (text.length < 200) return; // nothing worth saving

  await browser.runtime.sendMessage({ type: 'capture', url: location.href, title: document.title, text });
}

function extractText(): string {
  try {
    const article = new Readability(document.cloneNode(true) as Document).parse();
    const text = article?.textContent?.trim();
    if (text && text.length > 200) return normalise(text);
  } catch {
    /* fall back to the visible text */
  }
  return normalise(document.body?.innerText ?? '');
}

function normalise(text: string): string {
  return text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_TEXT_CHARS);
}
