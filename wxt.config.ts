import { resolve } from 'node:path';
import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  // Store uploads: .output/odieus-1.0.0-chrome.zip, and for Firefox also the
  // source code zip that addons.mozilla.org asks for when code is bundled.
  zip: {
    artifactTemplate: 'odieus-{{version}}-{{browser}}.zip',
    sourcesTemplate: 'odieus-{{version}}-sources.zip',
    // The search model is downloaded again by `npm install`; the website and
    // research notes are not part of the extension.
    excludeSources: ['public/models/**', 'site/**', 'wrangler.jsonc', 'reports/**', 'research_notes/**', 'assets/logo-concepts/**'],
  },
  // `npm run dev` opens Chrome with its own profile kept in .wxt/chrome-data,
  // so your saved key, settings and archive survive restarts of the dev server.
  // This profile is separate from your everyday Chrome and starts with no history.
  webExt: {
    chromiumProfile: resolve('.wxt/chrome-data'),
    keepProfileChanges: true,
  },
  vite: () => ({
    resolve: {
      alias: [
        // transformers.js imports the WebGPU build of the ONNX runtime, which
        // drags in a second, 27 MB WebAssembly file. Search runs on the CPU, so
        // use the wasm-only build; it loads the 14 MB runtime the worker names.
        { find: /^onnxruntime-web\/webgpu$/, replacement: resolve('node_modules/onnxruntime-web/dist/ort.wasm.min.mjs') },
      ],
    },
  }),
  manifest: ({ browser }) => ({
    name: 'odieus',
    description: 'Find anything you have seen on the web. Ask in your own words; your history stays on this device.',
    homepage_url: 'https://odieus.com',
    // No host permissions at install time. Page capture (all sites) and the
    // AI provider's origin are requested at runtime, only when the user turns
    // those features on. `favicon` (Chromium only) shows site icons from the
    // browser's own cache, so no request goes to any site.
    permissions: [
      'history',
      'storage',
      'unlimitedStorage',
      'scripting',
      // offscreen: builds the search index while the side panel is closed.
      ...(browser === 'firefox' ? [] : ['sidePanel', 'favicon', 'offscreen']),
    ],
    ...(browser === 'firefox' ? { optional_permissions: ['<all_urls>'] } : { optional_host_permissions: ['<all_urls>'] }),
    // Firefox add-on ID, and what leaves the device: when you ask, your question
    // and the closest matching pages (titles, addresses, saved text) go to the
    // AI provider you configured. Nothing is sent without an API key.
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        gecko: {
          id: 'odieus@odieus.com',
          strict_min_version: '140.0',
          data_collection_permissions: { required: ['browsingActivity', 'searchTerms', 'websiteContent'] },
        },
      },
    }),
    // The search model runs on WebAssembly, which extension pages may only
    // compile when the policy says so. Scripts still load from the extension only.
    content_security_policy:
      browser === 'firefox'
        ? "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';"
        : { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';" },
    // Never run in incognito windows.
    incognito: 'not_allowed',
    action: { default_title: 'odieus' },
    // Firefox opens its sidebar directly, the way its own sidebars open.
    commands: {
      [browser === 'firefox' ? '_execute_sidebar_action' : '_execute_action']: {
        suggested_key: { default: 'Alt+Shift+H' },
        description: 'Open odieus',
      },
    },
  }),
});
