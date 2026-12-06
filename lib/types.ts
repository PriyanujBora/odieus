/** One URL in the local archive. */
export interface PageRecord {
  url: string;
  title: string;
  domain: string;
  /** ms since epoch */
  lastVisit: number;
  visitCount: number;
  /** Readable page text, only when page capture is on. */
  text?: string;
  textCapturedAt?: number;
}

/** One visit to a URL. Kept so the agent can rebuild browsing sessions. */
export interface VisitRecord {
  /** `${url}|${time}` - stable, so re-imports don't duplicate visits. */
  id: string;
  url: string;
  /** ms since epoch */
  time: number;
}

/** Embedding of one page, for on-device semantic search. */
export interface VectorRecord {
  url: string;
  /** Unit vector scaled to int8 (x * 127). */
  v: Int8Array;
  /** Which model produced it; vectors from another model are rebuilt. */
  model: string;
  /** Hash of the text that was embedded; a changed title is re-embedded. */
  key: string;
}

export type ReasoningEffort = 'none' | 'low' | 'high';

export interface Settings {
  /** OpenAI-compatible chat completions provider. */
  apiKey: string;
  baseUrl: string;
  model: string;
  reasoningEffort: ReasoningEffort;
  /** Save readable page text as you browse (needs all-sites permission). */
  captureEnabled: boolean;
  /** Remove pages from the archive when you delete them from browser history. */
  mirrorDeletions: boolean;
  /** Match pages by meaning with an on-device model (nothing leaves the device). */
  semanticSearch: boolean;
  /** Hostname patterns (`*` wildcard) that are never stored or shown to the AI. */
  excludedPatterns: string[];
  /** Which set of built-in exclusions has been merged into excludedPatterns. */
  exclusionDefaultsVersion: number;
  /** Bumped when a default changes, so saved settings can be migrated once. */
  settingsVersion: number;
}

export interface ImportStatus {
  state: 'idle' | 'running' | 'done' | 'error';
  done: number;
  total: number;
  finishedAt?: number;
  error?: string;
}
