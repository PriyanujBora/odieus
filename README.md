# odieus

**[odieus.com](https://odieus.com)** · [Chrome](https://chromewebstore.google.com/detail/odieus/gflmdfjenbboipfiekcocheplohoelcc) · [Edge](https://microsoftedge.microsoft.com/addons/detail/odieus/dllebkffcfidahokkcejpkhaggfoiepc) · [Firefox](https://addons.mozilla.org/firefox/addon/odieus/) · [Privacy policy](https://odieus.com/privacy)

![Asking odieus for a page by describing it, and the answer with a link to it](store/images/screenshot-1.png)

A browser extension that finds pages you have seen from a description in your own words. The archive and the search index stay on your device. Only your question and the closest few matches are sent to the AI provider (DeepSeek `deepseek-flash` by default).

## Run it from source

```
npm install
npm run build
```

In Chrome or Edge, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick `.output/chrome-mv3`. Click the toolbar icon (or press Alt+Shift+H) to open the side panel, and add your API key under Settings.

For Firefox (140 or later), run `npm run build:firefox`, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and pick `.output/firefox-mv2/manifest.json`. Firefox opens the sidebar on install; the toolbar icon or Alt+Shift+H toggles it.

`npm run dev` starts a live-reloading browser instead.

## Building the Firefox package from source

For add-on reviewers. These steps make an exact copy of the submitted package.

- Operating system: built on Windows 11. The build uses only Node.js and npm.
- Node.js 24.2.0 (from https://nodejs.org) and npm 11.3.0 (`npm install -g npm@11.3.0`).

```
npm ci
npx wxt zip -b firefox
```

`npm ci` installs the exact versions in `package-lock.json` and downloads the search model (see **Model files** below), so it needs network access. The package is `.output/odieus-1.0.0-firefox.zip`, also unpacked in `.output/firefox-mv2`.

## Checks

- `npm run typecheck` checks types and `npm test` runs the unit tests.
- `npm run e2e` (after `npm run build`) and `npm run e2e:firefox` (after `npm run build:firefox`) test the built extension end to end in a real headless Chrome or Firefox with a fresh profile. They cover that nothing is copied before the user agrees, history import once they do, indexing in the background, live updates in an open panel, matches as you type, a full question with a tool step and a streamed, cited answer, a follow-up, the settings page, and that no errors are logged. Test sites and the AI provider are local stand-ins, so no key is needed and nothing leaves the machine. Screenshots go to `.output/e2e/`.
- `npm run e2e:live` (after `npm run build`) asks the real AI provider two questions, using the provider and key you saved in the `npm run dev` profile. It runs in a throwaway profile: only the extension's settings are copied in, your archived history is not, and the archive holds only the local test pages. The key is never printed, and the throwaway profile is deleted afterwards. Two requests cost well under one US cent on `deepseek-flash`.

## Using it

- **First run:** installing opens a welcome tab (the settings page at `options.html#welcome`) that asks to copy your history. Nothing is read until you agree, there or in the side panel. It then shows the history import as it runs, asks for the API key and says how to open the panel. Each step ticks itself off.
- **Type** to see matching pages from this device at once, with no AI and no tokens. **↑ ↓** picks one and **Enter** opens it in the current tab (Ctrl/⌘ for a new tab).
- **Enter** on "Ask" sends the question to the AI, which picks the best match and explains why. It can search more, read saved page text or look at what you opened before and after a page.
- Every step shows on one line: what it searched, how many sites matched, the time taken, and on click the pages and the exact text sent to the AI. Answers cite pages as links with their site icon.
- **Esc** stops (the partial answer stays), **Ctrl/⌘ K** starts a new search, **/** focuses the box.
- Without an API key, Enter shows the best matches from this device.
- The example questions on the empty panel are made on the device from your own recent history (a busy site this week, a page from an earlier day, the latest other site), with built-in examples until there's enough history.
- The heading above the box changes each time the panel opens: by time of day, or about today, yesterday or a site you visited a lot this week, when there was enough browsing then.

## How it works

- **Consent:** the answer is stored under its own key (`lib/consent.ts`), and the import, new visits, page text and the indexer all check it. If what is stored or sent ever changes, update the text in `lib/consent-view.ts` and raise `CONSENT_VERSION`, and everyone is asked again.
- **Import:** once you agree, everything the browser still has (Chrome keeps about 90 days) is copied into IndexedDB. New visits are added as you browse, so the archive keeps history past the browser's limit. The side panel updates its indexes in place when the archive changes.
- **Page text (opt-in):** with "Save page text" on, a content script saves the readable text of each page you visit. It needs access to all sites, which is requested only when you turn it on.
- **Indexing in the background:** while no panel is open, the background builds the meaning index for new pages: in an offscreen document in Chrome, or a hidden frame in the background page in Firefox. It stops when it is done, and pauses whenever a panel is open, since the panel then indexes by itself; the model is never loaded twice.
- **Search on device:** keyword search (MiniSearch) over titles, URLs and saved text, plus search by meaning: each page's title, site and path are embedded with `Xenova/all-MiniLM-L6-v2` (23 MB, int8), which ships inside the extension and runs in a Web Worker on the ONNX WebAssembly runtime. Results are merged by reciprocal rank fusion, with the user's own words at double weight. The model loads in about 0.6 s, embeds about 120 pages a second (newest first), and its worker shuts down after a minute unused to free its memory.
- **Agent:** the side panel runs a tool loop against an OpenAI-compatible chat API. The matches found on the device go into the question itself, so most questions are answered in one model call with no tool round trip. The tools (`lib/tools.ts`) are read-only: search history, read saved page text, list nearby visits, list top sites. Several tool calls in one step run in parallel.
- **Content security policy:** extension pages allow `'wasm-unsafe-eval'`, which the WebAssembly runtime needs to compile. Scripts still load only from the extension itself.
- **Model files:** `npm install` (and `npm run build`) runs `scripts/prepare-assets.mjs`, which downloads the model once from a pinned Hugging Face revision into `public/models` and checks it against SHA-256 hashes.

## Token use

Every step re-sends the whole conversation, so everything sent is paid for again on each later step. To keep it small:

- On-device matches are found before the AI is called and sent with the question (about 8 lines), which removes the first search round trip.
- Tool results are compact text, one line per site, not JSON. Pages are referred to by short ids (`p4`), never URLs: fewer tokens, no query strings (which can hold session tokens) and no invented links. Pages already shown are not described again.
- The system prompt and tool definitions never change and messages are only appended, so most input is served from DeepSeek's context cache at 1/50 of the price. Each answer shows its tokens and the share served from cache.
- Thinking is off by default (faster, and no reasoning tokens). Output is capped, and after 4 tool steps the agent is told inside the last tool result to answer. That keeps the request shape, and so the cache, unchanged.

The research behind these choices, including which token-saving tricks hold up and which don't, is in `reports/History agent harness best practices.md`.

## Size

38.6 MB unpacked: the ONNX runtime (14 MB, the CPU-only WebAssembly build), the model (23 MB) and 1.4 MB of code and tokenizer. The side panel and settings pages, including styles, are 109 KB. The interface uses the system font, inline icons and no UI framework.

## Privacy defaults

- The API key is kept in the browser's extension storage on this device and is never shown again after saving.
- Excluded sites are never stored, captured or shown to the AI, and adding a site to the list deletes what was already archived from it. The defaults cover banking, health, email and login pages, `localhost` and sites opened by IP address, and common adult sites.
- Search results are grouped one per site and show only the site and path of each page, and "nearby visits" returns at most 20 pages, so each answer sends as little history as possible.
- Answers can only link to pages the app itself gave the AI. Any other URL the AI writes is shown as plain text, so a page with planted instructions can't produce a link that carries history out.
- The extension never runs in incognito windows.
- Deleting browser history also deletes it from the archive (on by default). Pages the browser expires on its own after about 90 days are kept.
- Every tool result sent to the AI can be inspected in the side panel.
- Page text is labelled as untrusted, and the agent cannot open pages, click or send data anywhere.

## Browsers

- **Chrome and Edge:** side panel. Tested end to end in Chrome.
- **Firefox 140+:** sidebar. Tested end to end in Firefox. The manifest has the add-on ID and declares what is shared (`browsingActivity`, `searchTerms`, `websiteContent`), as addons.mozilla.org requires. Each version submitted there also needs the source code, since the bundled code is minified.
- **Safari:** not supported. Safari's extensions have no `history` API, so there is no way to read or follow browsing history.

## Store listings

`store/listing.md` has everything to paste into the Chrome Web Store, Edge Add-ons and Firefox Add-ons: the description, permission justifications, data-use answers, reviewer notes and which file goes where. `npm run zip`, `npx wxt zip -b edge` and `npx wxt zip -b firefox` build the packages (and the source zip Firefox asks for) in `.output/`. `npm run store:shots` (after `npm run build`) takes the screenshots and promo tiles in `store/images/` from the real extension: a headless Chrome visits a made-up week of browsing served from this machine, and a local stand-in answers the questions, so nothing leaves the machine and no key is used. `npm run icons` renders the icons from `assets/icon.svg` and `assets/icon-small.svg`.

## Website

`site/` is odieus.com: plain HTML, CSS and JavaScript in the extension's dark theme. The hero's light is a three.js shader in `site/src/beams.js`; `npm run site:build` bundles it into `site/beams.js`, which is checked in, so hosting needs no build. It loads after the page, pauses off screen, and holds still for visitors who ask for reduced motion. Every "Add to …" button points at the store for the visitor's browser (Chrome, Edge, Brave, Opera, Vivaldi and Arc go to the Chrome Web Store; Firefox to Firefox Add-ons; Safari and phones get a note instead). The store links are in `STORES` at the top of `site/main.js`. `site/privacy.html` is the privacy policy the store listings link to (`https://odieus.com/privacy`); update it, and its date, whenever what leaves the device changes. It is hosted on Cloudflare Workers as static assets (`wrangler.jsonc`, no Worker code): `npm run site:dev` serves it locally the way Cloudflare does, and `npm run site:deploy` publishes it. `site/_headers` sets the security headers (a strict content security policy: everything loads from the site itself) and caching, `site/.assetsignore` keeps the shader source out of the upload, and `site/404.html` answers unknown addresses.

## Not done

- **Encrypting the archive at rest.** Left out on purpose: the extension would have to keep the decryption key in the same browser storage as the archive, which protects nothing against someone who can read the profile. A passphrase asked for on every browser start would protect it, at a real cost in convenience. Full-disk encryption (BitLocker, FileVault) protects the archive, the browser's own history and the key together.

## License

The code is under the [MIT License](LICENSE). Some files have their own terms: the Inter font in `site/fonts/` (SIL Open Font License), the Lucide icons (ISC), and the browser logos in `site/logos/`, which are trademarks of their owners (see `site/logos/NOTICE.txt`).
