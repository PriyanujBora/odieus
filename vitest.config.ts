import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['fake-indexeddb/auto'],
    include: ['tests/**/*.test.ts'],
    // Tools print local dates and times; pin the zone so tests are stable.
    env: { TZ: 'UTC' },
  },
});
