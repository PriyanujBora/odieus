import '@/assets/theme.css';
import './panel.css';
import { browser } from 'wxt/browser';
import { hasConsent, onConsent } from '@/lib/consent';
import { consentView } from '@/lib/consent-view';
import { runAgent, type AgentEvent } from '@/lib/agent';
import { getAllPages, getPage, getVisitsBetween, getVisitsForUrl } from '@/lib/db';
import { examplesFrom, headingFrom } from '@/lib/examples';
import { initTooltips, setTip } from '@/lib/tooltip';
import { hydrateIcons, icon, scanMark, type IconName } from '@/lib/icons';
import { getImportStatus } from '@/lib/importer';
import { isDeepSeek, type ChatMessage } from '@/lib/llm';
import { PageRefs } from '@/lib/refs';
import { answerAsText, renderAnswer, type PageLink, type RenderOptions } from '@/lib/render';
import { HistoryIndex, type SearchHit } from '@/lib/search';
import { SemanticSearch, WorkerEmbedder } from '@/lib/semantic';
import { DEFAULT_SETTINGS, loadSettings, onSettingsChanged } from '@/lib/settings';
import { formatGroups, groupBySite, hybridSearch, keywordsOf, type ToolContext, type ToolOutput } from '@/lib/tools';
import type { ImportStatus, PageRecord, Settings } from '@/lib/types';
import { $, compact, duration, el, favicon, openPage, relativeDay, siteOf, wireLink } from '@/lib/ui';
import { PANEL_PORT, type ArchiveChange } from '@/lib/messages';

const thread = $('thread');
const empty = $('empty');
const homeHeading = empty.querySelector('h1')!;
const form = $<HTMLFormElement>('composer');
const input = $<HTMLTextAreaElement>('input');
const send = $<HTMLButtonElement>('send');
const suggest = $('suggest');
const statusEl = $('status');
// The status line: the working mark (while importing or indexing), then the text.
const statusScan = scanMark(12);
const statusText = document.createElement('span');
statusText.className = 'status-text';
statusEl.append(statusScan, statusText);
const progress = $('progress');
const live = $('live');
const keyCallout = $('keyCallout');

hydrateIcons();
initTooltips();

let settings: Settings = DEFAULT_SETTINGS;
let importStatus: ImportStatus = { state: 'idle', done: 0, total: 0 };

// ---------------------------------------------------------------------------
// Local indexes. Keyword index in memory; the meaning index's model runs in a
// worker that starts on first use and shuts down when idle.

let index = new HistoryIndex([]);
let indexReady = false;
let semantic: SemanticSearch | null = null;
let indexing: { done: number; total: number } | null = null;

async function loadIndex() {
  const pages = await getAllPages();
  index = new HistoryIndex(pages);
  indexReady = true;
  renderStatus();
  renderHome(pages);
  void syncSemantic(pages);
}

async function syncSemantic(pages: PageRecord[] = index.all()) {
  if (!settings.semanticSearch) {
    semantic?.dispose();
    semantic = null;
    indexing = null;
    renderStatus();
    return;
  }
  const s = (semantic ??= new SemanticSearch(new WorkerEmbedder()));
  await s.sync(pages, (p) => {
    indexing = p;
    renderStatus();
  });
  if (s === semantic) {
    indexing = null;
    renderStatus();
  }
}

// The background announces every change to the archive, so the indexes are
// updated in place rather than rebuilt.
const pendingUpserts = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;

browser.runtime.onMessage.addListener((msg: ArchiveChange) => {
  if (msg?.type !== 'archive-changed') return;
  if (msg.reload) {
    void loadIndex();
    return;
  }
  if (msg.removed?.length) {
    index.remove(msg.removed);
    semantic?.remove(msg.removed);
    renderStatus();
  }
  for (const url of msg.upserted ?? []) pendingUpserts.add(url);
  if (pendingUpserts.size) {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(() => void flushUpserts(), 400);
  }
});

async function flushUpserts() {
  const urls = [...pendingUpserts];
  pendingUpserts.clear();
  const pages = (await Promise.all(urls.map(getPage))).filter((p): p is PageRecord => !!p);
  if (!pages.length) return;
  index.upsert(pages);
  renderStatus();
  if (semantic && settings.semanticSearch) void semantic.update(pages);
}

function renderStatus() {
  let text: string;
  let detail = 'Your history is stored only on this device.';
  let share: number | null = null;
  let warn = false;
  if (importStatus.state === 'running') {
    share = importStatus.total ? importStatus.done / importStatus.total : 0;
    text = `Importing history · ${Math.round(share * 100)}%`;
  } else if (importStatus.state === 'error') {
    text = 'History import failed';
    detail = `${importStatus.error ?? ''} Re-import it in Settings.`;
    warn = true;
  } else if (!indexReady) {
    text = '';
  } else if (indexing && indexing.total >= 64 && indexing.done < indexing.total) {
    share = indexing.done / indexing.total;
    text = `Indexing for meaning · ${compact(indexing.done)} of ${compact(indexing.total)}`;
    detail = 'A small model on this device reads page titles so you can search by meaning. You can ask meanwhile.';
  } else {
    text = `${index.size.toLocaleString()} ${index.size === 1 ? 'page' : 'pages'}`;
    if (semantic?.failed) {
      text += ' · keyword search only';
      detail = `Search by meaning is unavailable: ${semantic.failed}`;
    }
  }
  statusText.textContent = text;
  statusScan.style.display = share === null ? 'none' : '';
  setTip(statusEl, detail || null);
  statusEl.classList.toggle('warn', warn);
  progress.hidden = share === null;
  if (share !== null) progress.style.setProperty('--p', String(share));
}

// ---------------------------------------------------------------------------
// Searching on this device (no tokens)

function semanticFn(): ToolContext['semantic'] {
  const s = semantic;
  if (!s || !settings.semanticSearch || s.failed || s.index.size === 0) return undefined;
  return async (texts, accept) => {
    const vectors = await s.embedQueries(texts);
    return vectors && vectors.map((v) => s.index.search(v, accept));
  };
}

function context(question: string, withSemantic = true): ToolContext {
  return {
    index,
    getVisitsBetween,
    getVisitsForUrl,
    excludedPatterns: settings.excludedPatterns,
    refs,
    question,
    semantic: withSemantic ? semanticFn() : undefined,
  };
}

/** Pages matching a question in the user's own words: its keywords, plus its meaning when the model is ready. */
async function localHits(question: string, ctx: ToolContext): Promise<SearchHit[]> {
  const kw = keywordsOf(question);
  if (!kw && !ctx.semantic) return [];
  return hybridSearch([kw || question], ctx);
}

// ---------------------------------------------------------------------------
// Conversation

/** Kept in this panel's memory only; closing the panel forgets it. */
let conversation: ChatMessage[] = [];
/** Page ids (p1, p2…) shown to the AI in this conversation. */
let refs = new PageRefs();
let running: AbortController | null = null;
/** Bumped by "New search", so a run that ends afterwards can't touch the new conversation. */
let generation = 0;

const renderOpts: RenderOptions = {
  resolveRef: (id) => refs.get(id),
  resolveUrl: (url) => refs.byUrl(url),
  link: citeLink,
};

function citeLink(page: PageLink): HTMLElement {
  const a = el('a', 'cite', favicon(page.url), el('span', '', page.title.trim() || siteOf(page.url)));
  wireLink(a, page.url);
  a.dataset.tip = page.url;
  return a;
}

function pageRow(page: PageLink, when?: number): HTMLAnchorElement {
  const where = siteOf(page.url) + (when ? ` · ${relativeDay(when)}` : '');
  const a = el('a', 'page-row', favicon(page.url), el('span', 'title', page.title.trim() || siteOf(page.url)), el('span', 'where', where));
  wireLink(a, page.url);
  a.dataset.tip = page.url;
  return a;
}

const TOOL_ICONS: Record<string, IconName> = {
  local: 'device',
  search_history: 'search',
  get_page_text: 'file',
  get_nearby_visits: 'clock',
  top_sites: 'chart',
};
const TOOL_DOING: Record<string, string> = {
  local: 'Searching on this device…',
  search_history: 'Searching…',
  get_page_text: 'Reading a page…',
  get_nearby_visits: 'Checking nearby visits…',
  top_sites: 'Counting sites…',
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? [v] : []);

function pageName(id: unknown): string {
  const ref = typeof id === 'string' ? refs.get(id) : undefined;
  return ref ? ref.title.trim() || siteOf(ref.url) : String(id ?? 'a page');
}

/** "Searched “math app” “integral calculator” on corca.app". */
function describeStep(name: string, raw: string): Array<Node | string> {
  let a: Record<string, unknown> = {};
  try {
    a = (JSON.parse(raw || '{}') as Record<string, unknown>) ?? {};
  } catch {
    /* shown by name only */
  }
  switch (name) {
    case 'local':
      return ['Matched on this device'];
    case 'search_history': {
      const parts: Array<Node | string> = ['Searched '];
      parts.push(...[...strings(a.queries), ...strings(a.query)].map((q) => el('q', '', q)));
      const site = a.site ?? a.domain;
      if (typeof site === 'string' && site) parts.push(` on ${site}`);
      const range = [a.after && `from ${String(a.after)}`, a.before && `to ${String(a.before)}`].filter(Boolean).join(' ');
      if (range) parts.push(` · ${range}`);
      return parts;
    }
    case 'get_page_text':
      return [`Read ${pageName(a.page)}`];
    case 'get_nearby_visits':
      return [`Visits around ${pageName(a.page)}`];
    case 'top_sites':
      return ['Most visited sites'];
    default:
      return [name];
  }
}

class TurnView {
  readonly el: HTMLElement;
  private trace: HTMLDetailsElement;
  private traceLabel: HTMLElement;
  private traceTime: HTMLElement;
  private steps: HTMLOListElement;
  private answer: HTMLElement;
  private meta: HTMLElement;
  private stepViews = new Map<string, { row: HTMLDetailsElement; label: HTMLElement; time: HTMLElement; t0: number }>();
  private thinking: { row: HTMLDetailsElement; label: HTMLElement; time: HTMLElement; body: HTMLElement; t0: number } | null = null;
  private t0 = performance.now();
  private ticker: ReturnType<typeof setInterval>;
  private draft = '';
  private frame = 0;
  private text = '';
  private counts = { search: 0, read: 0, nearby: 0, top: 0, thoughtMs: 0 };
  private usage = { prompt: 0, cached: 0, completion: 0 };

  constructor(readonly question: string) {
    this.traceLabel = el('span', 'label', TOOL_DOING.local!);
    this.traceTime = el('span', 'time');
    const chev = icon('chevron', 14);
    chev.classList.add('chev');
    // While it runs, the working mark stands where the chevron will be.
    this.trace = el('details', 'trace running', el('summary', '', chev, scanMark(14), this.traceLabel, this.traceTime));
    this.trace.open = true;
    this.steps = el('ol', 'steps');
    this.trace.append(this.steps);
    this.answer = el('div', 'answer');
    this.meta = el('div', 'meta');
    this.meta.hidden = true;
    this.el = el('article', 'turn', el('div', 'question', question), this.trace, this.answer, this.meta);
    thread.append(this.el);
    this.ticker = setInterval(() => (this.traceTime.textContent = duration(performance.now() - this.t0)), 100);
  }

  event(e: AgentEvent) {
    switch (e.type) {
      case 'reasoning':
        this.think(e.text);
        break;
      case 'step':
        this.endThinking();
        this.stepStart(e.id, e.name, e.args);
        break;
      case 'step-done':
        this.stepDone(e.id, e.name, e.output, e.ms);
        break;
      case 'draft':
        this.endThinking();
        if (e.text) this.setLabel('Writing…');
        this.setDraft(e.text);
        break;
      case 'answer':
        this.endThinking();
        this.text = e.text;
        this.setDraft(e.truncated ? `${e.text}\n\n(Cut off at the length limit.)` : e.text, true);
        break;
      case 'usage':
        this.usage.prompt += e.promptTokens;
        this.usage.cached += e.cachedTokens;
        this.usage.completion += e.completionTokens;
        break;
    }
  }

  private setLabel(text: string) {
    this.traceLabel.textContent = text;
  }

  private row(iconName: IconName, label: Array<Node | string>) {
    const labelEl = el('span', 'label', ...label);
    const time = el('span', 'time');
    const chev = icon('chevron', 14);
    chev.classList.add('chev');
    const row = el('details', 'step running', el('summary', '', icon(iconName, 14), labelEl, time, chev));
    this.steps.append(el('li', '', row));
    follow();
    return { row, label: labelEl, time };
  }

  stepStart(id: string, name: string, args: string) {
    const v = this.row(TOOL_ICONS[name] ?? 'search', describeStep(name, args));
    this.stepViews.set(id, { ...v, t0: performance.now() });
    this.setLabel(TOOL_DOING[name] ?? 'Working…');
  }

  stepDone(id: string, name: string, out: ToolOutput, ms: number) {
    const v = this.stepViews.get(id);
    if (!v) return;
    v.row.classList.remove('running');
    v.time.textContent = `${out.summary} · ${duration(ms)}`;
    if (name === 'local' || name === 'search_history') this.counts.search++;
    else if (name === 'get_page_text') this.counts.read++;
    else if (name === 'get_nearby_visits') this.counts.nearby++;
    else if (name === 'top_sites') this.counts.top++;

    if (out.error) {
      v.row.classList.add('error');
      v.row.querySelector('summary > .icon')?.replaceWith(icon('alert', 14));
    }
    if (out.pages.length) {
      const faces = el('span', 'faces', ...out.pages.slice(0, 3).map((p) => favicon(p.url)));
      v.time.before(faces);
    }
    // Opened on demand: the result's pages, and exactly what the AI was sent.
    const body = el('div', 'step-body');
    if (out.pages.length) body.append(el('div', 'pages', ...out.pages.map((p) => pageRow(p, index.get(p.url)?.lastVisit))));
    else if (out.error) body.append(el('p', 'muted', out.text));
    const raw = el('pre', 'raw', out.text);
    raw.hidden = true;
    const toggle = el('button', 'raw-toggle', `What the AI was sent · ${out.text.length.toLocaleString()} characters`);
    toggle.type = 'button';
    toggle.addEventListener('click', () => {
      raw.hidden = !raw.hidden;
    });
    body.append(toggle, raw);
    v.row.append(body);
  }

  private think(text: string) {
    if (!this.thinking) {
      const v = this.row('bulb', ['Thinking…']);
      const body = el('div', 'reasoning');
      v.row.append(body);
      v.row.open = true;
      this.thinking = { ...v, body, t0: performance.now() };
      this.setLabel('Thinking…');
    }
    this.thinking.body.append(text);
    this.thinking.body.scrollTop = this.thinking.body.scrollHeight;
    follow();
  }

  private endThinking() {
    const t = this.thinking;
    if (!t) return;
    this.thinking = null;
    const ms = performance.now() - t.t0;
    this.counts.thoughtMs += ms;
    t.row.classList.remove('running');
    t.row.open = false;
    t.label.textContent = `Thought for ${duration(ms)}`;
  }

  private setDraft(text: string, now = false) {
    this.draft = text;
    if (now) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.paint();
    } else if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.paint();
      });
    }
  }

  private paint() {
    this.answer.replaceChildren();
    if (this.draft) renderAnswer(this.answer, this.draft, renderOpts);
    follow();
  }

  private settle(label: string) {
    clearInterval(this.ticker);
    this.endThinking();
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.paint();
    }
    this.trace.classList.remove('running');
    for (const v of this.stepViews.values()) v.row.classList.remove('running');
    this.setLabel(label);
    this.traceTime.textContent = duration(performance.now() - this.t0);
  }

  finish() {
    this.settle(this.summary());
    this.trace.open = false;
    this.showMeta();
    follow();
    announce('Answer ready.');
  }

  stopped() {
    this.settle('Stopped');
    this.meta.hidden = false;
    this.meta.replaceChildren(el('span', 'stats', this.draft ? 'Stopped before the answer was finished' : 'Stopped'));
    follow();
    announce('Stopped.');
  }

  failed(message: string, retry: () => void) {
    this.settle('Something went wrong');
    const btn = el('button', 'btn outline sm', icon('retry', 14), 'Retry');
    btn.type = 'button';
    btn.addEventListener('click', retry);
    this.el.append(el('div', 'error', icon('alert', 16), el('p', '', message), btn));
    follow();
    announce(message);
  }

  /** "Searched 3 times, read 1 page". */
  private summary(): string {
    const c = this.counts;
    const parts: string[] = [];
    if (c.search) parts.push(c.search === 1 ? 'Searched history' : `Searched ${c.search} times`);
    if (c.read) parts.push(`read ${c.read} ${c.read === 1 ? 'page' : 'pages'}`);
    if (c.nearby) parts.push('checked nearby visits');
    if (c.top) parts.push('counted top sites');
    if (c.thoughtMs) parts.push(`thought for ${duration(c.thoughtMs)}`);
    const s = parts.join(', ') || 'Done';
    return s[0]!.toUpperCase() + s.slice(1);
  }

  private showMeta() {
    const copy = el('button', 'btn ghost icon-only sm', icon('copy', 14));
    copy.type = 'button';
    copy.dataset.tip = 'Copy answer';
    copy.setAttribute('aria-label', 'Copy answer');
    copy.addEventListener('click', async () => {
      await navigator.clipboard.writeText(answerAsText(this.text, (id) => refs.get(id)));
      copy.replaceChildren(icon('check', 14));
      setTimeout(() => copy.replaceChildren(icon('copy', 14)), 1200);
    });

    const u = this.usage;
    const total = u.prompt + u.completion;
    const stats = el('span', 'stats', duration(performance.now() - this.t0));
    if (total) {
      stats.append(` · ${compact(total)} tokens`);
      if (u.prompt) stats.append(` · ${Math.round((u.cached / u.prompt) * 100)}% cached`);
      const lines = [
        `Input: ${u.prompt.toLocaleString()} tokens, ${u.cached.toLocaleString()} served from the provider's cache`,
        `Output: ${u.completion.toLocaleString()} tokens`,
      ];
      const cost = estimateCost(u);
      if (cost !== null) lines.push(`About $${cost < 0.001 ? cost.toFixed(5) : cost.toFixed(4)} at DeepSeek's list prices`);
      stats.dataset.tip = lines.join('\n');
    }
    this.meta.replaceChildren(copy, stats);
    this.meta.hidden = false;
  }

  /** No API key: show what this device found, without the AI. */
  showLocal(hits: SearchHit[]) {
    clearInterval(this.ticker);
    this.trace.remove();
    const groups = groupBySite(hits).slice(0, 8);
    if (groups.length) {
      this.answer.append(el('div', 'pages', ...groups.map((g) => pageRow(g.best.page, g.best.page.lastVisit))));
    } else {
      this.answer.append(el('p', '', 'Nothing on this device matches those words.'));
    }
    this.answer.append(el('p', 'note', 'Add an API key in Settings and the AI will search further and pick the best match.'));
    follow();
  }
}

/** DeepSeek list prices per million tokens (cache hit, miss, output); null for other providers. */
function estimateCost(u: { prompt: number; cached: number; completion: number }): number | null {
  if (!isDeepSeek(settings.baseUrl) || settings.model !== 'deepseek-flash') return null;
  return (u.cached * 0.006 + (u.prompt - u.cached) * 0.3 + u.completion * 1.2) / 1e6;
}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === 'AbortError';

async function ask(question: string) {
  empty.hidden = true;
  document.body.classList.remove('home');
  pinned = true;
  const view = new TurnView(question);
  follow();

  if (!settings.apiKey) {
    view.showLocal(await localHits(question, context(question)));
    return;
  }

  const gen = generation;
  const controller = new AbortController();
  running = controller;
  setBusy(true);
  const rollback = refs.checkpoint();
  const ctx = context(question);
  try {
    const next = await runAgent({
      question,
      history: conversation,
      settings,
      ctx,
      signal: controller.signal,
      onEvent: (e) => view.event(e),
      local: async () => {
        view.stepStart('local', 'local', '');
        const t0 = performance.now();
        const hits = await localHits(question, ctx);
        const out = hits.length ? formatGroups(groupBySite(hits), ctx, 8) : null;
        view.stepDone('local', 'local', out ?? { text: 'No matches on this device.', summary: 'no matches', pages: [] }, performance.now() - t0);
        return out;
      },
    });
    if (gen === generation) conversation = next;
    view.finish();
  } catch (err) {
    rollback();
    if (isAbort(err)) view.stopped();
    else
      view.failed(err instanceof Error ? err.message : String(err), () => {
        if (running) return;
        view.el.remove();
        void ask(question);
      });
  } finally {
    if (running === controller) {
      running = null;
      setBusy(false);
    }
    input.focus();
  }
}

function newChat() {
  running?.abort();
  running = null;
  generation++;
  conversation = [];
  refs = new PageRefs();
  thread.replaceChildren(empty);
  empty.hidden = false;
  document.body.classList.add('home');
  if (indexReady) renderHome();
  input.value = '';
  setBusy(false);
  onInput();
  input.focus();
  announce('New search.');
}

function setBusy(busy: boolean) {
  send.replaceChildren(icon(busy ? 'stop' : 'arrowUp', 16));
  send.setAttribute('aria-label', busy ? 'Stop' : 'Ask');
  setTip(send, busy ? 'Stop' : 'Ask', busy ? 'Esc' : 'Enter');
  send.disabled = !busy && !input.value.trim();
  input.placeholder = conversation.length ? 'Ask a follow-up…' : 'Describe a page you saw…';
}

function announce(text: string) {
  live.textContent = text;
}

// Stay at the bottom while an answer streams, unless the user scrolled up to read.
let pinned = true;
thread.addEventListener(
  'scroll',
  () => {
    pinned = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 40;
  },
  { passive: true },
);
function follow() {
  if (pinned) thread.scrollTop = thread.scrollHeight;
}

// ---------------------------------------------------------------------------
// Composer: matches on this device appear as you type; Enter asks the AI.

type Option = { kind: 'ask' } | { kind: 'page'; page: PageRecord };
let options: Option[] = [];
let selected = 0;
let suggestSeq = 0;
let suggestTimer: ReturnType<typeof setTimeout> | undefined;

function onInput() {
  if (!CSS.supports('field-sizing', 'content')) {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }
  const q = input.value.trim();
  send.disabled = !running && !q;
  clearTimeout(suggestTimer);
  const seq = ++suggestSeq;
  if (q.length < 2 || running) {
    hideSuggest();
    return;
  }
  // Keywords at once; meaning once typing pauses (it runs the model).
  void localHits(q, context(q, false)).then((hits) => seq === suggestSeq && showSuggest(q, hits));
  if (semanticFn()) {
    suggestTimer = setTimeout(() => {
      void localHits(q, context(q)).then((hits) => seq === suggestSeq && showSuggest(q, hits));
    }, 250);
  }
}

function showSuggest(q: string, hits: SearchHit[]) {
  const prev = options[selected];
  const groups = groupBySite(hits).slice(0, 6);
  options = [{ kind: 'ask' }, ...groups.map((g) => ({ kind: 'page' as const, page: g.best.page }))];
  const keep = prev?.kind === 'page' ? options.findIndex((o) => o.kind === 'page' && o.page.url === prev.page.url) : -1;
  selected = keep > 0 ? keep : 0;

  const rows = options.map((o, i) => {
    const row =
      o.kind === 'ask'
        ? el(
            'div',
            'ask-row',
            icon(settings.apiKey ? 'sparkles' : 'device', 16),
            el('span', 'title label', settings.apiKey ? `Ask “${q}”` : `Search on this device for “${q}”`),
            el('kbd', '', 'Enter'),
          )
        : el(
            'div',
            '',
            favicon(o.page.url),
            el('span', 'title label', o.page.title.trim() || siteOf(o.page.url)),
            el('span', 'where', `${siteOf(o.page.url)} · ${relativeDay(o.page.lastVisit)}`),
          );
    row.id = `opt-${i}`;
    row.setAttribute('role', 'option');
    row.classList.add(o.kind === 'page' ? 'page-row' : 'option');
    row.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the input
    row.addEventListener('click', (e) => choose(i, e));
    row.addEventListener('auxclick', (e) => e.button === 1 && choose(i, e));
    row.addEventListener('mousemove', () => select(i));
    return row;
  });
  const children: HTMLElement[] = [rows[0]!];
  if (rows.length > 1) children.push(el('div', 'suggest-head', 'On this device'), ...rows.slice(1));
  suggest.replaceChildren(...children);
  suggest.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  select(selected);
}

function select(i: number) {
  selected = i;
  suggest.querySelectorAll('[role="option"]').forEach((r, j) => r.setAttribute('aria-selected', String(j === i)));
  const row = document.getElementById(`opt-${i}`);
  input.setAttribute('aria-activedescendant', row ? row.id : '');
  row?.scrollIntoView({ block: 'nearest' });
}

function hideSuggest() {
  suggest.hidden = true;
  options = [];
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}

function choose(i: number, e?: MouseEvent | KeyboardEvent) {
  const o = options[i];
  if (!o) return;
  if (o.kind === 'ask') form.requestSubmit();
  else {
    openPage(o.page.url, e);
    hideSuggest();
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (running) {
    running.abort();
    return;
  }
  const q = input.value.trim();
  if (!q) return;
  input.value = '';
  onInput();
  hideSuggest();
  void ask(q);
});

input.addEventListener('input', onInput);
input.addEventListener('blur', () => setTimeout(hideSuggest, 120));
input.addEventListener('focus', () => input.value.trim() && onInput());
input.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  const open = !suggest.hidden && options.length > 0;
  if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    select((selected + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
  } else if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    if (open && selected > 0) choose(selected, e);
    else form.requestSubmit();
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    newChat();
  } else if (e.key === 'Escape') {
    if (running) running.abort();
    else if (!suggest.hidden) hideSuggest();
    else if (input.value) {
      input.value = '';
      onInput();
    } else return;
    e.preventDefault();
  } else if (e.key === '/' && document.activeElement !== input && !(e.target instanceof HTMLInputElement)) {
    e.preventDefault();
    input.focus();
  }
});

/** The heading and examples, from the user's own recent history; built-in examples stay when there's too little. */
function renderHome(pages: PageRecord[] = index.all()) {
  homeHeading.textContent = headingFrom(pages);
  const mine = examplesFrom(pages);
  if (!mine) return;
  document.querySelectorAll<HTMLElement>('.example > span').forEach((span, i) => {
    span.textContent = mine[i] ?? span.textContent;
  });
}

for (const btn of document.querySelectorAll<HTMLButtonElement>('.example')) {
  btn.addEventListener('click', () => {
    input.value = btn.querySelector('span')?.textContent?.trim() ?? '';
    input.focus();
    onInput();
  });
}

const openSettings = () => void browser.runtime.openOptionsPage();
$('openSettings').addEventListener('click', openSettings);
$('addKey').addEventListener('click', openSettings);
$('newChat').addEventListener('click', newChat);

// ---------------------------------------------------------------------------
// Settings and archive status

function renderKey() {
  keyCallout.hidden = !!settings.apiKey;
}

onSettingsChanged((s) => {
  const semanticChanged = s.semanticSearch !== settings.semanticSearch;
  settings = s;
  renderKey();
  if (semanticChanged) void syncSemantic();
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.importStatus) return;
  const was = importStatus.state;
  importStatus = changes.importStatus.newValue as ImportStatus;
  renderStatus();
  if (importStatus.state === 'done' && was !== 'done') void loadIndex();
});

// Tell the background a panel is open, so its own indexer pauses meanwhile.
// Reconnect if the service worker restarts.
function connect() {
  browser.runtime.connect({ name: PANEL_PORT }).onDisconnect.addListener(() => setTimeout(connect, 1000));
}
connect();

/** Opens the panel for use. Runs once, after the user has agreed. */
async function start() {
  if (!document.body.classList.contains('consenting')) return;
  document.body.classList.remove('consenting');
  $('consent').remove();
  input.focus();
  [settings, importStatus] = await Promise.all([loadSettings(), getImportStatus()]);
  renderKey();
  setBusy(false);
  renderStatus();
  await loadIndex();
}

function closePanel() {
  if (import.meta.env.FIREFOX) void (browser as unknown as { sidebarAction: { close(): Promise<void> } }).sidebarAction.close();
  else window.close();
}

onConsent(() => void start());
void hasConsent().then((yes) => {
  if (yes) void start();
  else $('consent').replaceChildren(consentView(closePanel));
});
