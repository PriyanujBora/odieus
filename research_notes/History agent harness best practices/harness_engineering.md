# Agent Harness Engineering: what a small single-purpose agent should copy or avoid

Scope: concrete harness design decisions from Claude Code / Anthropic, OpenAI Codex, OpenCode, Aider, Manus, plus first-principles framings (Karpathy, Willison). Target: a Chrome side-panel browser-history search agent with 4 read-only tools on DeepSeek (OpenAI-compatible API). Research date: 2026-12-05. Every cited claim was fetched in this session unless marked "(second-hand)" or "(not verified this session)".

## 1. Claude Code / Anthropic: agent loop, system prompt, tools, todo, subagents, compaction, tool-result clearing, caching, stop conditions

### Takeaway
Anthropic's core advice is "simplest thing that works": a plain loop (gather context, act, verify, repeat), a minimal prompt pitched at the "right altitude", a few non-overlapping token-efficient tools with excellent descriptions and actionable errors, and context treated as a scarce attention budget, managed by (lightest first) tool-result clearing, then summary compaction, then external notes and subagents. Most of the heavy machinery (subagents, tool search, programmatic tool calling) only pays off at scale a 4-tool agent does not have.

### Cited Findings
**Loop and overall philosophy**
- "Building effective agents" (Dec 19, 2024): workflows = predefined code paths; agents = LLM dynamically directs its own process and tool use. Use the simplest solution, add complexity only when it measurably helps; call LLM APIs directly before adopting a framework. The page now carries a note that some tooling guidance is outdated. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)
- Same post: agents should have stopping conditions such as a maximum number of iterations; agents compound errors, so test in sandboxes with guardrails. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)
- Three core principles: simplicity, transparency by "explicitly showing the agent's planning steps", careful agent-computer interface (ACI) design. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)
- ACI tips: give the model enough tokens to reason before committing; use formats close to naturally occurring text, avoid formatting overhead (counting lines, escaping strings); "Poka-yoke your tools" (change arguments so mistakes are harder); in SWE-bench, requiring absolute filepaths eliminated a class of errors. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)
- Claude Agent SDK post (Sep 29, 2025): loop is gather context -> take action -> verify work -> repeat. Recommends starting with agentic search (grep/tail over files) over semantic/vector search, which it calls faster but less accurate, harder to maintain, less transparent. — [Claude blog](https://claude.com/blog/building-agents-with-the-claude-agent-sdk)
- Same post: verification options ranked: rules (lint-like checks, concrete feedback), visual feedback, LLM-as-judge (fuzzy criteria; "not very robust" and adds latency). Improve agents by reading failures: missing tool? restructure search API? add formal rules to tool calls? — [Claude blog](https://claude.com/blog/building-agents-with-the-claude-agent-sdk)

**System prompt**
- "Effective context engineering" (Sep 29, 2025): goal is the smallest set of high-signal tokens. System prompts should sit at the "right altitude": neither brittle hardcoded if-else logic nor vague guidance assuming shared context. Start minimal, add instructions/examples based on observed failures. — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Few-shot: use a small curated set of diverse canonical examples, not a laundry list of edge-case rules. — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- "Context rot": recall accuracy drops as the window fills, across all models; each token draws down an "attention budget". — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)

**Tool design**
- "Writing tools for agents" (Sep 11, 2025): "More tools don't always lead to better outcomes." Build a few tools for high-impact workflows, not thin wrappers per endpoint; consolidate multi-step ops into one tool (e.g. `schedule_event` instead of list+create); avoid overlap. — [Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Namespace tools by service/resource prefix (e.g. `asana_projects_search`); prefix vs suffix naming measurably changed results, so test. — [Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Return high-signal fields and natural-language names over cryptic IDs/UUIDs. Offer a `response_format` enum (`concise`/`detailed`); concise used ~1/3 the tokens. Output structure (XML/JSON/Markdown) affects performance; test it. — [Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Token efficiency: pagination, range selection, filtering, truncation with sensible defaults; Claude Code caps tool responses at 25,000 tokens by default. Steer agents to "many small and targeted searches" over one broad one (via truncation messages / descriptions). — [Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Errors must be actionable with specific guidance and correctly formatted examples, not opaque codes or tracebacks. — [Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Describe tools as to a new hire; unambiguous parameter names (`user_id` not `user`); small description tweaks gave large gains (SOTA SWE-bench Verified for Sonnet 3.5). — [Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Eval method: many realistic multi-call tasks with verifiable outcomes, run in a simple loop, log runtime/tool calls/tokens/errors, read transcripts, hold out a test set. — [Anthropic](https://www.anthropic.com/engineering/writing-tools-for-agents)
- "Advanced tool use" (Nov 24, 2025, beta): Tool Search (`defer_loading`) cut ~77K -> ~8.7K tokens and raised Opus 4 MCP accuracy 49% -> 74%, but is "less useful" with <10 tools or compact definitions. Programmatic Tool Calling cut average tokens 43,588 -> 27,297 (37%), worth it for 3+ dependent calls / large data, not single calls. Tool Use Examples (`input_examples`, 1-5 per tool) improved complex-parameter accuracy 72% -> 90%, but not worth it for simple tools. — [Anthropic](https://www.anthropic.com/engineering/advanced-tool-use)

**Context management: clearing, compaction, notes, subagents**
- Compaction = summarize a near-full conversation and restart with the summary. Claude Code preserves architectural decisions, unresolved bugs, implementation details; discards redundant tool outputs. Tool-result clearing is the "lightest touch" form of compaction. — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Just-in-time retrieval: keep lightweight references (paths, queries, links) and load data at runtime; Claude Code is hybrid (CLAUDE.md up front, glob/grep just-in-time). — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Structured note-taking (todo list, NOTES.md) persists state outside the window. Subagents explore in clean windows and return condensed summaries of ~1,000-2,000 tokens. — [Anthropic](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Developer Platform context editing (Sep 29, 2025): `clear_tool_uses_20250919` clears tool results past a threshold; trigger, keep count, minimum-clear configurable; by default tool calls stay visible, only results are cleared. Anthropic reported +29% from context editing alone, +39% with the memory tool, on its internal eval. — [Anthropic news](https://www.anthropic.com/news/context-management); [docs](https://platform.claude.com/docs/en/build-with-claude/context-editing)
- (Second-hand, reverse-engineered from Claude Code source; post dated Apr 7, likely 2026) Tiered compaction: "microcompact" clears old tool results with no model call (replaced with a placeholder; only allowlisted tools such as file read, shell, grep, glob, web fetch/search; time-based variant keeps the 5 most recent after ~60 min idle); "session memory compact" uses background-extracted notes; full compact is a dedicated model call. Effective window = window - max(max_output, 20K); auto-compact at effective window - 13K (~167K for 200K model). Circuit breaker: stops after 3 consecutive failures; prompt-too-long retries capped at 3; compaction call capped at 1 turn. Summary has 9 sections (request/intent, key concepts, files, errors+fixes, problem solving, all user messages, pending tasks, current work, optional next step), with an analysis block stripped before use. Compaction forks reuse the cached prefix and deliberately don't change params that would change the cache key. — [DEV Community (second-hand)](https://dev.to/oldeucryptoboi/how-claude-code-manages-infinite-conversations-in-a-finite-context-window-4ld0)
- Current Claude Code best-practices doc (undated, live Dec 2026): compaction happens automatically before the window fills; subagents run in the background by default but cost tokens and "can end up slower" because they must regather context; delegating to a subagent does not by itself improve answers, a fresh reviewer helps because it hasn't seen your reasoning. — [Claude Code docs](https://code.claude.com/docs/en/best-practices)
- Same doc: "/clear between unrelated tasks"; course-correct early: press Esc the moment Claude drifts (Esc stops mid-action and keeps work so far); after two failed corrections, `/clear` and write a better prompt rather than a third correction, since the context "already contains two failed attempts". — [Claude Code docs](https://code.claude.com/docs/en/best-practices)
- Same doc: enforce hard limits in the harness, not the prompt; e.g. a subagent given only `Read, Grep, Glob` is a reviewer "enforced by Claude Code rather than requested in a prompt". — [Claude Code docs](https://code.claude.com/docs/en/best-practices)

**Prompt caching layout**
- (Second-hand) Cached prefix = system prompt + tool definitions + early messages; Claude Code avoids changing cache-key parameters on forks. — [DEV Community (second-hand)](https://dev.to/oldeucryptoboi/how-claude-code-manages-infinite-conversations-in-a-finite-context-window-4ld0)

### Inferences
- For a 4-tool, read-only history agent: copy the minimal loop, the "right altitude" prompt, namespaced non-overlapping tools (e.g. `history_search`, `history_get_visits`...), concise-by-default responses returning titles/domains/dates rather than raw IDs, hard result caps with truncation notes that tell the model how to narrow, and actionable error strings. Skip subagents, tool search, programmatic tool calling, and input_examples (all explicitly "less useful" at <10 tools / simple schemas).
- Tool-result clearing (replace old results with a placeholder, keep the call visible) is the right first context-management tactic for a history agent; a full LLM summary compaction is probably only needed for very long chat sessions. Note clearing old results breaks the cache from that point, so do it rarely and in batches (Claude Code's pattern: clear only when cache is cold or past a threshold).
- "Enforce in harness, not prompt" maps well: read-only is guaranteed by only exposing read tools; step limits and budget belong in code.
- "Agentic search over vector search" is a relevant counterpoint if the project is weighing embeddings; Anthropic recommends starting with keyword/filter tools and adding semantic search only if it measurably helps.

### Gaps
- No primary Anthropic source fetched this session on Claude Code's TodoWrite tool schema, its system prompt structure, how it renders thinking/tool calls in the UI, or its main-loop step limit. Third-party prompt dumps exist but were not verified.
- The Claude Code compaction thresholds are from a single reverse-engineered post; treat numbers as approximate and version-dependent.

## 2. OpenAI Codex CLI: loop, statelessness, prompt caching, compaction, tool set, harness engineering

### Takeaway
Codex is a textbook stateless loop: resend full history every request, keep the old prompt an exact prefix of the new one so caching makes cost linear instead of quadratic, append (never edit) mid-session changes, and auto-compact past a limit. OpenAI's "harness engineering" post adds that the environment (short map-style instructions, legible tools, mechanical checks with remediation hints, fast feedback loops) matters more than prompt cleverness.

### Cited Findings
- "Unrolling the Codex agent loop" (Michael Bolin, Jan 23, 2026): loop = user input -> inference -> either final assistant message or tool call; tool results appended and the model re-queried; a turn ends when the model stops emitting tool calls. — [OpenAI](https://openai.com/index/unrolling-the-codex-agent-loop/)
- Request = `instructions` (model-specific file), `tools` (shell, `update_plan`, web search, MCP tools), `input`. Before the user's message Codex inserts, in order: permissions developer message, optional developer instructions, AGENTS.md-style user message (capped at 32 KiB), environment context (cwd, shell). — [OpenAI](https://openai.com/index/unrolling-the-codex-agent-loop/)
- Codex does not use `previous_response_id`; requests are "fully stateless" (supports Zero Data Retention); reasoning carried via `encrypted_content`. — [OpenAI](https://openai.com/index/unrolling-the-codex-agent-loop/)
- Total bytes sent grow quadratically, but because the old prompt "is an exact prefix" of the new one, caching makes sampling cost roughly linear. Cache breakers: changing tools mid-conversation (incl. MCP tool list changes), changing model, changing sandbox/approval/cwd. Mid-conversation config changes are appended as new messages rather than edited into earlier ones. — [OpenAI](https://openai.com/index/unrolling-the-codex-agent-loop/)
- Compaction: originally manual `/compact` summarization; now the `/responses/compact` endpoint returns a smaller item list with an opaque encrypted `compaction` item, run automatically past `auto_compact_limit`. — [OpenAI](https://openai.com/index/unrolling-the-codex-agent-loop/)
- Streaming: Responses API SSE events are republished internally; text deltas drive UI streaming, completed items are used for later prompts. — [OpenAI](https://openai.com/index/unrolling-the-codex-agent-loop/)
- "Harness engineering" (Ryan Lopopolo, Feb 11, 2026): ~1M lines and ~1,500 PRs written entirely by Codex over five months; ~3.5 PRs/engineer/day; single runs >6 hours. Summary line: "Humans steer. Agents execute." — [OpenAI](https://openai.com/index/harness-engineering/)
- Same post: one big instruction file failed (crowded out context, went stale); AGENTS.md kept ~100 lines as a map into a structured `docs/` directory (progressive disclosure). Knowledge outside the repo is invisible to agents. Custom lint errors include remediation steps for the agent. Agents copy existing patterns, including bad ones; cleanup moved from a manual 20%-of-week "AI slop" day to codified golden principles plus background cleanup agents. Authors caveat it may not generalize. — [OpenAI](https://openai.com/index/harness-engineering/)

### Inferences
- DeepSeek's OpenAI-compatible Chat Completions API is also stateless, so the Codex pattern transfers directly: build the request as [static system prompt][static tool list][history append-only][new user msg]. Put anything dynamic (current date, user settings, open tab) at the end as a new message, not in the system prompt.
- Codex's `update_plan` tool is its todo equivalent; for a 4-tool history search agent that usually finishes in a handful of calls, a plan tool is likely unnecessary overhead.
- "Error messages with remediation steps" is directly applicable: e.g. "0 results for 'X' in last 7 days; try broader date range or fewer keywords."

### Gaps
- Codex's exact default `auto_compact_limit` and turn/step caps were not stated in the fetched post.
- Not verified this session: Codex repo source details (e.g. tool output truncation limits).

## 3. OpenCode, Cline, Aider

### Takeaway
OpenCode illustrates the two standard context tactics: (v1) prune old tool outputs in place behind a protected recent window, and (v2) summary compaction with a configurable buffer and a kept tail of recent turns, generated in the background so it never stalls. Aider's lesson is that the output format the model writes in matters and should match the model.

### Cited Findings
- OpenCode v2 docs (undated): auto compaction on by default; triggers when the conversation fills the window minus a `buffer` (default 15%, min 16k tokens); if the provider rejects a request as too long, it compacts and retries once. — [OpenCode docs](https://opencode.ai/v2/docs/compaction)
- v2 summary is structured so another agent could continue (headings like "Objective", "Next Move"; covers requirements, decisions, completed/active work, blockers, relevant files). `keep.tokens` (default 15000) of recent conversation is kept verbatim beside the summary; long tool output in that tail is shortened; attachments replaced by short descriptions; old messages remain stored but unsent. — [OpenCode docs](https://opencode.ai/v2/docs/compaction)
- v2 `background: true` (default) writes summaries ahead of time so auto compaction doesn't stall; `agents.compaction.model` can use a cheaper model; "native" compaction uses OpenAI Responses encrypted checkpoints. — [OpenCode docs](https://opencode.ai/v2/docs/compaction)
- (Second-hand) OpenCode v1 pruning: `PRUNE_PROTECT = 40_000` (newest 40K tokens of tool output protected), `PRUNE_MINIMUM = 20_000` (only prune if it saves >=20K); older outputs replaced with "[Old tool result content cleared]"; reportedly skips last 2 user turns. v2 docs say prune has no runtime effect. — [DeepWiki summary (second-hand)](https://deepwiki.com/vbgate/learn-opencode/7.3-context-compaction-system); [gist (second-hand)](https://gist.github.com/sam-saffron-jarvis/2c8a6c26297f5748dac55b597381d268)
- (Opinion) A blog argues OpenCode-style in-place pruning hurts prompt-cache hit rates. — [ai-bytes blog (opinion)](https://abhimanyuaryan.github.io/ai-bytes/2026-04-11-why-i-dont-like-opencode)
- Aider edit formats: `whole` (simple, costly), `diff` (search/replace blocks), `diff-fenced` (for Gemini, which often misplaces fencing), `udiff` (used for GPT-4 Turbo to reduce "lazy coding"), and architect/editor split where one model plans in plain text and another formats edits. Defaults to each model's preferred format. — [Aider docs](https://aider.chat/docs/more/edit-formats.html)

### Inferences
- Copy the "minimum savings" guard (only prune when it frees a meaningful amount) and the "protect the recent window" rule; both reduce how often the cache is invalidated.
- Copy "compact-and-retry once on context-length error" as a cheap safety net.
- The Aider lesson generalizes: test the model's preferred format for tool args and final answers on DeepSeek specifically rather than assuming Claude/GPT behavior transfers.

### Gaps
- Cline architecture (plan/act modes, checkpoints, context handling) was not researched this session due to tool-call budget.
- Aider's repo-map design and its "code in JSON is worse" benchmark (aider.chat, Aug 2024) were not fetched this session; claims about JSON-wrapped output degrading quality are not verified here.
- OpenCode TUI/UI rendering of tool steps not researched.

## 4. Manus: context engineering lessons

### Takeaway
Manus treats KV-cache hit rate as the top production metric and derives everything else from it: stable prefix, append-only history, deterministic serialization, mask tools instead of removing them, restorable compression (drop content, keep the URL/path), recite goals at the end of context, keep errors visible, and add controlled variation to avoid repetitive drift.

### Cited Findings
All from Yichao "Peak" Ji, Manus blog, Jul 18, 2025 — [Manus](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus):
- "the KV-cache hit rate is the single most important metric" for production agents. Manus averages ~100:1 input:output tokens. With Claude Sonnet, cached input $0.30/MTok vs $3/MTok uncached (10x).
- Keep prefix stable: no timestamps (especially second-precision) at the top of the system prompt; one token change invalidates the cache from there on.
- Context append-only; don't edit past actions/observations; use deterministic JSON serialization (key order may be unstable).
- Mark explicit cache breakpoints where providers require it, at least at end of system prompt; account for expiry. Self-hosting: vLLM prefix caching + session-ID routing.
- "Mask, don't remove": adding/removing tools mid-task breaks the cache and confuses the model when history references now-undefined tools. Manus masks token logits via a state machine; uses prefill modes auto / required / specified; tool names share prefixes (`browser_`, `shell_`) so a group can be constrained at once.
- File system as context: compression must be restorable (drop page content if URL retained; drop document if path retained).
- Recitation: Manus writes and rewrites `todo.md`; typical task ~50 tool calls; rewriting pushes goals to the end of context to fight lost-in-the-middle.
- Keep errors in: "Leave the wrong turns in the context" so the model updates beliefs and avoids repeats.
- Avoid few-shot rut: uniform action/observation pairs cause imitation (resume-review drift example); add structured variation in templates, phrasing, ordering. "The more uniform your context, the more brittle your agent becomes."

### Inferences
- The history agent should copy: static system prompt with no timestamp at the top (put "today is ..." in the latest user turn), stable tool list for the whole session (never add/remove tools based on settings; instead return an error/"disabled by user" from the tool), deterministic JSON (fixed key order) for tool results, append-only history.
- "Restorable compression" maps cleanly: when clearing old search results, keep the URLs/IDs and query so the model can re-fetch details via a tool.
- Logit masking/prefill is generally unavailable on hosted DeepSeek; the portable substitute is `tool_choice` ("auto"/"required"/"none") plus returning errors for disallowed tools. (DeepSeek's `tool_choice` support not verified this session.)
- Recitation/todo is aimed at ~50-call tasks; a history search agent with a short step cap likely gains little from it.

### Gaps
- Manus gives no measured hit-rate numbers or ablation results; lessons are experiential.

## 5. First-principles framings: Karpathy, Willison (prompt injection / lethal trifecta)

### Takeaway
Karpathy: build partial-autonomy products (Iron Man suit, not robot) with an autonomy slider and a fast generation-verification loop; make verification easy and keep the AI on a tight leash. Willison: an agent that combines private data, untrusted content, and an exfiltration channel is exploitable; the only reliable fix is removing one leg. A browser-history agent has two legs by construction (private data + untrusted page titles/URLs), so it must have no exfiltration channel.

### Cited Findings
- Karpathy, YC AI Startup School, June 2025, "Software is changing (again)" (via Latent Space write-up, second-hand summary of the talk): Software 3.0 = "prompts are now programs"; LLMs as utilities/fabs/OSes; LLMs have "jagged intelligence" and anterograde amnesia (context window as only working memory). — [Latent Space](https://www.latent.space/p/s3)
- Partial autonomy: Iron Man suit analogy; autonomy sliders (Cursor Tab -> Cmd+K -> Cmd+L -> Cmd+I; Perplexity search -> research -> deep research). Generation-verification loop should be fast: make verification easy, "keep AI on tight leash". "Demo is works.any(), product is works.all()." Calls for "more partial autonomy, custom GUIs and autonomy sliders." Agents as a third consumer of digital info (e.g. llms.txt). — [Latent Space](https://www.latent.space/p/s3)
- Willison, "The lethal trifecta" (Jun 16, 2025): private data + untrusted content + external communication = attacker can steal data. Exfiltration vectors include any HTTP request, image loading, or a link offered for the user to click; past attacks used markdown image rendering. Guardrails catching "95% of attacks" are a failing grade in security; safest is to avoid the combination entirely; cites "Design Patterns for Securing LLM Agents against Prompt Injections" and DeepMind CaMeL. — [Simon Willison](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/)

### Inferences
- History entries (titles, URLs) are attacker-controllable text, and history is private data. Therefore the side panel must not auto-render remote images in model output, should render model-produced links only if they match URLs actually present in the user's history (validate against tool results), and must not give the agent any network/fetch tool. The LLM API call itself is an external channel to the provider; that is an accepted trust boundary, but the model's output must not be able to cause other outbound requests.
- Verification UI per Karpathy: every answer should show the concrete history items it is based on (clickable, with dates) so the user can verify in a glance; that is the "fast verification" half of the loop.
- Autonomy slider for this product is small: read-only tools only; any future write action (delete history entries) should be a separate, user-confirmed UI action, not an agent tool.

### Gaps
- Primary transcript/video of Karpathy's talk and his X posts on "context engineering" (mid-2025) were not fetched; quotes come via Latent Space's summary.
- Ilya Sutskever framings not researched.

## 6. Streaming UX: surfacing reasoning and tool steps compactly

### Takeaway
Primary sources say little about UI specifics. Anthropic emphasizes transparency (show planning steps); Codex separates streamed text deltas (for UI) from completed items (for the prompt). Beyond that, collapsed-by-default step rows are common practice but were not verified from primary sources this session.

### Cited Findings
- Transparency principle: explicitly show the agent's planning steps. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)
- Codex streams SSE; text deltas drive UI, completed output items feed later prompts (UI event stream decoupled from model history). — [OpenAI](https://openai.com/index/unrolling-the-codex-agent-loop/)
- Claude Code lets the user interrupt mid-action with Esc and keep work done so far; rewind/summarize via `/rewind`. — [Claude Code docs](https://code.claude.com/docs/en/best-practices)

### Inferences
- Model the UI as an event stream separate from the LLM message list: events like `step_start(tool, args summary)`, `step_end(result count, ms)`, `text_delta`, `final`. Render each tool call as a single collapsed line (e.g. "Searched history for 'rust async' (last 30 days) - 12 results - 180 ms"), expandable for detail; show reasoning (DeepSeek `reasoning_content`, if the model emits it) collapsed by default.
- Provide a Stop button that aborts the in-flight fetch and keeps partial results (Claude Code's Esc behavior).

### Gaps
- No primary source fetched on how Claude Code / Codex / OpenCode visually collapse tool calls, show timing, or display thinking. Flag any such claims in the final report as practitioner convention, not documented fact.
- DeepSeek-specific: whether `reasoning_content` must be stripped from history in multi-turn tool calling for the "flash" model was not verified this session.

## 7. Stop conditions, step limits, budget controls

### Takeaway
The natural stop is "model returns a message with no tool calls"; every harness backs it with hard caps in code: max iterations, retry caps, compaction circuit breakers, and context thresholds. Cost control is dominated by cache-hit rate, so the prompt layout is itself a budget control.

### Cited Findings
- Codex: turn ends when the model emits no tool calls. — [OpenAI](https://openai.com/index/unrolling-the-codex-agent-loop/)
- Anthropic: include stopping conditions such as max iterations. — [Anthropic](https://www.anthropic.com/engineering/building-effective-agents)
- (Second-hand) Claude Code: auto-compact circuit breaker after 3 consecutive failures; prompt-too-long retries capped at 3; compaction call maxTurns 1. — [DEV Community (second-hand)](https://dev.to/oldeucryptoboi/how-claude-code-manages-infinite-conversations-in-a-finite-context-window-4ld0)
- OpenCode: compact-and-retry once on provider "too long" rejection. — [OpenCode docs](https://opencode.ai/v2/docs/compaction)
- Claude Code docs: two failed corrections -> restart with a better prompt rather than continuing to pile failures into context. — [Claude Code docs](https://code.claude.com/docs/en/best-practices)
- Manus: input:output ~100:1, cached input 10x cheaper; KV-cache hit rate is the key cost/latency metric. — [Manus](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- DeepSeek context caching: on by default, disk-based, prefix match must fully match a persisted cache unit (units created at end of user input, end of model output, detected common prefixes, and fixed intervals); usage reports `prompt_cache_hit_tokens` and `prompt_cache_miss_tokens`; caches cleared after hours to days of disuse; best-effort, no 100% guarantee. Pricing difference not stated on that page. — [DeepSeek API docs](https://api-docs.deepseek.com/guides/kv_cache)

### Inferences
- For the history agent: natural stop on no-tool-call reply; hard cap of roughly 6-10 tool-calling iterations per user question (a guess sized to 4 read-only tools; tune from transcripts); on hitting the cap, make one final call with `tool_choice: "none"` (or equivalent instruction) asking the model to answer from what it has, so the user always gets an answer. Cap per-tool result size (e.g. N items, truncated titles) with a "narrow your query" hint. Cap retries on API errors (e.g. 2-3 with backoff) and on malformed tool args (return the validation error to the model once or twice, then stop).
- Log `prompt_cache_hit_tokens / (hit + miss)` per request as the primary health metric (Manus); a sudden drop means something dynamic leaked into the prefix.
- Because DeepSeek caches at unit boundaries like end of user input and end of model output, keeping history append-only and byte-identical across requests (same JSON key order, same whitespace, same tool definitions) is what yields hits.

### Gaps
- No primary source gives a recommended numeric step limit for small agents; the 6-10 figure is an inference.
- DeepSeek cache-hit pricing and the current "flash" model's context window / max output were not verified this session.
