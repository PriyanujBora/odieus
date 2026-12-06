import { browser } from 'wxt/browser';
import { getAllPages } from '@/lib/db';
import type { IndexerMessage } from '@/lib/messages';
import { SemanticSearch, WorkerEmbedder } from '@/lib/semantic';

/**
 * Builds the meaning index while the side panel is closed: a Chrome offscreen
 * document, or a hidden frame in Firefox's background page. The background
 * closes it when the panel opens (the panel then indexes) or when it is done.
 * Each batch is saved as it goes, so closing it early loses at most one batch.
 *
 * Offscreen documents can use chrome.runtime only, so progress is reported to
 * the background, which stores it for the settings page.
 */
function report(msg: IndexerMessage) {
  if (window.parent !== window) window.parent.postMessage(msg, location.origin);
  else browser.runtime.sendMessage(msg).catch(() => {});
}

async function run() {
  const search = new SemanticSearch(new WorkerEmbedder());
  let last = 0;
  await search.sync(await getAllPages(), ({ done, total }) => {
    if (Date.now() - last < 1000 && done < total) return; // about once a second
    last = Date.now();
    report({ type: 'index-progress', done, total });
  });
  search.dispose();
  report({ type: 'index-done', error: search.failed ?? undefined });
}

void run();
