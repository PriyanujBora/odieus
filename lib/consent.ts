import { browser } from 'wxt/browser';

/**
 * Nothing is read from the browser's history until the user agrees to it. The
 * answer is kept apart from the settings, so saving or resetting those can
 * never grant it.
 */
const KEY = 'consent';

/** Raise this when what is stored or sent changes, so everyone is asked again.
 *  The words they agree to are in consent-view.ts. */
const CONSENT_VERSION = 1;

interface Consent {
  version: number;
  at: number;
}

const isCurrent = (c: unknown) => (c as Consent | undefined)?.version === CONSENT_VERSION;

export async function hasConsent(): Promise<boolean> {
  return isCurrent((await browser.storage.local.get(KEY))[KEY]);
}

/** Only ever called from the user's click on "Agree". */
export async function giveConsent(): Promise<void> {
  await browser.storage.local.set({ [KEY]: { version: CONSENT_VERSION, at: Date.now() } satisfies Consent });
}

/** Runs when the user agrees, on whichever page they did it. */
export function onConsent(cb: () => void): void {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY] && isCurrent(changes[KEY].newValue)) cb();
  });
}
