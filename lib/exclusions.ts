/** Special pattern: any site addressed by a raw IP address (local servers, internal tools). */
export const IP_ADDRESS_PATTERN = '<ip-address>';

const DEFAULTS_V1 = [
  '*bank*',
  'paypal.com',
  '*.paypal.com',
  '*health*',
  '*mychart*',
  '*patient*',
  'mail.google.com',
  'accounts.google.com',
  'outlook.live.com',
  'outlook.office.com',
  'login.*',
  'auth.*',
];

/** Added in v2: local development servers, internal IP-addressed tools and adult sites. */
export const ADDED_IN_V2 = [
  'localhost',
  '*.localhost',
  IP_ADDRESS_PATTERN,
  '*porn*',
  '*xxx*',
  '*xnxx*',
  '*xvideos*',
  '*xhamster*',
  '*redgifs*',
  '*onlyfans*',
  '*chaturbate*',
  '*hentai*',
  '*nsfw*',
];

export const EXCLUSION_DEFAULTS_VERSION = 2;

/**
 * Sites that are never stored, captured or sent to the AI.
 * Patterns match the hostname; `*` matches any run of characters.
 */
export const DEFAULT_EXCLUDED_PATTERNS = [...DEFAULTS_V1, ...ADDED_IN_V2];

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Hostname is an IPv4 address or a bracketed IPv6 address. */
export function isIpHost(host: string): boolean {
  return IPV4.test(host) || host.startsWith('[');
}

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** Only ordinary web pages go into the archive. */
export function isWebUrl(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://');
}

function patternToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .trim()
    .toLowerCase()
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

export function isExcluded(url: string, patterns: string[]): boolean {
  const host = domainOf(url);
  if (!host) return true;
  return patterns
    .filter((p) => p.trim().length > 0)
    .some((p) => (p.trim() === IP_ADDRESS_PATTERN ? isIpHost(host) : patternToRegExp(p).test(host)));
}

/** Parse the settings textarea: one pattern per line, `#` comments allowed. */
export function parsePatterns(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.replace(/#.*/, '').trim())
    .filter((line) => line.length > 0);
}
