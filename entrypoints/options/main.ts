import '@/assets/theme.css';
import './options.css';
import { browser } from 'wxt/browser';
import { hasConsent, onConsent } from '@/lib/consent';
import { consentView } from '@/lib/consent-view';
import { archiveStats, clearArchive, deleteVectors, getAllPages } from '@/lib/db';
import { DEFAULT_EXCLUDED_PATTERNS, parsePatterns } from '@/lib/exclusions';
import { hydrateIcons, icon } from '@/lib/icons';
import { getImportStatus } from '@/lib/importer';
import { DEFAULT_SETTINGS, loadSettings, onSettingsChanged, originPattern, saveSettings } from '@/lib/settings';
import type { ArchiveChange } from '@/lib/messages';
import type { ReasoningEffort, Settings } from '@/lib/types';
import { $, el, toast } from '@/lib/ui';
import { initTooltips } from '@/lib/tooltip';

hydrateIcons();
initTooltips();

const keyInput = $<HTMLInputElement>('apiKey');
const keyForm = $<HTMLFormElement>('keyForm');
const keySaved = $('keySaved');
const toggleKey = $<HTMLButtonElement>('toggleKey');
const testResult = $('testResult');
const effort = $('effort');
const baseUrl = $<HTMLInputElement>('baseUrl');
const model = $<HTMLInputElement>('model');
const semanticBox = $<HTMLInputElement>('semanticSearch');
const semanticStatus = $('semanticStatus');
const capture = $<HTMLInputElement>('captureEnabled');
const mirror = $<HTMLInputElement>('mirrorDeletions');
const excludedSummary = $('excludedSummary');
const editor = $('excludedEditor');
const editExcluded = $<HTMLButtonElement>('editExcluded');
const excluded = $<HTMLTextAreaElement>('excluded');
const stats = $('stats');
const importStatus = $('importStatus');
const wipe = $<HTMLButtonElement>('wipe');

let settings: Settings = DEFAULT_SETTINGS;

/** Tell an open side panel to reload its indexes. */
function archiveChanged() {
  browser.runtime.sendMessage({ type: 'archive-changed', reload: true } satisfies ArchiveChange).catch(() => {});
}

async function save(patch: Partial<Settings>, message = 'Saved') {
  settings = await saveSettings(patch);
  toast(message);
}

/** Access to the provider's address, so the browser lets the panel call it. Must run inside a click. */
function allowProvider(url: string): Promise<boolean> {
  const origin = originPattern(url);
  // Refused outside a click, or if the user closes the prompt: carry on without it.
  return origin ? browser.permissions.request({ origins: [origin] }).catch(() => false) : Promise.resolve(false);
}

function setTestResult(text: string, tone?: 'ok' | 'bad') {
  testResult.textContent = text;
  testResult.classList.toggle('ok', tone === 'ok');
  testResult.classList.toggle('bad', tone === 'bad');
  testResult.classList.toggle('muted', !tone);
}

// --- API key ------------------------------------------------------------
// A saved key is never put back into the page: the page only knows whether one exists.

function renderKey(editing = false) {
  const has = !!settings.apiKey;
  keySaved.hidden = !has || editing;
  keyForm.hidden = has && !editing;
}

function hideKey() {
  keyInput.type = 'password';
  toggleKey.replaceChildren(icon('eye', 14));
  toggleKey.setAttribute('aria-pressed', 'false');
  toggleKey.setAttribute('aria-label', 'Show key');
  toggleKey.dataset.tip = 'Show key';
}

toggleKey.addEventListener('click', () => {
  const show = keyInput.type === 'password';
  if (!show) return hideKey();
  keyInput.type = 'text';
  toggleKey.replaceChildren(icon('eyeOff', 14));
  toggleKey.setAttribute('aria-pressed', 'true');
  toggleKey.setAttribute('aria-label', 'Hide key');
  toggleKey.dataset.tip = 'Hide key';
});

keyForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = keyInput.value.trim();
  if (!key) {
    keyInput.setAttribute('aria-invalid', 'true');
    keyInput.focus();
    return;
  }
  keyInput.removeAttribute('aria-invalid');
  const allowed = allowProvider(settings.baseUrl); // first, while the click still counts
  keyInput.value = '';
  hideKey();
  await save({ apiKey: key }, 'Key saved');
  renderKey();
  setTestResult('Checks the key and model. Uses no tokens.');
  if (!(await allowed)) setTestResult(`Allow access to ${new URL(settings.baseUrl).host} when asked, or questions can't be sent.`, 'bad');
});

keyInput.addEventListener('input', () => keyInput.removeAttribute('aria-invalid'));

$('replaceKey').addEventListener('click', () => {
  renderKey(true);
  keyInput.focus();
});

$('removeKey').addEventListener('click', async () => {
  await save({ apiKey: '' }, 'Key removed');
  renderKey();
  setTestResult('Checks the key and model. Uses no tokens.');
});

// Lists the provider's models: free, and proves the key works.
$('testKey').addEventListener('click', async () => {
  if (!settings.apiKey) {
    setTestResult('Save a key first.', 'bad');
    return;
  }
  await allowProvider(settings.baseUrl);
  setTestResult('Testing…');
  try {
    const res = await fetch(`${settings.baseUrl.replace(/\/+$/, '')}/models`, {
      headers: { Authorization: `Bearer ${settings.apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      setTestResult(res.status === 401 ? 'The provider rejected this key.' : `The provider answered with error ${res.status}.`, 'bad');
      return;
    }
    const ids = ((await res.json()) as { data?: Array<{ id: string }> }).data?.map((m) => m.id) ?? [];
    if (ids.includes(settings.model)) setTestResult(`Connected. ${settings.model} is available.`, 'ok');
    else setTestResult(`The key works, but ${settings.model} isn't offered. Available: ${ids.join(', ') || 'none'}.`, 'bad');
  } catch {
    setTestResult(`Couldn't reach ${new URL(settings.baseUrl).host}.`, 'bad');
  }
});

// --- Thinking -------------------------------------------------------------

const effortButtons = [...effort.querySelectorAll<HTMLButtonElement>('button')];

function renderEffort() {
  for (const b of effortButtons) {
    const on = b.dataset.value === settings.reasoningEffort;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  }
}

effortButtons.forEach((b, i) => {
  b.addEventListener('click', () => {
    if (b.dataset.value === settings.reasoningEffort) return;
    void save({ reasoningEffort: b.dataset.value as ReasoningEffort }).then(renderEffort);
  });
  // Radio group keys: arrows move and select.
  b.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = effortButtons[(i + step + effortButtons.length) % effortButtons.length]!;
    next.focus();
    next.click();
  });
});

// --- Provider -------------------------------------------------------------

baseUrl.addEventListener('change', async () => {
  const value = baseUrl.value.trim().replace(/\/+$/, '') || DEFAULT_SETTINGS.baseUrl;
  if (!originPattern(value)) {
    baseUrl.setAttribute('aria-invalid', 'true');
    setTestResult('The address must start with https://', 'bad');
    return;
  }
  baseUrl.removeAttribute('aria-invalid');
  baseUrl.value = value;
  const allowed = allowProvider(value);
  await save({ baseUrl: value });
  if (!(await allowed)) setTestResult(`Allow access to ${new URL(value).host} when asked, or questions can't be sent.`, 'bad');
});

model.addEventListener('change', async () => {
  model.value = model.value.trim() || DEFAULT_SETTINGS.model;
  await save({ model: model.value });
});

// --- Search ---------------------------------------------------------------

semanticBox.addEventListener('change', async () => {
  await save({ semanticSearch: semanticBox.checked });
  // Off also deletes the stored vectors; they are rebuilt if it is turned on again.
  if (!semanticBox.checked) {
    await deleteVectors();
    archiveChanged();
  }
  void renderStats();
});

capture.addEventListener('change', async () => {
  if (capture.checked) {
    const granted = await browser.permissions.request({ origins: ['<all_urls>'] });
    capture.checked = granted;
    if (!granted) return;
    await save({ captureEnabled: true });
  } else {
    await save({ captureEnabled: false });
    await browser.permissions.remove({ origins: ['<all_urls>'] }).catch(() => false);
  }
});

// --- Privacy --------------------------------------------------------------

mirror.addEventListener('change', () => void save({ mirrorDeletions: mirror.checked }));

function renderExcludedSummary() {
  const n = settings.excludedPatterns.length;
  const custom = settings.excludedPatterns.filter((p) => !DEFAULT_EXCLUDED_PATTERNS.includes(p)).length;
  excludedSummary.textContent =
    `Never stored and never sent to the AI. ${n} ${n === 1 ? 'pattern' : 'patterns'}${custom ? `, ${custom} added by you` : ''}. ` +
    'By default: banking, mail, health, sign-in pages, local servers and adult sites.';
}

function openEditor(open: boolean) {
  editor.hidden = !open;
  editExcluded.setAttribute('aria-expanded', String(open));
  editExcluded.hidden = open;
  if (open) {
    excluded.value = settings.excludedPatterns.join('\n');
    excluded.focus({ preventScroll: true });
    excluded.setSelectionRange(0, 0);
    excluded.scrollTop = 0;
  }
}

editExcluded.addEventListener('click', () => openEditor(true));
$('cancelExcluded').addEventListener('click', () => openEditor(false));
$('saveExcluded').addEventListener('click', async () => {
  await save({ excludedPatterns: parsePatterns(excluded.value) });
  renderExcludedSummary();
  openEditor(false);
});
excluded.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') openEditor(false);
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('saveExcluded').click();
});

// --- Data -----------------------------------------------------------------

const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

async function renderStats() {
  const a = await archiveStats();
  const parts = [`${a.pages.toLocaleString()} pages`, `${a.visits.toLocaleString()} visits`];
  if (a.withText) parts.push(`${a.withText.toLocaleString()} with text`);
  if (a.oldestVisit) parts.push(`since ${dateFmt.format(a.oldestVisit)}`);
  stats.textContent = parts.join(' · ');
  const behind = settings.semanticSearch && a.vectors < a.pages;
  const { indexProgress } = (await browser.storage.local.get('indexProgress')) as { indexProgress?: { error?: string } };
  semanticStatus.textContent = !settings.semanticSearch
    ? ''
    : !behind
      ? `All ${a.pages.toLocaleString()} pages indexed.`
      : indexProgress?.error
        ? `${a.vectors.toLocaleString()} of ${a.pages.toLocaleString()} pages indexed. Indexing stopped: ${indexProgress.error}`
        : `${a.vectors.toLocaleString()} of ${a.pages.toLocaleString()} pages indexed. Indexing continues in the background.`;
  semanticStatus.classList.toggle('bad', !!(behind && indexProgress?.error));
  // An open side panel indexes without reporting here, so check again while behind.
  clearTimeout(statsTimer);
  if (behind && !indexProgress?.error) statsTimer = setTimeout(() => void renderStats(), 2000);
}
let statsTimer: ReturnType<typeof setTimeout> | undefined;

async function renderImport() {
  const s = await getImportStatus();
  const btn = $<HTMLButtonElement>('reimport');
  btn.disabled = s.state === 'running';
  if (s.state === 'running') importStatus.textContent = `Importing… ${s.done.toLocaleString()} of ${s.total.toLocaleString()}`;
  else if (s.state === 'error') importStatus.textContent = `The last import failed: ${s.error}`;
  else if (s.finishedAt) importStatus.textContent = `Last imported ${dateFmt.format(s.finishedAt)}. Copies everything the browser still has; safe to run again.`;
  importStatus.classList.toggle('bad', s.state === 'error');
}

$('reimport').addEventListener('click', async () => {
  await browser.runtime.sendMessage({ type: 'reimport' });
});

$('export').addEventListener('click', async () => {
  const blob = new Blob([JSON.stringify(await getAllPages(), null, 2)], { type: 'application/json' });
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = `history-archive-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
});

// Two steps instead of a dialog: the button asks once more, then resets if left alone.
let armTimer: ReturnType<typeof setTimeout> | undefined;
function disarm() {
  clearTimeout(armTimer);
  wipe.classList.remove('armed');
  wipe.textContent = 'Delete';
}
wipe.addEventListener('click', async () => {
  if (!wipe.classList.contains('armed')) {
    wipe.classList.add('armed');
    wipe.textContent = 'Delete everything';
    armTimer = setTimeout(disarm, 4000);
    return;
  }
  disarm();
  await clearArchive();
  archiveChanged();
  toast('Archive deleted');
  await renderStats();
});
wipe.addEventListener('blur', disarm);

// --- Welcome (first run) ---------------------------------------------------
// The tab the background opens on install. Once the user has agreed, it walks through the three things a
// new user has to know, and ticks each one off as it happens.

const welcome = $('welcome');

/** The keys that open the panel, e.g. ["Alt", "Shift", "H"]; empty if none is set. */
async function openKeys(): Promise<string[]> {
  const cmd = (await browser.commands.getAll()).find((c) => c.name === '_execute_action' || c.name === '_execute_sidebar_action');
  return cmd?.shortcut ? cmd.shortcut.split('+') : [];
}

function markStep(id: string, done: boolean, n: number) {
  const step = $(id);
  step.classList.toggle('done', done);
  step.querySelector('.step-mark')!.replaceChildren(done ? icon('check', 14) : el('span', '', String(n)));
}

async function renderWelcome() {
  if (welcome.hidden) return;
  const [s, a, keys] = await Promise.all([getImportStatus(), archiveStats(), openKeys()]);

  const importText = $('welcomeImport');
  importText.classList.toggle('bad', s.state === 'error');
  if (s.state === 'error') importText.textContent = `The import stopped: ${s.error}. Try Import under Data below.`;
  else if (s.state === 'running' || s.state === 'idle')
    importText.textContent = s.total ? `Copying ${s.done.toLocaleString()} of ${s.total.toLocaleString()} pages, on this device.` : 'Copying what your browser has kept, on this device.';
  else importText.textContent = `${a.pages.toLocaleString()} pages copied. New visits are added as you browse.`;
  markStep('stepImport', s.state === 'done', 1);

  const hasKey = !!settings.apiKey;
  markStep('stepKey', hasKey, 2);
  $('welcomeKey').hidden = hasKey;
  if (hasKey) $('welcomeKeyText').textContent = 'Key saved. You can ask questions now.';

  const open = $('welcomeOpen');
  open.replaceChildren(
    'Click the odieus icon in the toolbar',
    ...(keys.length ? [' or press ', ...keys.flatMap((k, i) => (i ? [' ', el('kbd', '', k)] : [el('kbd', '', k)]))] : []),
    '. Pin it from the extensions menu so it stays there.',
  );
}

$('welcomeKey').addEventListener('click', () => {
  keyInput.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  keyInput.focus({ preventScroll: true });
});

$('welcomeDone').addEventListener('click', () => {
  welcome.hidden = true;
  history.replaceState(null, '', location.pathname);
});

// --- Footer ---------------------------------------------------------------

async function renderFooter() {
  const version = browser.runtime.getManifest().version;
  $('version').textContent = `Version ${version}`;
  const shortcut = $('shortcut');
  const keys = await openKeys();
  shortcut.replaceChildren(
    ...(keys.length ? ['Open the panel with ', ...keys.map((k) => el('kbd', '', k))] : ['No shortcut set for opening the panel']),
  );
  if (!import.meta.env.FIREFOX) {
    const change = el('a', '', keys.length ? 'Change' : 'Set one');
    change.href = '#';
    change.addEventListener('click', (e) => {
      e.preventDefault();
      void browser.tabs.create({ url: 'chrome://extensions/shortcuts' });
    });
    shortcut.append(' · ', change);
  }
}

// --- Load -----------------------------------------------------------------

async function render() {
  settings = await loadSettings();
  renderKey();
  hideKey();
  renderEffort();
  baseUrl.value = settings.baseUrl;
  model.value = settings.model;
  semanticBox.checked = settings.semanticSearch;
  mirror.checked = settings.mirrorDeletions;
  capture.checked = settings.captureEnabled && (await browser.permissions.contains({ origins: ['<all_urls>'] }));
  renderExcludedSummary();
  welcome.hidden = location.hash !== '#welcome';
  await Promise.all([renderStats(), renderImport(), renderFooter(), renderWelcome()]);
}

/** Closes this tab: the user said "Not now". The question comes back when they open odieus. */
async function closeTab() {
  const tab = await browser.tabs.getCurrent();
  if (tab?.id !== undefined) await browser.tabs.remove(tab.id);
}

/** Shows the settings. Runs once, after the user has agreed. */
async function start(welcomeFirst: boolean) {
  if (!document.body.classList.contains('consenting')) return;
  if (welcomeFirst) history.replaceState(null, '', '#welcome');
  document.body.classList.remove('consenting');
  $('consent').replaceChildren();
  await render();
}

onSettingsChanged((s) => {
  settings = s;
  void renderWelcome();
});

browser.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || document.body.classList.contains('consenting')) return;
  if (changes.importStatus) {
    void renderImport();
    void renderWelcome();
  }
  // The background indexer reports progress about once a second.
  if (changes.importStatus || changes.indexProgress) void renderStats();
});

onConsent(() => void start(true));
void hasConsent().then((yes) => {
  if (yes) void start(false);
  else $('consent').replaceChildren(consentView(() => void closeTab()));
});
