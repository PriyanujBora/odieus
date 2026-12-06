import { browser } from 'wxt/browser';
import { addVisits, upsertPages, visitId } from './db';
import { domainOf, isExcluded, isWebUrl } from './exclusions';
import type { ImportStatus, VisitRecord } from './types';

const STATUS_KEY = 'importStatus';
const CHUNK = 40;

export async function getImportStatus(): Promise<ImportStatus> {
  const s = await browser.storage.local.get(STATUS_KEY);
  return (s[STATUS_KEY] as ImportStatus) ?? { state: 'idle', done: 0, total: 0 };
}

async function setStatus(status: ImportStatus) {
  await browser.storage.local.set({ [STATUS_KEY]: status });
}

let running = false;

/**
 * Copy everything the browser still has (Chrome: about 90 days) into the
 * archive: page metadata plus individual visits. Safe to run again.
 */
export async function importBrowserHistory(excludedPatterns: string[]): Promise<void> {
  if (running) return;
  running = true;
  try {
    // Chrome reads 0 as "no limit" but Firefox rejects it, so ask for the largest allowed.
    const items = (await browser.history.search({ text: '', startTime: 0, maxResults: 2 ** 31 - 1 })).filter(
      (i) => i.url && isWebUrl(i.url) && !isExcluded(i.url, excludedPatterns),
    );
    await setStatus({ state: 'running', done: 0, total: items.length });

    await upsertPages(
      items.map((i) => ({
        url: i.url!,
        title: i.title ?? '',
        domain: domainOf(i.url!),
        lastVisit: i.lastVisitTime ?? 0,
        visitCount: i.visitCount ?? 1,
      })),
    );

    // Individual visits, so the agent can rebuild sessions. Each history call
    // also keeps the MV3 service worker alive while this runs.
    for (let i = 0; i < items.length; i += CHUNK) {
      const chunk = items.slice(i, i + CHUNK);
      const perUrl = await Promise.all(
        chunk.map(async (item) => {
          const visits = await browser.history.getVisits({ url: item.url! });
          return visits
            .filter((v) => v.visitTime !== undefined)
            .map<VisitRecord>((v) => ({ id: visitId(item.url!, v.visitTime!), url: item.url!, time: v.visitTime! }));
        }),
      );
      await addVisits(perUrl.flat());
      await setStatus({ state: 'running', done: Math.min(i + CHUNK, items.length), total: items.length });
    }
    await setStatus({ state: 'done', done: items.length, total: items.length, finishedAt: Date.now() });
  } catch (err) {
    await setStatus({ state: 'error', done: 0, total: 0, error: err instanceof Error ? err.message : String(err) });
  } finally {
    running = false;
  }
}
