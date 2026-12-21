import { browser } from 'wxt/browser';
import { hasConsent, onConsent } from '@/lib/consent';
import { addVisits, clearArchive, deleteUrls, getPage, purgeExcluded, setPageText, upsertPages, visitId } from '@/lib/db';
import { shouldMirrorRemoval } from '@/lib/deletions';
import { domainOf, isExcluded, isWebUrl } from '@/lib/exclusions';
import { getImportStatus, importBrowserHistory } from '@/lib/importer';
import { loadSettings, onSettingsChanged } from '@/lib/settings';
import type { Settings } from '@/lib/types';
import { PANEL_PORT, type ArchiveChange, type IndexerMessage } from '@/lib/messages';

export type CaptureMessage = { type: 'capture'; url: string; title: string; text: string };
export type BackgroundMessage = CaptureMessage | { type: 'reimport' };

function announce(change: Omit<ArchiveChange, 'type'>) {
  // No listener (panel closed) is normal.
  browser.runtime.sendMessage({ type: 'archive-changed', ...change } satisfies ArchiveChange).catch(() => {});
}

// --- Meaning index while the panel is closed --------------------------------
// The indexer page runs the model only while no panel is open; an open panel
// indexes by itself, so the model is never loaded twice.

const INDEXER = '/offscreen.html';
let openPanels = 0;
let indexerFrame: HTMLIFrameElement | null = null; // Firefox: a hidden frame in the background page

async function panelOpen(): Promise<boolean> {
  if (openPanels > 0) return true;
  if (import.meta.env.FIREFOX) return false;
  // The count is lost if the service worker restarts; ask the browser too.
  const panels = await browser.runtime.getContexts({ contextTypes: [browser.runtime.ContextType.SIDE_PANEL] });
  return panels.length > 0;
}

async function indexerRunning(): Promise<boolean> {
  if (import.meta.env.FIREFOX) return indexerFrame !== null;
  const docs = await browser.runtime.getContexts({ contextTypes: [browser.runtime.ContextType.OFFSCREEN_DOCUMENT] });
  return docs.length > 0;
}

async function startIndexer() {
  if (!(await hasConsent())) return;
  const settings = await loadSettings();
  if (!settings.semanticSearch || (await panelOpen()) || (await indexerRunning())) return;
  if (import.meta.env.FIREFOX) {
    indexerFrame = document.createElement('iframe');
    indexerFrame.src = browser.runtime.getURL(INDEXER);
    document.body.append(indexerFrame);
    return;
  }
  await browser.offscreen
    .createDocument({
      url: INDEXER,
      reasons: [browser.offscreen.Reason.WORKERS],
      justification: 'Builds the on-device index for searching history by meaning.',
    })
    .catch(() => {}); // already open
}

async function stopIndexer() {
  if (import.meta.env.FIREFOX) {
    indexerFrame?.remove();
    indexerFrame = null;
  } else if (await indexerRunning()) {
    await browser.offscreen.closeDocument().catch(() => {});
  }
}

function onIndexerMessage(msg: IndexerMessage) {
  if (msg.type === 'index-progress') {
    void browser.storage.local.set({ indexProgress: { done: msg.done, total: msg.total, at: Date.now() } });
  } else if (msg.type === 'index-done') {
    if (msg.error) void browser.storage.local.set({ indexProgress: { error: msg.error, at: Date.now() } });
    void stopIndexer();
  }
}

/**
 * The browser reports a visit before the page has loaded its title, so a new
 * page often arrives untitled. Read the title back from history once the page
 * has had time to load; without it the page can hardly be found.
 */
async function backfillTitle(url: string, since: number) {
  for (const wait of [3000, 12_000]) {
    await new Promise((r) => setTimeout(r, wait));
    const items = await browser.history.search({ text: '', startTime: since - 1000, maxResults: 100 });
    const title = items.find((i) => i.url === url)?.title;
    if (!title) continue;
    const page = await getPage(url);
    if (!page || page.title) return; // deleted meanwhile, or already titled
    await upsertPages([{ ...page, title }]);
    announce({ upserted: [url] });
    return;
  }
}

const CAPTURE_SCRIPT_ID = 'page-capture';
const ALL_SITES = { origins: ['<all_urls>'] };

/** Register the capture content script only while capture is on, agreed to and permitted. */
async function syncCaptureScript(settings: Settings) {
  const registered = await browser.scripting.getRegisteredContentScripts({ ids: [CAPTURE_SCRIPT_ID] });
  const permitted = await browser.permissions.contains(ALL_SITES);
  const want = settings.captureEnabled && permitted && (await hasConsent());
  if (want && registered.length === 0) {
    await browser.scripting.registerContentScripts([
      {
        id: CAPTURE_SCRIPT_ID,
        js: ['content-scripts/capture.js'],
        matches: ['http://*/*', 'https://*/*'],
        runAt: 'document_idle',
        allFrames: false,
      },
    ]);
  } else if (!want && registered.length > 0) {
    await browser.scripting.unregisterContentScripts({ ids: [CAPTURE_SCRIPT_ID] });
  }
}

/** Copy the browser's history, then index it. Does nothing until the user has agreed. */
async function importHistory() {
  if (!(await hasConsent())) return;
  await importBrowserHistory((await loadSettings()).excludedPatterns);
  announce({ reload: true });
  void startIndexer();
}

export default defineBackground(() => {
  // The toolbar button opens the panel: Chrome's side panel, or Firefox's sidebar.
  browser.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  if (import.meta.env.FIREFOX) {
    const ff = browser as unknown as {
      browserAction: { onClicked: { addListener(cb: () => void): void } };
      sidebarAction: { toggle(): Promise<void> };
    };
    ff.browserAction.onClicked.addListener(() => void ff.sidebarAction.toggle());
  }

  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    await syncCaptureScript(await loadSettings());
    // First run, or an update that changed what is stored or sent: a tab that
    // asks to copy the history, then shows the import, asks for the key and
    // says where odieus lives.
    if ((reason === 'install' || reason === 'update') && !(await hasConsent())) {
      void browser.tabs.create({ url: browser.runtime.getURL('/options.html#welcome') }).catch(() => {});
    }
    void startIndexer();
  });
  onConsent(async () => {
    await syncCaptureScript(await loadSettings());
    await importHistory();
  });
  browser.runtime.onStartup.addListener(async () => {
    await syncCaptureScript(await loadSettings());
    // Agreed, but the browser closed before the import began.
    if ((await getImportStatus()).state === 'idle') await importHistory();
    else void startIndexer();
  });

  // An open panel indexes by itself: pause the indexer while one is open.
  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== PANEL_PORT) return;
    openPanels++;
    void stopIndexer();
    port.onDisconnect.addListener(() => {
      openPanels = Math.max(0, openPanels - 1);
      if (openPanels === 0) void startIndexer();
    });
  });
  if (import.meta.env.FIREFOX) {
    window.addEventListener('message', (e: MessageEvent<IndexerMessage>) => {
      if (e.origin === location.origin) onIndexerMessage(e.data);
    });
  }

  onSettingsChanged((s) => {
    void syncCaptureScript(s);
    if (s.semanticSearch) void startIndexer();
    else void stopIndexer();
    // Newly excluded sites are removed from the archive too, not just hidden.
    void purgeExcluded((url) => isExcluded(url, s.excludedPatterns)).then((n) => n && announce({ reload: true }));
  });
  browser.permissions.onRemoved.addListener(async () => syncCaptureScript(await loadSettings()));

  // Keep the archive current as the user browses.
  browser.history.onVisited.addListener(async (item) => {
    if (!item.url || !isWebUrl(item.url) || !(await hasConsent())) return;
    const settings = await loadSettings();
    if (isExcluded(item.url, settings.excludedPatterns)) return;
    const time = item.lastVisitTime ?? Date.now();
    await upsertPages([
      { url: item.url, title: item.title ?? '', domain: domainOf(item.url), lastVisit: time, visitCount: item.visitCount ?? 1 },
    ]);
    await addVisits([{ id: visitId(item.url, time), url: item.url, time }]);
    announce({ upserted: [item.url] });
    if (!item.title && !(await getPage(item.url))?.title) void backfillTitle(item.url, time);
  });

  // Mirror deletions the user makes in the browser (setting, on by default).
  browser.history.onVisitRemoved.addListener(async (removed) => {
    const settings = await loadSettings();
    if (!settings.mirrorDeletions) return;
    if (removed.allHistory) {
      await clearArchive();
      announce({ reload: true });
      return;
    }
    const now = Date.now();
    const toDelete: string[] = [];
    for (const url of removed.urls ?? []) {
      const page = await getPage(url);
      if (shouldMirrorRemoval({ mirrorDeletions: true, archivedLastVisit: page?.lastVisit, now })) toDelete.push(url);
    }
    if (toDelete.length) {
      await deleteUrls(toDelete);
      announce({ removed: toDelete });
    }
  });

  browser.runtime.onMessage.addListener((msg: BackgroundMessage | IndexerMessage, sender) => {
    if (msg.type === 'index-progress' || msg.type === 'index-done') {
      if (sender.id === browser.runtime.id) onIndexerMessage(msg);
      return;
    }
    if (msg.type === 'reimport') {
      void importHistory();
      return;
    }
    if (msg.type === 'capture') {
      // Only accept captures from our own content script in a normal tab.
      if (sender.id !== browser.runtime.id || !sender.tab || sender.tab.incognito) return;
      void (async () => {
        const settings = await loadSettings();
        if (!settings.captureEnabled || !(await hasConsent())) return;
        if (!isWebUrl(msg.url) || isExcluded(msg.url, settings.excludedPatterns)) return;
        if (sender.tab?.url && sender.tab.url !== msg.url) return;
        await setPageText(msg.url, { title: msg.title, domain: domainOf(msg.url), text: msg.text, time: Date.now() });
        announce({ upserted: [msg.url] });
      })();
    }
  });
});
