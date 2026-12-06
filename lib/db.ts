import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { PageRecord, VectorRecord, VisitRecord } from './types';

/** Longest page text kept per page. */
export const MAX_TEXT_CHARS = 100_000;

interface ArchiveDB extends DBSchema {
  pages: {
    key: string;
    value: PageRecord;
    indexes: { lastVisit: number; domain: string };
  };
  visits: {
    key: string;
    value: VisitRecord;
    indexes: { time: number; url: string };
  };
  /** On-device embeddings for semantic search. Derived data: rebuilt from pages when missing. */
  vectors: {
    key: string;
    value: VectorRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<ArchiveDB>> | null = null;

export function openArchive(name = 'history-agent'): Promise<IDBPDatabase<ArchiveDB>> {
  dbPromise ??= openDB<ArchiveDB>(name, 2, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const pages = db.createObjectStore('pages', { keyPath: 'url' });
        pages.createIndex('lastVisit', 'lastVisit');
        pages.createIndex('domain', 'domain');
        const visits = db.createObjectStore('visits', { keyPath: 'id' });
        visits.createIndex('time', 'time');
        visits.createIndex('url', 'url');
      }
      if (oldVersion < 2) db.createObjectStore('vectors', { keyPath: 'url' });
    },
  });
  return dbPromise;
}

/** For tests: forget the cached connection. */
export async function closeArchive(): Promise<void> {
  if (dbPromise) (await dbPromise).close();
  dbPromise = null;
}

export function visitId(url: string, time: number): string {
  return `${url}|${Math.round(time)}`;
}

/** Insert or merge history metadata. Never drops captured text. */
export async function upsertPages(
  items: Array<Pick<PageRecord, 'url' | 'title' | 'domain' | 'lastVisit' | 'visitCount'>>,
): Promise<void> {
  const db = await openArchive();
  const tx = db.transaction('pages', 'readwrite');
  for (const item of items) {
    const existing = await tx.store.get(item.url);
    await tx.store.put({
      ...existing,
      ...item,
      title: item.title || existing?.title || '',
      lastVisit: Math.max(item.lastVisit, existing?.lastVisit ?? 0),
      visitCount: Math.max(item.visitCount, existing?.visitCount ?? 0),
    });
  }
  await tx.done;
}

export async function addVisits(visits: VisitRecord[]): Promise<void> {
  const db = await openArchive();
  const tx = db.transaction('visits', 'readwrite');
  for (const v of visits) await tx.store.put(v);
  await tx.done;
}

export async function setPageText(
  url: string,
  fields: { title: string; domain: string; text: string; time: number },
): Promise<void> {
  const db = await openArchive();
  const tx = db.transaction('pages', 'readwrite');
  const existing = await tx.store.get(url);
  await tx.store.put({
    url,
    title: fields.title || existing?.title || '',
    domain: fields.domain,
    lastVisit: Math.max(existing?.lastVisit ?? 0, fields.time),
    visitCount: existing?.visitCount ?? 1,
    text: fields.text.slice(0, MAX_TEXT_CHARS),
    textCapturedAt: fields.time,
  });
  await tx.done;
}

export async function getPage(url: string): Promise<PageRecord | undefined> {
  return (await openArchive()).get('pages', url);
}

export async function getAllPages(): Promise<PageRecord[]> {
  return (await openArchive()).getAll('pages');
}

export async function getVisitsBetween(from: number, to: number): Promise<VisitRecord[]> {
  return (await openArchive()).getAllFromIndex('visits', 'time', IDBKeyRange.bound(from, to));
}

export async function getVisitsForUrl(url: string): Promise<VisitRecord[]> {
  return (await openArchive()).getAllFromIndex('visits', 'url', url);
}

/** Remove pages, all their visits and their embeddings. */
export async function deleteUrls(urls: string[]): Promise<void> {
  const db = await openArchive();
  const tx = db.transaction(['pages', 'visits', 'vectors'], 'readwrite');
  const pages = tx.objectStore('pages');
  const vectors = tx.objectStore('vectors');
  const visitIndex = tx.objectStore('visits').index('url');
  for (const url of urls) {
    await pages.delete(url);
    await vectors.delete(url);
    let cursor = await visitIndex.openCursor(url);
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
  }
  await tx.done;
}

/** Remove archived pages whose site is now excluded. Returns how many were removed. */
export async function purgeExcluded(isExcludedUrl: (url: string) => boolean): Promise<number> {
  const urls = (await getAllPages()).map((p) => p.url).filter(isExcludedUrl);
  if (urls.length) await deleteUrls(urls);
  return urls.length;
}

export async function clearArchive(): Promise<void> {
  const db = await openArchive();
  const tx = db.transaction(['pages', 'visits', 'vectors'], 'readwrite');
  await tx.objectStore('pages').clear();
  await tx.objectStore('visits').clear();
  await tx.objectStore('vectors').clear();
  await tx.done;
}

export async function getAllVectors(): Promise<VectorRecord[]> {
  return (await openArchive()).getAll('vectors');
}

export async function putVectors(records: VectorRecord[]): Promise<void> {
  const db = await openArchive();
  const tx = db.transaction('vectors', 'readwrite');
  for (const r of records) await tx.store.put(r);
  await tx.done;
}

/** Remove embeddings for the given URLs, or all of them (semantic search turned off). */
export async function deleteVectors(urls?: string[]): Promise<void> {
  const db = await openArchive();
  const tx = db.transaction('vectors', 'readwrite');
  if (urls) for (const url of urls) await tx.store.delete(url);
  else await tx.store.clear();
  await tx.done;
}

export async function archiveStats(): Promise<{
  pages: number;
  visits: number;
  withText: number;
  /** Pages with a meaning-search vector. */
  vectors: number;
  oldestVisit?: number;
}> {
  const db = await openArchive();
  let withText = 0;
  let cursor = await db.transaction('pages').store.openCursor();
  while (cursor) {
    if (cursor.value.text) withText++;
    cursor = await cursor.continue();
  }
  const oldest = await db.transaction('pages').store.index('lastVisit').openCursor();
  return {
    pages: await db.count('pages'),
    visits: await db.count('visits'),
    withText,
    vectors: await db.count('vectors'),
    oldestVisit: oldest?.value.lastVisit,
  };
}
