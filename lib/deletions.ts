/** Chrome keeps about 90 days of history and drops older entries on its own. */
export const BROWSER_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
/** Margin so a page last visited just under 90 days ago still counts as expiring. */
const EXPIRY_MARGIN_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * Decide whether a URL the browser removed from its history should also be
 * removed from our archive.
 *
 * The archive outlives the browser's 90-day window, so a removal of a page
 * whose last visit is older than that window is treated as the browser's own
 * expiry, not something the user did, and the archived copy is kept.
 */
export function shouldMirrorRemoval(opts: {
  mirrorDeletions: boolean;
  archivedLastVisit: number | undefined;
  now: number;
}): boolean {
  if (!opts.mirrorDeletions) return false;
  if (opts.archivedLastVisit === undefined) return false; // nothing to delete
  const expiryCutoff = opts.now - BROWSER_RETENTION_MS + EXPIRY_MARGIN_MS;
  return opts.archivedLastVisit >= expiryCutoff;
}
