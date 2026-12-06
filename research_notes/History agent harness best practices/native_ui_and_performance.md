# Native-feeling side panel agent UI, agent answer presentation, settings design, and MV3 performance

Research date: 2026-12-05. Primary sources are developer.chrome.com, MDN, Microsoft Learn, and the Vercel AI Elements docs. Design-pattern claims come mostly from secondary design blogs and are marked as such. Quotes are kept under 15 words.

## (a) Native feel: side panel constraints, platform conventions, accessibility

### Takeaway
Chrome, Edge and Firefox give a panel very little chrome to work with. There is no documented width API (users resize it; the reported minimum is about 320-360px), no extension-set theming hooks, and opening needs a user gesture. "Native" feel therefore comes from your own CSS: system fonts, `prefers-color-scheme`, compact density, and a layout that works at about 320-400px. Chrome's own guidance asks for a non-distracting "companion tool" and an explicit way to open the panel. Accessibility for streaming means a separate polite status region, never a token-level live region.

### Cited Findings
**Chrome side panel API facts**
- Needs the `"sidePanel"` permission plus a `"side_panel": { "default_path": ... }` manifest entry. Available since Chrome 114, MV3 only. `open()` arrived in Chrome 116. `getLayout()` (Chrome 140+) returns `side: "left" | "right"`. `close()` is Chrome 141+, and `onOpened`/`onClosed` are 141+/142+. Since Chrome 145, `close()` on a tab that has only a global panel open rejects with an error. — [Chrome sidePanel API reference](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)
- `setPanelBehavior({ openPanelOnActionClick: true })` opens the panel when the toolbar icon is clicked (the default is false). `open()` "may only be called in response to a user action". Valid triggers include an action click, a keyboard shortcut (commands), a context menu, or a gesture on an extension page or content script. — [Chrome sidePanel API reference](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)
- `setOptions({tabId, path, enabled})` supports per-tab panels. Switching to a tab where the panel is disabled hides it, and it reappears when the user returns. — [Chrome sidePanel API reference](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)
- The API reference documents no width constraints. — [Chrome sidePanel API reference](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)
- A developer reported in a January 2024 thread that the panel's inner minimum width rose from 320 to 360px after a Chrome update. Developers asked for programmatic width control, and Google DevRel said it was still being discussed. I found no evidence that width control has shipped. — [chromium-extensions: side panel minimum width](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/xuk4ZuWTsBk); [Programmatically control width](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/UcHL2GmjHiI)
- Official UX guidance: design the panel as a companion tool that improves browsing without unnecessary distractions. The single-purpose policy applies to the side panel. The panel should match the extension's logo, colors, icons and fonts. Set the extension icon, because the panel header uses it. — [Chrome blog: Design a superior UX with the Side Panel API](https://developer.chrome.com/blog/extension-side-panel-launch); [API reference](https://developer.chrome.com/docs/extensions/reference/api/sidePanel)
- Chrome's May 2024 side panel UI change removed the global side panel icon and dropdown and added a pin button for the extension's action. Google told developers to give users an explicit way to open the panel. — [PSA: Updated UI for the chrome.sidePanel API](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/5PQyHPYQuXY/m/ZbsHqqTlAgAJ?authuser=0)
- Chrome Refresh 2023 brought Material You / M3 styling to desktop Chrome, starting behind a flag in Chrome 117. — [9to5Google](https://9to5google.com/2023/05/01/google-chrome-refresh-material-you/); [Pureinfotech](https://pureinfotech.com/enable-chrome-material-design-ui-window-mac/)
- A third-party guide (not official) suggests a flexible panel body with a min/max width of about 250-400px. — [theluckystrike side panel best practices](https://theluckystrike.github.io/chrome-extension-guide/docs/patterns/side-panel)

**Edge**
- Edge calls the feature the "Sidebar API", but it uses the same `sidePanel` permission and `side_panel` manifest key. Edge points to Chrome's `chrome.sidePanel` reference for method details. The extension can keep its toolbar popup and content scripts alongside the sidebar. — [Microsoft Learn: Extensions in the Microsoft Edge sidebar](https://learn.microsoft.com/microsoft-edge/extensions-chromium/developer-guide/sidebar)
- A 2023 Q&A thread reported an "API Unavailable" error from sidePanel in Edge. This is old and unconfirmed for current Edge. — [Microsoft Q&A](https://learn.microsoft.com/en-us/answers/questions/1336880/how-can-i-use-edge-extension-sidepanel-api)

**Firefox**
- Firefox uses `sidebar_action` (`default_panel`, `default_title`, `default_icon`) rather than `side_panel`. Each window gets its own instance of the sidebar document, and `sidebarAction.setPanel()` can set a per-tab document. Sidebar documents unload when the user closes the sidebar or the window closes. When the extension is first installed, its sidebar "will be opened automatically". MDN points to the Acorn Design System for matching Firefox's look. — [MDN: Sidebars](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/user_interface/Sidebars)

**Options page container**
- `options_page` opens in a tab. `options_ui` with `open_in_tab: false` embeds the page in chrome://extensions. In the embedded form, "the Tabs API cannot be used", messages have no sender tab, and the box sizes itself to the page content, so responsive layouts need fixed minimum dimensions. Open it with `runtime.openOptionsPage()`. — [Chrome: Give users options](https://developer.chrome.com/docs/extensions/develop/ui/options-page)

**Accessibility while streaming**
- Do not put aria-live on each LLM message, and do not mirror the token stream into a live region. That causes constant interruptions, and with aria-atomic the reader re-reads the whole response on every token. — [Smashing Magazine, Nov 2026](https://smashingmagazine.com/2026/11/making-immersive-llm-chat-experiences-more-accessible/); [tianpan.co](https://tianpan.co/blog/2026/06/29/streaming-tokens-meet-the-screen-reader)
- Recommended pattern: a separate visually hidden `role="status"` (polite) element that announces short status lines, such as "Generating a response" and then "Response complete". One write-up reports that ChatGPT and Claude.ai both work this way, with the streaming body kept out of live regions. — [azukiazusa.dev](https://azukiazusa.dev/en/blog/accessible-streaming-chat-ui)
- Fallbacks: announce the finished response once, or for long answers announce debounced chunks every 2-3s. `aria-busy` while streaming has uneven support. — [tianpan.co](https://tianpan.co/blog/2026/06/29/streaming-tokens-meet-the-screen-reader)
- The live region must already exist in the DOM, empty, before content is injected. Use polite rather than assertive unless the update is critical, and hide the region by clipping, not `display:none`. — [MDN: ARIA live regions](https://developer.mozilla.org/docs/Web/Accessibility/ARIA/ARIA_Live_Regions)

### Inferences
- Since width can't be controlled and the minimum is about 320-360px, design single-column at 320px and test up to about 600px. Avoid fixed-width cards, put long URLs in ellipsis rows, and put actions in icon buttons with tooltips.
- Native feel: use `font: 13px/1.4 system-ui, "Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif` (Chrome's own WebUI uses the system UI font). Set `color-scheme: light dark` and `prefers-color-scheme` tokens so scrollbars and form controls theme automatically, and use `accent-color` for checkboxes and toggles. Use thin scrollbars (`scrollbar-width: thin`) and `:focus-visible` rings only. These are standard CSS practice; I found no Chrome doc prescribing exact values.
- Use `getLayout()` (Chrome 140+) to flip directional affordances when the panel sits on the left.
- Firefox differs in practice: one instance per window rather than per tab-or-global, and the sidebar opens automatically on install. A cross-browser build needs an adapter around `sidePanel` and `sidebarAction`.
- Prefer `options_ui.open_in_tab: true` (a full tab) for a settings page with several sections, a storage meter and a danger zone. The embedded dialog loses the Tabs API and sizes itself awkwardly.

### Gaps
- No official Chrome spec for panel max width or default width, and no current confirmation of the 360px minimum.
- I found no published measurements of Chrome's own panels (Reading list, Bookmarks, Lens, Gemini in Chrome), such as padding, font size or row height. Exact M3 / Chrome Refresh token values for extensions are not published; Chrome does not expose its theme colors to extension pages.
- I did not fetch the `sidebarAction.open()` user-gesture rules or Firefox's `browser_style` deprecation details.

## (b) Agent/chat answer presentation: tool steps, reasoning, citations, streaming

### Takeaway
The converged pattern across ChatGPT, Perplexity, Claude and the Vercel AI Elements kit has five parts:
- Reasoning sits in a collapsible block that auto-opens while streaming and auto-collapses to a one-line "Thought for Ns" summary.
- Each tool call is a compact collapsible row with a status badge (Pending, Running, Completed, Error). It opens on error.
- Citations are small numbered inline chips with a hover card, plus a collapsed "Sources (N)" list.
- Decisions that need the user (approvals) are never hidden inside collapsed reasoning.
- Citations must be easy to verify, because models hallucinate them.

### Cited Findings
- AI Elements `Reasoning` behavior: "automatically opening during streaming and closing when finished". Props: `isStreaming`, `defaultOpen`, `duration` in seconds. A pulsing streaming indicator. `ReasoningTrigger` takes `getThinkingMessage(isStreaming, duration)` for the label, and content renders via Streamdown, a streaming-safe markdown renderer. The docs point to `Chain of Thought` as the alternative for discrete labeled steps. — [AI Elements: Reasoning](https://elements.ai-sdk.dev/components/reasoning)
- AI Elements `Tool` is a collapsible header plus body. The badge reads Pending (`input-streaming`), Running (`input-available`), Completed (`output-available`) or Error (`output-error`). Approval states have their own labels: Awaiting Approval, Responded and Denied. `ToolInput` shows parameters as formatted JSON, and `ToolOutput` shows the result or `errorText`. Completed and errored tools auto-open by default. — [AI Elements: Tool](https://elements.ai-sdk.dev/components/tool)
- AI Elements `InlineCitation` is a hover-triggered card with carousel and source subcomponents, built on shadcn Hover Card. Models don't emit citation syntax on their own, so you must produce structured citation data yourself. The catalog also includes a separate `Sources` component. — [AI Elements: Inline Citation](https://elements.ai-sdk.dev/components/inline-citation); [21st.dev AI Elements](https://21st.dev/@vercel/library/ai-elements.md)
- A design guide (secondary) says the collapsed "Thinking" section should stay closed by default with a one-line summary, and must never hide a decision the user has to act on. It says ChatGPT shows a collapsible reasoning summary. — [SetProduct: 16 AI agent UI design patterns](https://www.setproduct.com/blog/ai-agent-ui-design-patterns)
- An open-source chat library spec calls for a reasoning block that is collapsed by default, labeled with elapsed time, and shows a shimmer while streaming. — [chativa issue #81](https://github.com/AimTune/chativa/issues/81)
- Perplexity puts small numbered chips right after the sentence each source supports. NN/G notes that Perplexity places sources next to the text, while Copilot uses clickable chips plus "See all". NN/G warns that citations are often hallucinated or point to nonexistent URLs, so the UI should make verification easy. — [AYDesign RAG citation patterns](https://www.aydesign.ai/blog/ai-rag-citation-ux-design-patterns-2026); [NN/G: Explainable AI in chat](https://www.nngroup.com/articles/explainable-ai/)
- For narrow screens, collapse sources into a "Sources (12)" expander and attach chips at sentence granularity rather than only at the end of a paragraph (secondary source). — [AYDesign citation UI patterns](https://www.aydesign.ai/blog/ai-citation-source-ui-patterns-2026)
- Chat state design (loading, streaming, error, empty) is covered in design blogs: [SetProduct: AI chat interface states](https://www.setproduct.com/blog/ai-chat-interface-ui-design); [Fuselab chatbot guide](https://fuselabcreative.com/chatbot-interface-design-guide/)

### Inferences
- For a history-search agent in a 320-400px panel, the turn layout can be:
  1. User bubble.
  2. One collapsed "Searched history · 3 queries · 42 results" row per tool call. Expanding it shows the query strings and the top hits as favicon + title + domain rows.
  3. An optional "Thought for 3s" reasoning row.
  4. The answer in markdown, with inline `[1]` chips that open a hover card (favicon, title, URL, visit time) and "Open" / "Open in new tab" actions.
  5. A footer action bar: copy, regenerate, and possibly feedback.
- Keep tool rows collapsed on success and auto-expand them on error. That is a deliberate divergence from AI Elements' auto-open-on-complete default, made to save vertical space in a narrow panel.
- Because citations are user-history URLs, verify each chip against a real history entry ID before rendering, which counters the hallucination risk NN/G flags.
- Common conventions (not verified this session against product docs): Enter to send, Shift+Enter for a newline, Esc to stop generation, the send button turning into a stop button while streaming, suggested-prompt chips in the empty state, and a "New chat" button in the header.

### Gaps
- I did not fetch first-party docs or teardowns for Claude.ai, Gemini, Cursor, v0, OpenCode, Dia or Comet. The exact labels, such as ChatGPT's "Thought for Xs" and Claude's tool-use rows, and their keyboard shortcuts are from general familiarity and are not cited here.
- I did not review assistant-ui or prompt-kit docs. The AI Elements `llms.txt` URL returned 404, so the full component list (Task, Plan, Queue, Checkpoint, Context, Shimmer, Suggestion) is unconfirmed beyond the pages fetched.
- AI Elements is React/shadcn-based. I found no lightweight (no framework, Preact or Lit) equivalent library.

## (c) Settings/options page design

### Takeaway
Group settings into a few sections. Auto-save individual toggles with a visible "Saved" confirmation, and use explicit save only for grouped or high-stakes inputs such as an API key, which should be masked with a show/hide toggle and a "Test" button. Don't mix the two models on one screen. Put irreversible actions (clear index, delete data) in a separate bottom "danger zone" that explains blast radius and reversibility and requires explicit confirmation.

### Cited Findings
- Either model can work, but the user must always know the save state. Auto-save needs visible confirmation, and explicit save needs clear enabled and disabled states. A common hybrid auto-saves low-stakes settings and requires an explicit save for high-stakes ones. — [saasui.design: settings page UX patterns](https://www.saasui.design/blog/saas-settings-page-ux-patterns); [uxcel: saving changes](https://uxcel.com/lessons/saving-changes-390)
- Use auto-save for single toggles and an explicit save for grouped form changes. Don't mix a Save button with auto-saving toggles on the same screen. — [uxcel ux-settings skill](https://www.skills.sh/uxcel-lab/product-skills/ux-settings)
- Avoid a single page-wide save button at the bottom: users must scroll, and it is unclear which changes apply. — [saasui.design](https://www.saasui.design/blog/saas-settings-page-ux-patterns)
- Put irreversible actions in a separate section at the bottom with explicit confirmation, and explain blast radius, reversibility and timing rather than relying only on red. — [saasframe settings examples](https://www.saasframe.io/blog/saas-settings-page-design-examples); [threshline settings UX](https://threshline.pages.dev/blog/settings-page-ux-design)
- Chrome's own options sample saves to `storage.sync` and flashes "Options saved." — [Chrome: options page](https://developer.chrome.com/docs/extensions/develop/ui/options-page)
- GitLab's design system discussion covers feedback for automatic versus manual saving. — [GitLab design issue #106](https://gitlab.com/gitlab-org/gitlab-design/issues/106)

### Inferences
- Suggested sections for this extension:
  1. General: theme and keyboard shortcut link.
  2. AI provider: DeepSeek API key, masked, with Show and a "Test connection" button that shows inline success or an error with the status code. Save the key explicitly and never sync it via `storage.sync`; keep it in `storage.local`.
  3. Privacy: deletion sync toggle, ON by default; excluded domains; incognito.
  4. Index & storage: a meter showing `navigator.storage.estimate()` usage, entry count and last indexed time, with a "Rebuild index" action.
  5. Danger zone: "Delete all indexed data", with a confirm dialog that states what is deleted and that it can't be undone.
- Toggles suit instant on/off settings. Checkboxes suit multi-select lists such as excluded categories, and changes that need a Save.

### Gaps
- I found no sourced material on what Linear, Vercel, Raycast or Arc settings specifically do well. I found no sourced API-key field pattern (mask, reveal, test). The search returned only general practice, noted above as inference.

## (d) MV3 performance and memory

### Takeaway
Treat the service worker as disposable. It stops after 30s idle, after 5 minutes on one request, or when a fetch response takes over 30s, so keep state in `chrome.storage` or IndexedDB rather than globals. Run ML/wasm in an offscreen document or a Web Worker that is loaded lazily and closed when idle. There is one offscreen document per extension, the service worker has no WebGPU, and multi-hundred-MB models have caused wasm OOM reports. For IndexedDB, batch writes into few transactions (relaxed durability is the default since Chrome 121) and read with `getAll`/`getAllKeys`, paginated. Show site icons via the `favicon` permission and `_favicon/` URLs, which need no network. The Chrome Web Store allows packages up to 2GB, but remote code is banned, so models must ship in the package or be fetched as data only.

### Cited Findings
**Service worker lifetime**
- Chrome stops the service worker in three cases: after "30 seconds of inactivity", when one request takes "longer than 5 minutes to process", or when a fetch response takes "more than 30 seconds to arrive". Events and extension API calls reset the idle timer (API calls since Chrome 110). Other things that keep it alive: WebSocket messages (Chrome 116), long-lived messaging sends (Chrome 114; opening a port alone doesn't count), native messaging (Chrome 105), and messages from an offscreen document (Chrome 109). Alarms can run as often as every 30s since Chrome 120. Don't rely on globals; persist state in `storage` or IndexedDB. — [Chrome: extension service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)

**ML, wasm and offscreen documents**
- WebGPU is not available in the extension service worker. Developers use an offscreen document instead, and Chrome allows only one offscreen document per extension, so all models must load in the same document. — [chromium-extensions: WebGPU not accessible in service_worker](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/ZEcSLsjCw84); [DEV: moving a Transformers.js pipeline to an offscreen document](https://dev.to/sathiyasenpai/why-i-moved-my-transformersjs-pipeline-out-of-the-chrome-mv3-service-worker-and-into-an-offscreen-1kk4)
- A model loaded in the service worker is lost when the worker is killed after about 30s idle, which motivates hosting it in an offscreen document. — [DEV post](https://dev.to/sathiyasenpai/why-i-moved-my-transformersjs-pipeline-out-of-the-chrome-mv3-service-worker-and-into-an-offscreen-1kk4)
- Hugging Face's official guide instead runs Transformers.js from the background context, so the community has not settled on one pattern. — [HF blog: Transformers.js in a Chrome extension](https://huggingface.co/blog/transformersjs-chrome-extension)
- One developer reported wasm OOM when loading about 500MB of models in an offscreen document: SmolLM2-360M (~220MB), GTE-small (~45MB) and Qwen2.5-0.5B (~200MB). This is anecdotal. — [chromium-extensions: WASM OOM with 500MB models](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/-4CNcu5bUGA)

**Chrome Web Store packaging and review**
- Remote logic is not allowed: external resources "must not contain any logic", and evaluating remotely fetched code is a violation. The full functionality "must be easily discernible from its submitted code". The policy does not mention wasm specifically. — [CWS MV3 additional requirements](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements)
- The maximum package size is 2GB; larger zips are rejected. A third-party claim of a 200MB limit is unsourced and contradicted by the official docs. — [Chrome: Publish in the Chrome Web Store](https://developer.chrome.com/docs/webstore/publish.md.txt); contradicted by [theluckystrike bundle-size guide](https://theluckystrike.github.io/chrome-extension-guide/docs/guides/chrome-extension-bundle-size-optimization)
- The August 2026 CWS update brought longer review times due to higher volume, a new pre-submission install test, a default limit of two extension slots per publisher (raisable), ratings weighted toward recent reviews, and the end of the Featured badge program. It says nothing about wasm or model size. — [Chrome blog: CWS review updates 2026](https://developer.chrome.com/blog/cws-review-updates-2026.md.txt)
- The manifest name field is capped at 75 characters. — [chromium-extensions PSA](https://groups.google.com/a/chromium.org/g/chromium-extensions/c/mpDvFpT0KJM)

**IndexedDB**
- `getAll()`/`getAllKeys()` with pagination are much faster than cursors. Relaxed durability was the biggest write gain: about 15x faster for 1,000 one-item transactions in 2021 benchmarks (630.7ms vs 10,456.2ms). Explicit `commit()` helps a little. — [Nolan Lawson: Speeding up IndexedDB reads and writes](https://nolanlawson.com/2021/08/22/speeding-up-indexeddb-reads-and-writes)
- Chrome made relaxed the default IndexedDB durability starting in Chrome 121. With relaxed durability, data may still be being written when `complete` fires. — [Chrome blog: IndexedDB durability now defaults to relaxed](https://developer.chrome.com/blog/indexeddb-durability-mode-now-defaults-to-relaxed/)
- `getAllRecords()` (Edge/Chromium proposal) returns keys and values in one call for even faster reads. — [Microsoft Edge demo: getAllRecords](https://microsoftedge.github.io/Demos/idb-getallrecords); [Patrick Brosset](https://patrickbrosset.com/articles/2024-11-19-even-faster-indexeddb-reads-with-getallrecords/)
- Why IndexedDB is slow and what to use instead (secondary, vendor-biased). — [RxDB: slow IndexedDB](https://rxdb.info/slow-indexeddb.html)

**Favicons without network**
- Add the `"favicon"` permission. The URL is `chrome-extension://<id>/_favicon/?pageUrl=<url>&size=<16|32>` (build it with `runtime.getURL`). The permission shows a warning unless a broader one, such as `tabs`, already covers it. Content scripts need `"_favicon/*"` in `web_accessible_resources`. — [Chrome: Fetching favicons](https://developer.chrome.com/docs/extensions/how-to/ui/favicons)

### Inferences
- Lazy-load the embedding model and its wasm/onnx runtime the first time a semantic search or index runs, via a dynamic `import()` inside a Worker or offscreen document. Close the offscreen document after N minutes idle to free hundreds of MB, and keep the side panel bundle framework-free or Preact/Lit-sized.
- Store embeddings as quantized `Int8Array`/`Float32Array` buffers. IndexedDB stores typed arrays via structured clone. Write in batched transactions of a few hundred records, and read candidate vectors with paginated `getAll` rather than cursors.
- Use `_favicon/` at size 16 (or 32 for 2x displays) for result rows and citation chips. It is offline and privacy-preserving because no request goes to the site or Google's favicon service. Watch the permission-warning trade-off.
- Measure memory in Chrome's Task Manager (Shift+Esc), which lists the extension's service worker, side panel and offscreen document as separate processes, and in DevTools memory snapshots. This comes from general knowledge; no source was fetched this session.
- Shipping a small model (tens of MB) inside the package is the safest way to comply with the remote-code policy. Downloading weights at runtime is generally treated as data, not code, but the policy text does not address it.

### Gaps
- I found no official Chrome guidance on memory budgets for extensions or offscreen documents, and no official statement on whether downloading model weights at runtime triggers extra review. I also found no data on whether large wasm/model packages slow CWS review.
- I did not fetch official docs on Task Manager or chrome://extensions memory measurement, or on side-panel bundle-size benchmarks (vanilla vs Preact vs Lit).
- `offscreen.hasDocument()` was reported as Chrome 150+ in a search summary (older code uses `runtime.getContexts`). I did not verify this against the offscreen API reference.
