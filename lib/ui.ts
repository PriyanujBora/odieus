import { browser } from 'wxt/browser';
import { icon } from './icons';

/**
 * Site icon from the browser's own favicon cache (Chromium `favicon`
 * permission): no request goes to the site. Firefox has no equivalent, so
 * it gets a neutral globe.
 */
export function favicon(pageUrl: string): Element {
  if (import.meta.env.FIREFOX) {
    const g = icon('globe', 16);
    g.classList.add('favicon');
    return g;
  }
  const img = document.createElement('img');
  img.className = 'favicon';
  img.alt = '';
  img.decoding = 'async';
  img.loading = 'lazy';
  img.src = `${faviconBase()}?pageUrl=${encodeURIComponent(pageUrl)}&size=32`;
  return img;
}

let base: string | undefined;
const faviconBase = () => (base ??= (browser.runtime.getURL as (p: string) => string)('/_favicon/'));

/**
 * Open a page the way the browser's own side panels do: in the current tab,
 * or a new tab with Ctrl/⌘, Shift or the middle button.
 */
export function openPage(url: string, e?: MouseEvent | KeyboardEvent): void {
  const newTab = !!e && (e.ctrlKey || e.metaKey || e.shiftKey || ('button' in e && e.button === 1));
  if (newTab) void browser.tabs.create({ url, active: !!e?.shiftKey });
  else void browser.tabs.update({ url });
}

/** Make a link open like `openPage`, keeping the real href for hover, copy and middle-click. */
export function wireLink(a: HTMLAnchorElement, url: string): void {
  a.href = url;
  a.rel = 'noopener noreferrer';
  a.target = '_blank';
  a.addEventListener('click', (e) => {
    e.preventDefault();
    openPage(url, e);
  });
}

/** 1234 -> "1.2k", 12345 -> "12k". */
export function compact(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${Math.round(n / 1000)}k`;
}

/** 320 -> "320ms", 1840 -> "1.8s", 65000 -> "1m 5s". */
export function duration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const monthDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const fullDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** "14:03", "Yesterday", "Mon", "Nov 23", "Nov 23, 2025". */
export function relativeDay(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const days = Math.floor((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days <= 0) return time.format(d);
  if (days === 1) return 'Yesterday';
  if (days < 7) return weekday.format(d);
  return d.getFullYear() === today.getFullYear() ? monthDay.format(d) : fullDate.format(d);
}

/** "https://www.github.com/x" -> "github.com". */
export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

let toastEl: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** A short confirmation at the bottom of the page ("Saved", "Copied"). */
export function toast(message: string): void {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    toastEl.setAttribute('role', 'status');
    document.body.append(toastEl);
  }
  toastEl.replaceChildren(icon('check', 14), message);
  // Restart the entrance if it is already showing.
  toastEl.classList.remove('show');
  void toastEl.offsetWidth;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl?.classList.remove('show'), 1600);
}

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...children);
  return e;
}
