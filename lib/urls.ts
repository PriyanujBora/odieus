/** Query parameters that only track clicks; they say nothing about the page. */
const TRACKING_PARAMS = new Set([
  'gclid', 'gclsrc', 'dclid', 'fbclid', 'msclkid', 'yclid', 'twclid', 'igshid', 'mc_cid', 'mc_eid',
  'ref', 'ref_src', 'ref_url', 'si', 'spm', 'trk', '_hsenc', '_hsmi', 'mkt_tok',
]);

/** Search engines whose result URLs carry long opaque state: keep only the query. */
const SEARCH_HOSTS = /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com|search\.brave\.com)$/;

/**
 * Shorter URL for sending to the AI: drops tracking parameters, and keeps only
 * `q` on search-engine result pages. Tools accept these short URLs back and
 * resolve them to the archived page.
 */
export function cleanUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return raw;
  }
  if (SEARCH_HOSTS.test(u.hostname) && u.searchParams.has('q')) {
    const q = u.searchParams.get('q') ?? '';
    u.search = '';
    u.searchParams.set('q', q);
  } else {
    for (const key of [...u.searchParams.keys()]) {
      if (key.startsWith('utm_') || TRACKING_PARAMS.has(key)) u.searchParams.delete(key);
    }
  }
  u.hash = u.hash.length > 60 ? '' : u.hash;
  return u.toString();
}

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
