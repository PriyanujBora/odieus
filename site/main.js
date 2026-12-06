/*
 * odieus.com: points every "Add to …" button at the store for the browser the
 * visitor is using, and plays the panel demo.
 */

import { LOGOS } from './logos.js';

// The store listings. Replace the IDs once each store has published odieus.
const STORES = {
  chrome: 'https://chromewebstore.google.com/detail/odieus/CHROME_EXTENSION_ID',
  edge: 'https://microsoftedge.microsoft.com/addons/detail/odieus/EDGE_EXTENSION_ID',
  firefox: 'https://addons.mozilla.org/firefox/addon/odieus/',
};
const STORE_NAMES = { chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox' };

const MAC = /Mac/.test(navigator.platform);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Browser detection */

async function detectBrowser() {
  const ua = navigator.userAgent;
  const brands = (navigator.userAgentData?.brands ?? []).map((b) => b.brand);
  const mobile = navigator.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  if (mobile) return { kind: 'mobile' };
  if (/Firefox\//.test(ua)) return { kind: 'firefox', name: 'Firefox', store: 'firefox' };
  if (brands.includes('Microsoft Edge') || /Edg\//.test(ua)) return { kind: 'edge', name: 'Edge', store: 'edge' };
  if (brands.includes('Opera') || /OPR\//.test(ua)) return { kind: 'opera', name: 'Opera', store: 'chrome' };
  if (await navigator.brave?.isBrave?.().catch(() => false)) return { kind: 'brave', name: 'Brave', store: 'chrome' };
  if (/Vivaldi/.test(ua)) return { kind: 'vivaldi', name: 'Vivaldi', store: 'chrome' };
  // Arc sets its palette as CSS variables on every page.
  if (getComputedStyle(document.documentElement).getPropertyValue('--arc-palette-title')) return { kind: 'arc', name: 'Arc', store: 'chrome' };
  if (brands.includes('Google Chrome') || brands.includes('Chromium') || /Chrome\//.test(ua)) return { kind: 'chrome', name: 'Chrome', store: 'chrome' };
  if (/Safari\//.test(ua)) return { kind: 'safari' };
  return { kind: 'other' };
}

// Browsers with a full-colour logo in logos/. Arc has none, so it keeps its
// single-colour mark even on hover.
const COLOUR_LOGOS = new Set(['chrome', 'firefox', 'edge', 'brave', 'opera', 'vivaldi']);

/**
 * A browser's logo as an outline in the text colour: the mark's shapes are
 * traced, not filled, with a hairline that stays the same width whatever the
 * logo's own viewBox. Where a colour version exists it sits underneath and
 * fades in when the button is hovered or focused.
 */
function logo(kind) {
  const [viewBox, d] = LOGOS[kind];
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.25');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('logo-mono');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  path.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(path);

  const wrap = document.createElement('span');
  wrap.className = 'icon logo';
  wrap.append(svg);
  if (COLOUR_LOGOS.has(kind)) {
    const img = document.createElement('img');
    img.src = `logos/${kind}.svg`;
    img.alt = '';
    img.decoding = 'async';
    img.className = 'logo-colour';
    wrap.append(img);
  }
  return wrap;
}

function setIcon(button, icon) {
  button.querySelector('.icon')?.remove();
  button.prepend(icon);
}

function storeLinks(except) {
  const frag = document.createDocumentFragment();
  const keys = Object.keys(STORES).filter((k) => k !== except);
  keys.forEach((k, i) => {
    if (i) frag.append(i === keys.length - 1 ? ' or ' : ', ');
    const a = document.createElement('a');
    a.href = STORES[k];
    a.textContent = STORE_NAMES[k];
    frag.append(a);
  });
  return frag;
}

async function setUpButtons() {
  const browser = await detectBrowser();
  const ctas = document.querySelectorAll('[data-cta]');
  const notes = document.querySelectorAll('[data-cta-note]');
  const also = document.querySelector('[data-cta-also]');
  // Only the home page has the "Also for …" line under the hero button.
  const showAlso = (...parts) => {
    if (!also) return;
    also.replaceChildren(...parts);
    also.hidden = false;
  };

  for (const a of document.querySelectorAll('[data-store]')) a.href = STORES[a.dataset.store];

  if (browser.store) {
    for (const a of ctas) {
      a.href = STORES[browser.store];
      a.querySelector('.label').textContent = `Add to ${browser.name}`;
      setIcon(a, logo(LOGOS[browser.kind] ? browser.kind : browser.store));
    }
    // Chromium browsers other than Chrome install from the Chrome Web Store.
    if (browser.store === 'chrome' && browser.kind !== 'chrome') for (const n of notes) n.textContent = `Free with your own AI key · From the Chrome Web Store`;
    showAlso('Also for ', storeLinks(browser.store));
    return;
  }

  const unsupported = {
    mobile: ['Desktop only', 'Open odieus.com on your computer, in Chrome, Edge, Brave or Firefox.'],
    safari: ['Not available for Safari', "Safari doesn't let extensions read history."],
  }[browser.kind];
  if (!unsupported) {
    for (const a of ctas) setIcon(a, logo('chrome'));
    showAlso('Also for ', storeLinks('chrome'));
    return;
  }
  // A disabled button in the nav is only noise; the hero explains.
  document.querySelector('.nav [data-cta]').hidden = true;
  for (const a of ctas) {
    a.removeAttribute('href');
    a.setAttribute('aria-disabled', 'true');
    a.querySelector('.label').textContent = unsupported[0];
    a.querySelector('.icon')?.remove();
  }
  for (const n of notes) n.textContent = unsupported[1];
  if (browser.kind === 'safari') {
    showAlso('Get it for ', storeLinks());
  }
}

function setUpShortcut() {
  if (!MAC) return;
  const alt = document.querySelector('kbd[data-key="alt"]');
  if (alt) alt.textContent = '⌥ Option';
  const mod = document.querySelector('kbd[data-key="mod"]');
  if (mod) mod.textContent = '⌘';
}

/* The demo: three questions, typed and answered the way the panel does it */

const FAV = {
  Y: ['Y', 'oklch(0.58 0.22 27)'],
  W: ['W', 'oklch(0.45 0 0)'],
  Z: ['Z', 'oklch(0.55 0.17 255)'],
  D: ['D', 'oklch(0.58 0.15 250)'],
  G: ['G', 'oklch(0.35 0 0)'],
  M: ['M', 'oklch(0.3 0 0)'],
};

const SCENES = [
  {
    q: 'the video about the bridge that wobbled when people walked on it',
    trace: 'Searched 2 times',
    ms: '212ms',
    answer: [['That’s ', { t: 'Why the Millennium Bridge wobbled', f: 'Y' }, ', which you watched on Tuesday evening.'], ['Also possible:'], { list: [{ t: 'Tacoma Narrows Bridge (1940)', f: 'W' }] }],
    meta: '2.4s · 3.2k tokens · 86% cached',
    caption: ['Ask the way you’d ask a friend.', 'It searches by meaning, so you don’t need a single word from the title.'],
  },
  {
    q: 'the apartment I looked at on sunday with the big kitchen',
    trace: 'Searched history',
    ms: '168ms',
    answer: [['You opened ', { t: '2-bed on Alder Street, open kitchen', f: 'Z' }, ' on Sunday at 4:12 pm, and went back to it twice that evening.']],
    meta: '2.1s · 2.9k tokens · 88% cached',
    caption: ['It knows when.', 'Ask about a day, an evening or last weekend, and it looks at what you saw then.'],
  },
  {
    q: 'what did i open right after the standup notes this morning?',
    trace: 'Searched history, checked nearby visits',
    ms: '241ms',
    answer: [['Right after ', { t: 'Team standup notes', f: 'D' }, ' you opened:'], { list: [{ t: 'Fix flaky upload test · #482', f: 'G' }, { t: 'AbortController – Web APIs', f: 'M' }] }],
    meta: '2.9s · 3.6k tokens · 84% cached',
    caption: ['It knows the order.', 'Ask what came before or after a page, the way you actually remember browsing.'],
  },
];

const ICON = {
  chevron: '<path d="m9 18 6-6-6-6"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
};
function svg(name, size = 14) {
  const t = document.createElement('template');
  t.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  return t.content.firstElementChild;
}
/** The odieus mark, working, as the extension's side panel shows it (lib/icons.ts scanMark). */
let scanIds = 0;
function scanMark() {
  const id = `scan-cut-${++scanIds}`;
  const t = document.createElement('template');
  t.innerHTML =
    `<svg class="scan" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">` +
    `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">` +
    `<rect width="24" height="24" fill="#fff"/><rect class="scan-move" y="10.25" width="24" height="3.5" fill="#000"/></mask>` +
    `<circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="3" mask="url(#${id})"/>` +
    `<line class="scan-move scan-beam" x1="1.5" y1="12" x2="22.5" y2="12" stroke-width="1.75" stroke-linecap="round"/></svg>`;
  return t.content.firstElementChild;
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function chip(page) {
  const c = el('span', 'chip w hidden');
  const [letter, colour] = FAV[page.f];
  const f = el('span', 'fav', letter);
  f.style.background = colour;
  c.append(f, page.t);
  return c;
}

/** Builds the whole answer with every word hidden, so revealing it never reflows. */
function buildAnswer(parts) {
  const root = el('div', 'answer');
  const units = [];
  const words = (text, into) => {
    for (const piece of text.split(/(\s+)/)) {
      if (!piece) continue;
      if (/^\s+$/.test(piece)) into.append(piece);
      else {
        const w = el('span', 'w hidden', piece);
        into.append(w);
        units.push(w);
      }
    }
  };
  for (const part of parts) {
    if (part.list) {
      const ul = el('ul');
      for (const page of part.list) {
        const li = el('li');
        const c = chip(page);
        li.append(c);
        units.push(c);
        ul.append(li);
      }
      root.append(ul);
      continue;
    }
    const p = el('p');
    for (const bit of part) {
      if (typeof bit === 'string') words(bit, p);
      else {
        const c = chip(bit);
        p.append(c);
        units.push(c);
      }
    }
    root.append(p);
  }
  return { root, units };
}

function setUpDemo() {
  const panel = document.querySelector('[data-panel]');
  const thread = document.querySelector('[data-thread]');
  const heading = thread.querySelector('.p-heading');
  const input = document.querySelector('[data-input]');
  const send = document.querySelector('[data-send]');
  const tabs = [...document.querySelectorAll('.dock [data-scene]')];
  const caption = document.querySelector('[data-caption]');
  const windowEl = document.querySelector('.window');

  let run = 0;
  let current = 0;
  let visible = false;
  let started = false;
  let pendingNext = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function select(i) {
    current = i;
    tabs.forEach((t, n) => t.setAttribute('aria-selected', String(n === i)));
    const [lead, rest] = SCENES[i].caption;
    caption.replaceChildren(el('strong', null, lead), ' ', rest);
  }

  async function play(i) {
    const id = ++run;
    const alive = () => id === run;
    pendingNext = false;
    select(i);
    const scene = SCENES[i];

    panel.classList.add('home');
    thread.replaceChildren(heading);
    input.textContent = '';
    send.classList.remove('ready');

    if (reduceMotion) return finish(scene);

    await sleep(500);
    input.classList.add('typing');
    send.classList.add('ready');
    for (const ch of scene.q) {
      if (!alive()) return;
      input.textContent += ch;
      // Keep the caret in view once the question is longer than the box, like a real input.
      input.scrollLeft = input.scrollWidth;
      await sleep(22 + Math.random() * 34);
    }
    await sleep(380);
    if (!alive()) return;
    send.classList.add('press');
    await sleep(120);
    send.classList.remove('press', 'ready');
    input.classList.remove('typing');
    input.textContent = '';

    panel.classList.remove('home');
    thread.replaceChildren(el('div', 'u-msg', scene.q));
    const trace = el('div', 'trace live');
    const label = el('span', 'label', 'Searching history…');
    trace.append(svg('chevron'), scanMark(), label);
    thread.append(trace);

    await sleep(1100);
    if (!alive()) return;
    trace.classList.remove('live');
    label.textContent = scene.trace;
    trace.append(el('span', 'ms', scene.ms));

    const { root, units } = buildAnswer(scene.answer);
    thread.append(root);
    for (const u of units) {
      await sleep(u.classList.contains('chip') ? 70 : 34);
      if (!alive()) return;
      u.classList.remove('hidden');
    }
    await sleep(200);
    if (!alive()) return;
    const meta = el('div', 'meta');
    meta.append(svg('copy'), scene.meta);
    thread.append(meta);

    await sleep(5200);
    if (!alive()) return;
    if (visible && !document.hidden) play((i + 1) % SCENES.length);
    else pendingNext = true;
  }

  /** The finished state at once, for reduced motion. */
  function finish(scene) {
    panel.classList.remove('home');
    const trace = el('div', 'trace');
    trace.append(svg('chevron'), el('span', 'label', scene.trace), el('span', 'ms', scene.ms));
    const { root, units } = buildAnswer(scene.answer);
    for (const u of units) u.classList.remove('hidden');
    const meta = el('div', 'meta');
    meta.append(svg('copy'), scene.meta);
    thread.replaceChildren(el('div', 'u-msg', scene.q), trace, root, meta);
  }

  // A tab chosen by the user wins over the first automatic play.
  const choose = (i) => {
    started = true;
    play(i);
  };
  tabs.forEach((t, i) => t.addEventListener('click', () => choose(i)));
  // Arrow keys move between the tabs, as in any tab list.
  document.querySelector('.dock').addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (current + step + SCENES.length) % SCENES.length;
    tabs[next].focus();
    choose(next);
  });
  tabs.forEach((t, i) => (t.tabIndex = i === 0 ? 0 : -1));
  const syncTabIndex = () => tabs.forEach((t, n) => (t.tabIndex = n === current ? 0 : -1));
  new MutationObserver(syncTabIndex).observe(document.querySelector('.dock'), { attributes: true, subtree: true, attributeFilter: ['aria-selected'] });

  new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      if (!visible) return;
      if (!started) {
        started = true;
        play(0);
      } else if (pendingNext) play((current + 1) % SCENES.length);
    },
    { threshold: 0.35 },
  ).observe(windowEl);
}

/* Illustrations */

/** A repeatable random sequence, so the drawings look the same on every visit. */
function seeded(seed) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * By meaning: pages as dots, laid out by what they are about. The dots crowd
 * around the matches, as related pages do, and thin out elsewhere. Narrow
 * cards get a stacked layout, so the labels never run off the edge.
 */
const MAP_LAYOUTS = {
  wide: { query: [32, 54], hits: [[57, 22], [64, 58], [46, 86]] },
  narrow: { query: [50, 12], hits: [[10, 38], [10, 60], [10, 82]] },
};

function setUpMap() {
  const field = document.querySelector('[data-map]');
  if (!field) return;
  const art = field.parentElement;
  const query = art.querySelector('.map-query');
  const hits = [...art.querySelectorAll('.map-hit')];
  const NS = 'http://www.w3.org/2000/svg';
  const lines = document.createElementNS(NS, 'svg');
  lines.classList.add('map-lines');
  // The box stretches with the card; the strokes don't, because they ignore the scale.
  lines.setAttribute('viewBox', '0 0 100 100');
  lines.setAttribute('preserveAspectRatio', 'none');
  field.after(lines);

  const place = (e, [x, y]) => {
    e.style.left = `${x}%`;
    e.style.top = `${y}%`;
  };

  let current = '';
  const draw = () => {
    const key = art.clientWidth < 640 ? 'narrow' : 'wide';
    if (key === current) return;
    current = key;
    const { query: q, hits: spots } = MAP_LAYOUTS[key];
    place(query, q);
    hits.forEach((h, i) => place(h, spots[i]));

    const rand = seeded(7);
    const dots = [];
    for (let n = 0; n < 150; n++) {
      const near = n < 70;
      let x;
      let y;
      if (near) {
        const [cx, cy] = spots[n % spots.length];
        const r = 4 + rand() * 16;
        const a = rand() * Math.PI * 2;
        x = cx + Math.cos(a) * r * 0.7;
        y = cy + Math.sin(a) * r;
      } else {
        x = 2 + rand() * 96;
        y = 4 + rand() * 92;
      }
      const dot = el('span', 'map-dot');
      place(dot, [x, y]);
      dot.style.setProperty('--a', (near ? 0.18 + rand() * 0.2 : 0.06 + rand() * 0.12).toFixed(2));
      dots.push(dot);
    }
    field.replaceChildren(...dots);

    lines.replaceChildren(
      ...spots.map(([hx, hy]) => {
        const line = document.createElementNS(NS, 'line');
        line.setAttribute('x1', q[0]);
        line.setAttribute('y1', q[1]);
        line.setAttribute('x2', hx);
        line.setAttribute('y2', hy);
        return line;
      }),
    );
  };
  draw();
  new ResizeObserver(draw).observe(art);
}

/** By when: the last seven days of visits, one pill per hour you browsed. */
function setUpWeek() {
  const week = document.querySelector('[data-week]');
  if (!week) return;
  const days = ['Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon'];
  const counts = [6, 9, 5, 7, 11, 8, 3];
  const rand = seeded(11);
  days.forEach((day, i) => {
    const col = el('div', 'week-day');
    if (i === days.length - 1) col.classList.add('today');
    col.append(el('time', null, day));
    for (let n = 0; n < counts[i]; n++) {
      const pill = el('span');
      pill.style.setProperty('--a', (0.06 + rand() * 0.1).toFixed(2));
      // Sunday, a little after four.
      if (day === 'Sun' && n === 5) {
        pill.className = 'lit';
        const pop = el('span', 'week-pop');
        pop.append(el('time', null, 'Sun 4:12 pm'), el('b', null, '2-bed on Alder Street, open kitchen'), el('i', null, 'zillow.com'));
        pill.append(pop);
      }
      col.append(pill);
    }
    week.append(col);
  });
}

/** The things odieus never keeps, lit one after another. */
function setUpNever() {
  const never = document.querySelector('[data-never]');
  if (!never || reduceMotion) return;
  const spans = [...never.querySelectorAll('span')];
  let i = 0;
  let timer = 0;
  const step = () => {
    spans.forEach((s, n) => s.classList.toggle('on', n === i));
    i = (i + 1) % spans.length;
  };
  new IntersectionObserver(([e]) => {
    clearInterval(timer);
    if (!e.isIntersecting) return;
    step();
    timer = setInterval(step, 1400);
  }).observe(never);
}

/* The hero light loads after the page, so the words and button never wait for it. */
function setUpBeams() {
  const canvas = document.querySelector('[data-beams]');
  const load = async () => {
    const { startBeams } = await import('./beams.js');
    const beams = startBeams(canvas, { still: reduceMotion });
    if (!beams) return;
    canvas.classList.add('on');
    new IntersectionObserver(([e]) => beams.setVisible(e.isIntersecting)).observe(canvas);

    // The same light, held still, behind the demo and the closing call.
    const stills = [...document.querySelectorAll('[data-beams-still]')];
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          io.unobserve(e.target);
          if (startBeams(e.target, { still: true, time: 30 + stills.indexOf(e.target) * 23 })) e.target.classList.add('on');
        }
      },
      { rootMargin: '400px' },
    );
    for (const c of stills) io.observe(c);
  };
  if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 800 });
  else setTimeout(load, 200);
}

setUpButtons();
// The rest animates the home page; other pages (privacy) only need the buttons.
if (document.querySelector('[data-panel]')) {
  setUpShortcut();
  setUpDemo();
  setUpMap();
  setUpWeek();
  setUpNever();
  setUpBeams();
}
