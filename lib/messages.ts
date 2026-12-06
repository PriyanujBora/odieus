/** Messages between the background, the side panel, the settings page and the indexer. */

/** Name of the port an open side panel keeps to the background. */
export const PANEL_PORT = 'panel';

/** Broadcast when the archive changes, so an open panel updates its indexes in place. */
export type ArchiveChange = { type: 'archive-changed'; upserted?: string[]; removed?: string[]; reload?: boolean };

/** From the background indexer page: progress, and when it has nothing left to do. */
export type IndexerMessage = { type: 'index-progress'; done: number; total: number } | { type: 'index-done'; error?: string };
