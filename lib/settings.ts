import { browser } from 'wxt/browser';
import { ADDED_IN_V2, DEFAULT_EXCLUDED_PATTERNS, EXCLUSION_DEFAULTS_VERSION } from './exclusions';
import type { Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  baseUrl: 'https://api.deepseek.com',
  // DeepSeek serves DeepSeek-V4.1-Flash-1017 under this name.
  model: 'deepseek-flash',
  // Thinking off: candidates are found on-device first, so the model mostly
  // picks among them. DeepSeek recommends non-thinking for simple tool use;
  // it answers faster and spends no output tokens on reasoning.
  reasoningEffort: 'none',
  captureEnabled: false,
  mirrorDeletions: true,
  semanticSearch: true,
  excludedPatterns: DEFAULT_EXCLUDED_PATTERNS,
  exclusionDefaultsVersion: EXCLUSION_DEFAULTS_VERSION,
  settingsVersion: 3,
};

const KEY = 'settings';

/**
 * Bring saved settings up to date without losing the user's own choices:
 * merge built-in exclusions added since they were saved, and move old
 * default thinking levels to the current default.
 */
export function migrateSettings(stored: Partial<Settings>): { settings: Settings; changed: boolean } {
  const settings = { ...DEFAULT_SETTINGS, ...stored };
  const saved = Object.keys(stored).length > 0;
  const exclusionVersion = stored.exclusionDefaultsVersion ?? 1;
  if (stored.excludedPatterns && exclusionVersion < 2) {
    const have = new Set(stored.excludedPatterns);
    settings.excludedPatterns = [...stored.excludedPatterns, ...ADDED_IN_V2.filter((p) => !have.has(p))];
  }
  // Move earlier defaults to the current one ("high" before v2, "low" in v2);
  // a level the user picked later is kept.
  const settingsVersion = stored.settingsVersion ?? 1;
  if ((settingsVersion < 2 && stored.reasoningEffort === 'high') || (settingsVersion === 2 && stored.reasoningEffort === 'low')) {
    settings.reasoningEffort = DEFAULT_SETTINGS.reasoningEffort;
  }

  const changed =
    saved && (exclusionVersion < EXCLUSION_DEFAULTS_VERSION || settingsVersion < DEFAULT_SETTINGS.settingsVersion);
  settings.exclusionDefaultsVersion = EXCLUSION_DEFAULTS_VERSION;
  settings.settingsVersion = DEFAULT_SETTINGS.settingsVersion;
  return { settings, changed };
}

// storage.local, never storage.sync: the API key and preferences stay on this device.
export async function loadSettings(): Promise<Settings> {
  const stored = await browser.storage.local.get(KEY);
  const { settings, changed } = migrateSettings((stored[KEY] as Partial<Settings>) ?? {});
  if (changed) await browser.storage.local.set({ [KEY]: settings });
  return settings;
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await loadSettings()), ...patch };
  await browser.storage.local.set({ [KEY]: next });
  return next;
}

export function onSettingsChanged(cb: (s: Settings) => void): void {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) {
      cb({ ...DEFAULT_SETTINGS, ...(changes[KEY].newValue as Partial<Settings>) });
    }
  });
}

/** `https://api.deepseek.com/v1` -> `https://api.deepseek.com/*` for permissions.request. */
export function originPattern(baseUrl: string): string | null {
  try {
    const u = new URL(baseUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.protocol}//${u.host}/*`;
  } catch {
    return null;
  }
}
