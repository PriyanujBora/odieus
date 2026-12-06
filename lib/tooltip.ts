/**
 * Tooltips for anything with `data-tip` (and optionally `data-kbd`, e.g.
 * "Ctrl+K", shown as key chips; Ctrl reads ⌘ on a Mac).
 *
 * One element and a few delegated listeners serve the whole page, so there is
 * nothing per trigger and no work until something is hovered.
 *
 * Timing, as in Linear: the first tooltip waits a moment, so passing the
 * pointer over the UI doesn't flash them. Once one has been shown, the next
 * appears at once and without animation, until the pointer has been off all
 * triggers for a short while. Keyboard focus shows a tooltip immediately.
 */

const DELAY = 500;
/** How long after a tooltip closes the next one still opens instantly. */
const SKIP = 400;
const GAP = 6;
const MARGIN = 6;

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

let tip: HTMLDivElement | null = null;
let current: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let warmUntil = 0;

/** Set or clear an element's tooltip from code. */
export function setTip(el: HTMLElement, text: string | null, kbd?: string): void {
  if (text) el.dataset.tip = text;
  else delete el.dataset.tip;
  if (kbd) el.dataset.kbd = kbd;
  else delete el.dataset.kbd;
  if (el === current) text ? fill(el) : hide();
}

export function initTooltips(root: Document = document): void {
  root.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = trigger(e.target);
    if (el === current) return;
    if (!el) return;
    open(el, Date.now() < warmUntil);
  });
  root.addEventListener('pointerout', (e) => {
    if (!current) return clearTimeout(timer);
    const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (to && current.contains(to)) return;
    if (trigger(to) !== current) hide();
  });
  root.addEventListener('focusin', (e) => {
    const el = trigger(e.target);
    if (el && el.matches(':focus-visible')) open(el, true);
  });
  root.addEventListener('focusout', () => hide());
  root.addEventListener('pointerdown', () => hide(true), true);
  root.addEventListener('keydown', (e) => e.key === 'Escape' && hide(true), true);
  root.addEventListener('scroll', () => hide(true), { capture: true, passive: true });
  window.addEventListener('blur', () => hide(true));
}

function trigger(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;
}

function open(el: HTMLElement, instant: boolean) {
  clearTimeout(timer);
  const wasShown = !!current && tip?.dataset.state === 'open';
  current = el;
  if (instant || wasShown) show(el, false);
  else timer = setTimeout(() => current === el && show(el, true), DELAY);
}

function show(el: HTMLElement, animate: boolean) {
  if (!el.isConnected || !el.dataset.tip) return;
  tip ??= create();
  fill(el);
  tip.dataset.animate = String(animate);
  tip.dataset.state = 'open';
  place(el);
  if (el.getAttribute('aria-label') !== el.dataset.tip) el.setAttribute('aria-describedby', tip.id);
}

/** Closes the tooltip. `reset` also ends the instant-open window (a click, Esc, scroll). */
function hide(reset = false) {
  clearTimeout(timer);
  if (current?.getAttribute('aria-describedby') === tip?.id) current?.removeAttribute('aria-describedby');
  const wasOpen = tip?.dataset.state === 'open';
  current = null;
  if (tip) tip.dataset.state = 'closed';
  if (wasOpen && !reset) warmUntil = Date.now() + SKIP;
  if (reset) warmUntil = 0;
}

function create(): HTMLDivElement {
  const el = document.createElement('div');
  el.id = 'tooltip';
  el.className = 'tooltip';
  el.setAttribute('role', 'tooltip');
  el.dataset.state = 'closed';
  document.body.append(el);
  return el;
}

function fill(el: HTMLElement) {
  if (!tip) return;
  const text = document.createElement('span');
  text.textContent = el.dataset.tip ?? '';
  const parts: Node[] = [text];
  if (el.dataset.kbd) {
    const keys = document.createElement('span');
    keys.className = 'keys';
    for (const k of el.dataset.kbd.split('+')) {
      const kbd = document.createElement('kbd');
      kbd.textContent = MAC && k === 'Ctrl' ? '⌘' : k;
      keys.append(kbd);
    }
    parts.push(keys);
  }
  tip.replaceChildren(...parts);
}

/** Above the trigger, or below it when there's no room; kept inside the window. */
function place(el: HTMLElement) {
  if (!tip) return;
  const r = el.getBoundingClientRect();
  const w = tip.offsetWidth;
  const h = tip.offsetHeight;
  const below = r.top - GAP - h < MARGIN;
  const top = below ? r.bottom + GAP : r.top - GAP - h;
  const left = Math.min(Math.max(r.left + r.width / 2 - w / 2, MARGIN), window.innerWidth - w - MARGIN);
  tip.dataset.side = below ? 'bottom' : 'top';
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}
