# odieus store listings

Everything to paste into the Chrome Web Store, Microsoft Edge Add-ons and
Firefox Add-ons (AMO). The images are in `store/images/`. Rebuild them with
`npm run build && npm run store:shots`. The packages are built by `npm run zip`,
`npx wxt zip -b edge` and `npx wxt zip -b firefox`, which write to `.output/`.

## Shared

**Name:** odieus

**Summary** (manifest description, 97 of 132 characters):
Find anything you have seen on the web. Ask in your own words; your history stays on this device.

**Category:** Chrome: Productivity › Tools. Edge: Productivity. Firefox: Search Tools.

**Language:** English

**Homepage:** https://odieus.com

**Privacy policy:** https://odieus.com/privacy

**Support:** https://odieus.com (add a support email in each dashboard)

### Description

```
Find the page you forgot to bookmark.

Describe it the way you remember it: "the video about the bridge that wobbled", "the apartment I looked at on Sunday with the big kitchen", "what did I open right after the standup notes?". odieus searches your browser history and answers with links to the pages.

HOW IT WORKS
• Matches as you type. Pages from your history appear while you type, found on this device by their words and their meaning. No AI, no key, nothing sent.
• Ask when you need more. Press Enter and the AI picks the best match, explains why, and can search again, read a page's saved text, or look at what you opened before and after it.
• It knows when and in what order. Ask about a day, an evening or last weekend, or about what came before or after a page.
• Every step is visible. Each search shows what it looked for, how many sites matched, and exactly what was sent to the AI.
• Opens in the side panel. Click the toolbar icon or press Alt+Shift+H.

PRIVATE BY DESIGN
• odieus asks before it copies your history. The copy is stored on this device only. odieus has no servers and no account, and it collects nothing.
• Search by meaning uses a small model that runs inside the extension, on your device.
• Only when you ask a question does anything leave the device: the question and the pages and sites that help answer it (title, site and path, visit times) go to the AI provider you set up with your own key. Query strings are left out.
• Banking, mail, health, sign-in pages, local servers and adult sites are excluded by default, and you can add your own. Excluded pages are never stored and never sent.
• When you delete browser history, odieus deletes it too (you can turn this off).
• Saving page text is off by default and asks for permission only when you turn it on.
• It never runs in incognito windows.

YOUR OWN AI KEY
odieus is free. AI answers use a provider you choose with your own API key, which stays in this browser's storage. The provider charges you for what you use. It is set up for DeepSeek, where a question typically costs a small fraction of a cent, and works with other OpenAI-compatible providers. Without a key, odieus still finds pages as you type.
```

### Single purpose (Chrome)

```
odieus lets the user search their own browser history in natural language from a side panel, and answers with links to the matching pages.
```

### Permission justifications (Chrome privacy practices tab)

| Permission | Justification to paste |
| --- | --- |
| `history` | Reads the user's browser history to build the searchable archive on this device, and listens for deletions so pages the user deletes from their history are deleted from the archive too. |
| `storage` | Saves the user's settings, including their AI provider and API key, in the browser's local extension storage on this device. |
| `unlimitedStorage` | The archive of visited pages and the on-device search index can grow beyond the default storage quota for people with long histories. All of it stays on the device. |
| `sidePanel` | The search interface opens in the browser's side panel, next to the page the user is on. |
| `favicon` | Shows each page's site icon in results from the browser's own icon cache, so no request is made to the site or to an icon service. |
| `offscreen` | Builds the on-device search index (a small embedded model running on WebAssembly) in an offscreen document while the side panel is closed. The service worker cannot run it. |
| `scripting` | Registers the optional page-text capture script, only after the user turns on "Save page text" and grants site access. It reads the text of pages they visit so they can search what pages said. Nothing is injected otherwise. |
| Host permission `<all_urls>` (optional) | Requested at runtime only when the user turns on "Save page text" (to read the text of pages they visit) or saves an AI provider (its API origin, for example `https://api.deepseek.com/*`). It is never requested at install. |

**Remote code:** No, I am not using remote code. All code ships in the package. The search model is part of the package too, and nothing is fetched to run.

### Data usage (Chrome privacy practices tab)

Tick these data types: **Web history**, **Website content** and **Authentication information**.

- Web history: when the user asks a question, the question and the closest matching pages from their history (titles, sites, paths, visit times) are sent to the AI provider the user configured, using the user's own API key, to answer that question.
- Website content: only if the user turns on "Save page text", saved text from a matching page may be included in that request.
- Authentication information: the user's own AI provider API key. It is kept in local extension storage and sent only to that provider.

Nothing is sent to the developer, and odieus has no server. Tick all three certifications:

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

### Notes for reviewers

```
odieus works without an account. After install it opens a welcome tab that says what is stored and what is sent. Click "Agree and copy my history": only then does it copy the browser history into local storage. The side panel asks the same question until it is answered.

To try it without an AI key: open the side panel (toolbar icon or Alt+Shift+H) and type part of a page title you visited. Matching pages appear as you type. Enter shows the best matches.

To try the AI answers: in the settings page (top right of the panel), paste a DeepSeek API key (https://platform.deepseek.com/api_keys) and ask a question in the panel, for example "the page I opened right after <site> today".
```

If you want reviewers to test the AI answers, put a separate, low-limit DeepSeek key in the test instructions field yourself, and revoke it after review.

## Chrome Web Store

- Package: `.output/odieus-1.0.0-chrome.zip`
- Store icon, if the form asks for one: `public/icon/128.png` (128 px, with clear space).
- Screenshots (1280×800): `store/images/screenshot-1.png` to `screenshot-5.png`, in that order.
- Small promo tile (440×280): `store/images/promo-small.png`
- Marquee promo tile (1400×560): `store/images/promo-marquee.png`
- Visibility: Public. Distribution: all regions.
- Test instructions (the field is short):

```
No account needed. After install, a welcome tab opens: click "Agree and copy my history". Nothing is copied before that. Then click the toolbar icon (or Alt+Shift+H) and type part of a page title you have visited: matches appear as you type, with no AI key. AI answers are optional and need your own DeepSeek API key, added in Settings (top right of the panel).
```

## Microsoft Edge Add-ons

- Package: `.output/odieus-1.0.0-edge.zip`
- Store logo (300×300): `store/images/logo-300.png`
- Small promo tile (440×280): `store/images/promo-small.png`
- Screenshots: the same five.
- Description, category, privacy policy URL: as above. Edge asks for search terms, so use these 7: history, search, browser history, side panel, AI, privacy, bookmarks.

## Firefox Add-ons (AMO)

- Package: `.output/odieus-1.0.0-firefox.zip`
- Source code: `.output/odieus-1.0.0-sources.zip`, because the bundled code is minified.
- Add-on ID: `odieus@odieus.com` (in the manifest). Needs Firefox 140 or later.
- Data collection is declared in the manifest (`browsingActivity`, `searchTerms`, `websiteContent`), and AMO shows it at install.
- Screenshots: the same five. AMO takes any size, and 1280×800 is fine.
- Summary: the one above. Description: the one above (AMO allows basic HTML/Markdown).
- License: pick one in the form (for example "All Rights Reserved" if you keep the code closed).

Paste this into the "Notes to reviewer" field:

```
Build from source (Node.js LTS and npm; built with Node 24):
  npm ci          # also downloads the search model (Xenova/all-MiniLM-L6-v2, pinned revision, SHA-256 checked) into public/models
  npx wxt zip -b firefox
The output is .output/odieus-1.0.0-firefox.zip (unpacked in .output/firefox-mv2).

Third-party code bundled: @huggingface/transformers (with onnxruntime-web, run as WebAssembly), minisearch, idb, @mozilla/readability, all from npm at the versions in package-lock.json.

Network use: only the AI provider the user configures (default https://api.deepseek.com), and only when they ask a question. The add-on has no server of its own.
```
