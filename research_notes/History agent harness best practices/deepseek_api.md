# DeepSeek API for a tool-using browser-extension agent (deepseek-flash / deepseek-v4-pro), as of December 2026

Scope note: the official docs at api-docs.deepseek.com were read directly as `.md` pages on 2026-12-05. Everything marked **[docs]** is confirmed there. **[plausible]** means a credible secondary or practitioner source that is consistent with the docs. **[unverified]** means a single report, a secondary or SEO-style guide, or a claim that conflicts with something else. Older models (`deepseek-chat`, `deepseek-reasoner`, V3.x) are flagged **[legacy]**.

## Q1. Current models, thinking mode, and `reasoning_effort`

### Takeaway
`deepseek-flash` (served by DeepSeek-V4.1-Flash-1017) and `deepseek-v4-pro` (V4-Pro-0813) are the only current model IDs. Both have **thinking ON by default at effort `high`**. To get a cheap, fast retrieval agent you must explicitly send `thinking: {type: "disabled"}` or `reasoning_effort: "none"`. Sampling parameters do nothing in thinking mode, and for flash they barely matter in non-thinking mode either.

### Cited Findings
- **[docs]** Model IDs: the API reference says to use `deepseek-flash` or `deepseek-v4-pro`. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** `deepseek-flash` = DeepSeek-V4.1-Flash-1017, 1M context, max output 384K, vision supported. `deepseek-v4-pro` = DeepSeek-V4-Pro-0813, 1M context, 384K output, no vision. Both support thinking and non-thinking, JSON output, tool calls, the Responses API, the Anthropic API format, and Chat Prefix Completion (beta). FIM (beta) works in non-thinking mode only. — [Pricing page](https://api-docs.deepseek.com/quick_start/pricing.md)
- **[docs]** Changelog timeline: V4 launched 2026-04-24 as `deepseek-v4-pro` / `deepseek-v4-flash`. V4-Flash-0731 went to public beta on 2026-07-31. V4-Pro reached GA on 2026-08-13. V4.1-Flash launched as `deepseek-flash` on 2026-09-10. `deepseek-flash` was updated to V4.1-Flash-1017 on 2026-10-17 with "unchanged API usage and pricing". — [Change Log](https://api-docs.deepseek.com/updates.md)
- **[docs][legacy]** `deepseek-chat` and `deepseek-reasoner` were scheduled for discontinuation on 2026-07-24. Before then they mapped to V4-Flash non-thinking and thinking modes. The names `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` still work but are routed to V4.1-Flash-1017 and billed at the Flash price, so new code should use `deepseek-flash`. — [Change Log](https://api-docs.deepseek.com/updates.md); [Pricing](https://api-docs.deepseek.com/quick_start/pricing.md)
- **[docs]** `thinking` is `{type: "enabled" | "disabled"}`. If it is omitted or null, the mode follows `reasoning_effort`. If both are omitted, thinking is enabled. When present, `thinking` takes precedence over `reasoning_effort`. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** `reasoning_effort` accepts `none | low | high | max`, and "`none` disables thinking". The default effort is `high`. Compatibility mapping: `minimal`→`low`; `medium`/`xhigh`→`high`; `max`/`ultra`→`max` (per the thinking guide). — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md); [Thinking Mode guide](https://api-docs.deepseek.com/guides/thinking_mode.md)
- **[docs]** With the OpenAI SDK, `thinking` is passed in `extra_body` (in JS, as an extra body field). The docs example uses `model="deepseek-flash"`, `reasoning_effort="high"`, `extra_body={"thinking": {"type": "enabled"}}`. — [Thinking Mode guide](https://api-docs.deepseek.com/guides/thinking_mode.md)
- **[docs]** `temperature`, `presence_penalty` and `frequency_penalty` have no effect in thinking mode and do not raise errors. The API reference also marks `frequency_penalty` and `presence_penalty` "deprecated and ignored" generally. `temperature` ranges 0–2 with a default of 1. — [Thinking Mode guide](https://api-docs.deepseek.com/guides/thinking_mode.md); [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** `top_p` on `deepseek-flash`: in thinking mode, values below 0.95 are treated as 0.95. In **non-thinking mode it is fixed at 1.0 and any passed value is ignored**. On `deepseek-v4-pro`, the value is ignored in thinking mode (0.95 with tool calling, otherwise 1.0) and honoured in non-thinking mode. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** Reasoning is returned in `message.reasoning_content`, at the same level as `content`. `usage.completion_tokens_details.reasoning_tokens` counts it, and it is billed as output. — [Thinking Mode guide](https://api-docs.deepseek.com/guides/thinking_mode.md); [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** `reasoning_effort` levels low/high/max were added for V4-Pro and V4-Flash on 2026-08-13. — [Change Log](https://api-docs.deepseek.com/updates.md)
- **[unverified]** One user in a GitHub thread said setting `reasoning_effort` on the OpenAI endpoint "had no effect" on the `tool_choice` 400 (see Q2). That is consistent with the docs: any effort other than `none` is still thinking mode. — [DeepSeek-V3 #1376](https://github.com/deepseek-ai/DeepSeek-V3/issues/1376)
- **[docs, but the page is gone][legacy]** The old "temperature by use case" guidance page (`/quick_start/parameter_settings.md`) now returns 404, so its old recommendations (e.g. 0.0 for coding) should not be cited for current models. — fetched 404 at [api-docs.deepseek.com/quick_start/parameter_settings.md](https://api-docs.deepseek.com/quick_start/parameter_settings.md)

### Inferences
- For a read-only history-search agent, default to `deepseek-flash` with `thinking: {type: "disabled"}`. Sending both `thinking: disabled` and `reasoning_effort: "none"` is harmless and robust: `thinking` wins, and `none` documents intent. Leaving the defaults on silently runs `high`-effort thinking on every step, which multiplies output tokens, latency and cost.
- With thinking off on flash, `top_p` is fixed and only `temperature` remains as a sampling knob (default 1). For deterministic tool selection, a low temperature (0–0.3) is the obvious choice, but no current official guidance exists (see Gaps).
- Consider a "think only on demand" escalation, e.g. a retry with `reasoning_effort: "low"` when the model fails to produce a valid tool plan. Thinking-mode turns, however, impose the `reasoning_content` passback rule and the `tool_choice` restriction (Q2).

### Gaps
- There is no official benchmark or guidance on whether thinking improves simple retrieval or tool-routing tasks for V4.1-Flash. I found no Reddit, HN or X thread with concrete numbers on this. Search results returned only docs and SEO guides.
- There is no current official recommended temperature for tool use in non-thinking mode, since the parameter-settings page was removed.

## Q2. Tool calling: strict mode, `tool_choice`, parallel calls, and the `reasoning_content` passback rule

### Takeaway
Tools work in both modes. In thinking mode, `tool_choice: "required"` or a named function returns **400**, and **every** prior assistant `reasoning_content` must be echoed back on **every** later request that has `tools`, or the request fails with **400**. Strict mode (beta, `https://api.deepseek.com/beta`) enforces schema validity but has schema restrictions. Tool arguments may still be invalid JSON in non-strict mode.

### Cited Findings
- **[docs]** `tool_choice` accepts `none | auto | required` or a named function. The default is `none` without tools and `auto` with tools. The docs state: "`required` and named tool choices are not supported in thinking mode; the API returns a `400` error." — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** When the built-in web tools are declared, `required` is treated as `auto`. `tool_choice: none` disables all tools, including the built-in URL reader. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md); [Web Tools guide](https://api-docs.deepseek.com/guides/web_tools.md)
- **[docs]** `tools` supports three kinds: function tools, `deepseek_web_search` and `deepseek_read_url` (server-side). "Tool names must be unique." No maximum function count is documented. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** Each tool call has `id`, `type: "function"`, and `function.{name, arguments}`. The reference warns that arguments may not be valid JSON. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** Strict mode (Beta) makes tool-call output adhere to the function's JSON Schema in both thinking and non-thinking modes. Requirements: base_url `https://api.deepseek.com/beta`, `"strict": true` on **every** function, and a server-validated schema (invalid or unsupported schemas return an error). Supported: object, string, number, integer, boolean, array, enum, anyOf, and `$ref`/`$def`. For objects, every property must be in `required` and `additionalProperties: false` is mandatory. Strings support `pattern` and `format` (email, hostname, ipv4, ipv6, uuid). **`minLength`/`maxLength` and `minItems`/`maxItems` are unsupported.** Numbers support min/max/exclusive/multipleOf. — [Tool Calls guide](https://api-docs.deepseek.com/guides/tool_calls.md)
- **[docs]** Thinking-mode tool use (available since V3.2) lets the model reason and call tools across multiple sub-turns before answering. "For requests with `tools`, `reasoning_content` must be passed back" in all subsequent requests, *including turns without tool calls*. Omitting it returns 400. Without `tools`, passback is unnecessary: if sent, it is ignored and not concatenated. With tools, it **is** concatenated into the context. The official sample appends `response.choices[0].message` (content + reasoning_content + tool_calls) to `messages`. — [Thinking Mode guide](https://api-docs.deepseek.com/guides/thinking_mode.md)
- **[docs]** Parallel tool calls: neither the Tool Calls guide nor the API reference documents a `parallel_tool_calls` parameter or parallel-call semantics. — [Tool Calls guide](https://api-docs.deepseek.com/guides/tool_calls.md); [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[plausible]** Users confirm the 400 message "Thinking mode does not support this tool_choice" for `required`/named on `deepseek-v4-pro` and `deepseek-v4-flash` (not `deepseek-chat` V3.2). Reported workarounds: omit `tool_choice` and validate-and-retry, or disable thinking, which makes named `tool_choice` work and "reduces latency and token use" (user reports on both the Anthropic and Chat Completions endpoints). The issue is open with no DeepSeek staff reply (opened 2026-05-30, activity to 2026-09-10). — [DeepSeek-V3 #1376](https://github.com/deepseek-ai/DeepSeek-V3/issues/1376)
- **[plausible]** The 400 "reasoning_content must be passed back" is the most common integration failure. n8n, Cursor and OpenCode backends stripped the field. A typical symptom is that one tool call works and the second step fails. — [n8n community](https://community.n8n.io/t/deepseek-ai-agent-fails-with-400-reasoning-content-must-be-passed-back-when-using-tools/299166); [Cursor forum](https://forum.cursor.com/t/deepseek-v4-pro-error-report/159983); [OpenCode #36354](https://github.com/anomalyco/opencode/issues/36354) (opened 2026-07-11; tools via DeepSeek's official API worked, while OpenCode's own Zen/Go backends failed; closed "not planned" 2026-09-10)
- **[plausible]** Apache Answer fixed the same bug by storing `reasoning_content` and re-sending it, and rendered it as a collapsible panel. — [apache/answer PR #1530](https://github.com/apache/answer/pull/1530)

### Inferences
- **Recommended configuration for this agent:** non-thinking `deepseek-flash`, `tool_choice: "auto"`, a small set of read-only function tools, and `strict: true` via the beta base URL. History-search arguments (query string, date range, domain, limit) fit the strict subset if you avoid min/max length constraints. Validate ranges client-side.
- Even with strict mode on, keep a defensive `JSON.parse` with a repair or retry path. Strict mode is beta, and the reference still warns that arguments may be invalid.
- Do not rely on parallel tool calls. Handle 0..N `tool_calls` in a single message generically (the response shape is an array), but design prompts as if calls arrive one at a time.
- If thinking is ever enabled, persist the full assistant message object (including `reasoning_content`) in conversation state and never rebuild assistant messages from visible text only. Passed-back reasoning is concatenated into context, so it becomes input tokens (mostly cache hits on later turns) and grows context.
- **Privacy:** do **not** declare `deepseek_web_search` / `deepseek_read_url`. They would send user-derived queries or URLs to DeepSeek's server-side fetcher, and since 2026-11-18 their results count as billed input tokens (Q5).

### Gaps
- Parallel tool-call behaviour (whether V4.1-Flash emits multiple calls per turn, and whether it can be disabled) is undocumented. Test empirically.
- There is no official statement on whether `tool_choice: "required"` works reliably in non-thinking mode on flash. The docs imply it is allowed.

## Q3. Context caching: mechanics, maximising hit rate, and usage fields

### Takeaway
Disk caching is automatic, prefix-based and best-effort. Cache-hit input is about 50x cheaper than miss on flash ($0.006 vs $0.30 per M at peak). To maximise hits, keep the system prompt and tool list byte-identical and first, append only, and put volatile data (date) in a `latest_reminder` message just before each user turn rather than in the system prompt.

### Cited Findings
- **[docs]** Caching is on by default with no code changes. "Each user request will trigger the construction of a hard disk cache." A later request's overlapping prefix is served from cache. — [KV Cache guide](https://api-docs.deepseek.com/guides/kv_cache.md)
- **[docs]** A hit requires fully matching a "cache prefix unit". Units are persisted at (1) request boundaries (end of user input, end of model output), (2) detected common prefixes across requests, and (3) fixed token intervals for long inputs or outputs. Example: round 2 `A+B+C` hits on `A+B`. For `A+B` then `A+C`, the second misses, but `A` becomes a unit, so a third request `A+D` hits on `A`. — [KV Cache guide](https://api-docs.deepseek.com/guides/kv_cache.md)
- **[docs]** Cache build takes seconds. Unused caches are cleared "usually within a few hours to a few days". No minimum token count is specified. Caching is best-effort and does not guarantee a 100% hit rate. — [KV Cache guide](https://api-docs.deepseek.com/guides/kv_cache.md)
- **[docs]** Usage fields: `prompt_cache_hit_tokens` + `prompt_cache_miss_tokens` = `prompt_tokens`. Also `prompt_tokens_details.cached_tokens` (OpenAI-style), `completion_tokens_details.reasoning_tokens`, and `server_tool_use`. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** `user_id` (ASCII letters, digits, `_`, `-`; ≤512 bytes; "should not contain private user information") provides content-safety separation, **KV cache isolation** per user, and scheduling isolation. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md); [Rate Limit page](https://api-docs.deepseek.com/quick_start/rate_limit.md)
- **[docs]** `latest_reminder` role: a string `date,weekday,location,platform,language` (e.g. `2026-11-11,Wednesday,Singapore,Web,English`). Location is optional and may be empty, and platform is `App` or `Web`. It must sit directly before the `user` message it belongs to (otherwise 400), must not sit between a tool call and its result, and is not accepted by the Responses API. A malformed value returns 400 and a non-string returns 422. On caching: send earlier rounds' reminders back with history, because omitting them "reduces context cache hits". — [latest_reminder guide](https://api-docs.deepseek.com/guides/latest_reminder.md)
- **[plausible]** A community write-up (Reddit u/CharlesStross, 2026-08-02) reports that with V4-Flash-0731, mid-conversation `system` messages broke caching because the chat template hoists all system messages to the top, changing the prefix. It recommends `latest_reminder` for mid-conversation instructions. The context is partly local inference (llama.cpp), and no numbers are given. — [0dev blog](https://0dev.duckdns.org/en/posts/prompt-caching-issue-in-deepseek-v4-flash-0731-and-the-latest-reminder)
- **[plausible]** General causes of cache misses, from a practitioner write-up: timestamps, UUIDs or user names early in the system prompt; non-deterministic JSON key order or regenerated tool schemas (fix with stable serialization plus a snapshot test); gateways rewriting the body; and the first call always missing. — [DEV Community: byte-identical prefixes](https://dev.to/paipizze/prompt-cache-hits-that-never-happen-the-prefix-has-to-be-byte-identical-371d)
- **[plausible]** Academic study (arXiv 2610.34817, Oct 2026): across 120 prompt-caching PRs in 10 agent systems, caching mis-integrations (request-side misconfiguration and read-side usage miscounting) mostly "fail silently". The tool CACHELINT found 32 mis-integrations in 571 projects. The abstract does not say whether DeepSeek was studied. — [arXiv abs 2610.34817](https://arxiv.org/abs/2610.34817)

### Inferences
- **Prompt layout for maximum hits:** [system prompt, fixed text with no dates or IDs] → [tools array, serialized identically every time, fixed order] → history (append-only, including prior `latest_reminder`s and, if thinking, prior `reasoning_content`) → `latest_reminder` (date only; leave location empty for privacy; this one field changes daily) → new `user` message.
- Never trim or summarize the front of history mid-session, and never edit earlier tool results (e.g. re-truncating). Any change at position k invalidates everything after k. If context must be compacted, do it rarely and accept one miss.
- Because the cache is scoped to the API account (and to `user_id` if set), each user's extension with its own key gets its own cache, and there is no cross-user leak through the API key. Setting a random, non-identifying per-install `user_id` is optional. For a single-user BYO-key app it adds little, but it is harmless and privacy-aligned. Never derive it from email or profile data.
- Log `prompt_cache_hit_tokens / prompt_tokens` per request in a debug panel. A ratio near 0 on step 2+ of an agent loop means something in the prefix is changing.
- Time-related queries ("what did I read last Tuesday") need the date. `latest_reminder` is the documented, cache-friendly way to supply it, at a granularity of one day. Give exact times in tool results, not in the prompt.

### Gaps
- No official minimum cacheable length or prefix-unit token interval is published.
- I found no practitioner-reported real-world hit-rate numbers for `deepseek-flash` agents. The "0%→91%" figure mentioned in passing by the 0dev post is not substantiated there.
- It is unclear whether the hosted API (as opposed to local templates) also hoists mid-conversation `system` messages.

## Q4. JSON mode, chat prefix completion, `max_tokens`, and streaming format

### Takeaway
JSON mode exists, but its failure mode is silent blank content. Prefix completion is beta-only. `max_tokens` defaults are huge in thinking mode (64K/128K), so cap them. Streaming is standard OpenAI-style SSE with an extra `reasoning_content` delta, and may include `: keep-alive` comments that custom parsers must skip.

### Cited Findings
- **[docs]** JSON output: set `response_format: {type: "json_object"}`, include the word "json" in the system or user prompt, give an example, and set `max_tokens` high enough. If output is not valid JSON, the API replaces it with spaces (U+0020), so content can look empty with `finish_reason: "stop"`. Handle blank content, e.g. by retrying. — [JSON Output guide](https://api-docs.deepseek.com/guides/json_mode.md); [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** Chat prefix completion (beta): base_url `https://api.deepseek.com/beta`. The last message must be `assistant` with `"prefix": true`. The example pairs it with `stop` to cut trailing text. The page does not say whether it works in thinking mode. — [Chat Prefix Completion guide](https://api-docs.deepseek.com/guides/chat_prefix_completion.md)
- **[docs]** `max_tokens` ranges 1 to 393216 (384K). Defaults: **8K non-thinking, 64K thinking, 128K at `reasoning_effort: max`**. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** `stop` accepts a string or 1–16 strings of ≤512 bytes each. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** Streaming: "data-only server-sent events" ending with `data: [DONE]`. `choices[].delta` carries `content`, `reasoning_content`, `role` (first chunk) or `tool_calls`. The first tool-call chunk has `id`, `type` and `function`, and later chunks carry only argument fragments. `finish_reason` is on the final chunk. Usage rides on that last content chunk, with no separate usage-only chunk. `stream_options.include_usage` must be used with `stream: true` (else 400). When true, every chunk has `usage: null` except the last. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** `finish_reason` values: `stop`, `length`, `content_filter`, `tool_calls`, `insufficient_system_resource`, `aborted`. — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[docs]** While waiting, non-streaming responses emit empty lines and streaming emits `: keep-alive` SSE comments. Custom parsers must skip them. If inference has not started within 10 minutes, the server closes the connection. — [Rate Limit page](https://api-docs.deepseek.com/quick_start/rate_limit.md)
- **[docs]** Other request fields: `safety_check: {level: "high"}` (adds `safety_tokens` to usage; default `low`), `title: {enabled: true}` (returns a short conversation title), and `logprobs`/`top_logprobs` (0–20). — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)

### Inferences
- For the final answer, prefer plain text (or light markdown) over JSON mode. If you need structured output, such as result cards with URLs and visit times, a strict-mode "final_answer" tool is a more reliable channel than `json_object`, because strict mode validates the schema while JSON mode silently blanks output.
- Set an explicit `max_tokens` (e.g. 1–2K for tool steps and ~2–4K for the final answer) to bound cost and runaway generations. Treat `finish_reason: "length"` and `"insufficient_system_resource"` as retryable or reportable states in the UI.
- In a browser extension, use `fetch` + `ReadableStream` with a robust SSE line parser that ignores blank and `:`-prefixed lines, accumulates `tool_calls[i].function.arguments` fragments by index, and only parses arguments after `finish_reason`.
- `title: {enabled: true}` could replace a separate "name this conversation" call, at the cost of slightly more output. It is optional.

### Gaps
- No documented interaction of prefix completion with thinking mode or tools.

## Q5. Pricing, off-peak windows, rate limits, and error/retry guidance

### Takeaway
Flash is extremely cheap: at peak, $0.006/M cache-hit input, $0.30/M miss, $1.20/M output, and half that off-peak. Concurrency (2,500 flash per account) is the only published limit. Retry 429/500/503 with backoff. Never retry 400/401/402/422 blindly.

### Cited Findings
- **[docs]** Per 1M tokens (off-peak / peak):
  - `deepseek-flash`: hit $0.003 / $0.006; miss $0.15 / $0.30; output $0.60 / $1.20.
  - `deepseek-v4-pro`: hit $0.022 / $0.044; miss $0.66 / $1.32; output $1.98 / $3.96.
  — [Pricing page](https://api-docs.deepseek.com/quick_start/pricing.md)
- **[docs]** Off-peak is half price. Peak is **01:00–04:00 and 06:00–10:00 UTC, Mon–Fri**, excluding Chinese public holidays. All other times, including weekends, are off-peak. Peak/off-peak pricing was introduced 2026-08-13 (effective 16:00 UTC 2026-08-16), and prices were cut again with V4.1-Flash on 2026-09-10. — [Pricing page](https://api-docs.deepseek.com/quick_start/pricing.md); [Change Log](https://api-docs.deepseek.com/updates.md)
- **[docs]** Server-side Search/Fetch costs $0.75 per 1K requests standalone. From 2026-11-18, search and fetch calls triggered during model calls are no longer billed separately, and their results count as input tokens. — [Pricing page](https://api-docs.deepseek.com/quick_start/pricing.md)
- **[docs]** Concurrency limits per account (shared across keys): 2,500 for `deepseek-flash` and 500 for `deepseek-v4-pro`. A request occupies a slot from send until the response completes, and excess requests get HTTP 429. Expansion can be requested at no cost. With expanded quota, each `user_id` gets its own limit. — [Rate Limit page](https://api-docs.deepseek.com/quick_start/rate_limit.md)
- **[docs]** Error codes: 400 invalid format (fix body), 401 bad key, 402 insufficient balance (top up), 408/413/504 for uploads or OCR, 422 invalid parameters, **429 rate limit (pace requests)**, **500 server error (wait briefly and retry)**, **503 overloaded (wait briefly and retry)**. — [Error Codes](https://api-docs.deepseek.com/quick_start/error_codes.md)
- **[plausible]** Third-party measurement (Artificial Analysis) on DeepSeek's own API for V4.1 Flash non-reasoning: ~269 output tok/s and ~1.26 s time-to-first-token, versus a 1.87 s median for peers. Reasoning (max effort) time-to-first-*answer*-token on the fastest third-party hosts is ~5–7 s. — [Artificial Analysis (V4.1 Flash non-reasoning)](https://artificialanalysis.ai/models/deepseek-v4-1-flash-non-reasoning); [V4.1 Flash 1017 providers](https://artificialanalysis.ai/models/deepseek-v4-1-flash-1017-non-reasoning/providers); [DeepInfra benchmarks page](https://deepinfra.com/blog/deepseek-v4-1-flash-api-benchmarks)

### Inferences
- Illustrative cost per user query, non-thinking, at peak: 3 model calls, each with ~4K tokens of stable prefix (mostly hits), ~1–3K of new tool-result tokens (misses), and ~200 output tokens. That is roughly 12K hit × $0.006/M + 6K miss × $0.30/M + 600 out × $1.20/M ≈ $0.00007 + $0.0018 + $0.0007 ≈ **$0.0026**. Cache misses from tool results and output dominate, so keep tool results compact (truncate titles and URLs, cap result counts). Thinking at `high` would add hundreds to thousands of output tokens per step.
- Retry policy: exponential backoff with jitter for 429/500/503 and network drops (2–3 attempts). Surface 401/402 as actionable UI messages ("check API key" / "top up balance"). Treat 400 as a programming bug, and log the error message locally only, never with history content.
- Off-peak pricing matters little for an interactive, low-volume, per-user agent. It is not worth scheduling around.

### Gaps
- No documented requests-per-minute or tokens-per-minute limits, and no `Retry-After` header semantics.
- No official latency SLA. Latency figures come from third-party benchmarks.

## Q6. Known pitfalls and workarounds (DSML leakage, malformed calls, missing reasoning_content, cache breaks)

### Takeaway
On the official API, the main live pitfall is **DSML tool-call markup leaking into `content`**, reported on `deepseek-v4-pro` when `tools` are present with `tool_choice: "none"`. Most other DSML or garbled tool-call reports come from third-party serving stacks (vLLM, SGLang, NIM, Cline Pass, OpenRouter routes), not api.deepseek.com. Guard client-side anyway.

### Cited Findings
- **[plausible, open]** On `deepseek-v4-pro` via `https://api.deepseek.com/chat/completions` with `tools` + `tool_choice: "none"` (temperature 0, after a prior tool round and a system message forbidding tools), the response was HTTP 200, `finish_reason: "stop"`, `tool_calls: null`, with a raw DSML `tool_calls` block in `content`. The workaround suggested in comments is a client regex that strips the DSML block. Opened 2026-12-05, labelled Backlog, no maintainer response. `deepseek-flash` was not tested. — [DeepSeek-V3 #1807](https://github.com/deepseek-ai/DeepSeek-V3/issues/1807)
- **[plausible]** SGLang reports DeepSeek-V4 leaking raw DSML with `tool_choice: "none"` and tools attached, but says the official API did *not* reproduce it there. This **conflicts** with #1807. The suggestion is to not attach tools when `tool_choice` is none. — [sglang #35736](https://github.com/sgl-project/sglang/issues/35736) (from search summary)
- **[plausible]** vLLM DSML issues are tied to self-hosting: leakage mainly under `auto + stream` (#40801), a malformed wrapper on V4-Flash-0731 (#51914), outdated parser code (#41240), and load-dependent malformed output (#48089). The advice is to capture one raw tool turn and find the first layer that goes wrong. — [aifreeapi troubleshooting (2026-08-21)](https://www.aifreeapi.com/en/posts/deepseek-v4-tool-calling-local-agent-troubleshooting.md); [vLLM #48931](https://github.com/vllm-project/vllm/issues/48931)
- **[plausible]** NVIDIA NIM `deepseek-v4-flash` (not the official API) printed `<｜DSML｜tool_calls` in content and reported wildly inflated usage (Apr 2026). It is unresolved. — [NVIDIA forum](https://forums.developer.nvidia.com/t/deepseek-api-usage-reports-extremely-inflated-token-counts-and-leaks-dsml-tool-call-markers/367901)
- **[plausible]** Cline Pass `deepseek-v4.1-flash` (served on an "openai-compatible-private" route since ~2026-10-03): zero structured tool calls, invocations written as text in the reasoning channel, and **fabricated `<result>` blocks presented as fact**. Intermittent, and not shown to reproduce on the official API. Cline #13348 (DSML leak, no extractor on the serving path) is open, and Cline PR #14156 adds a parser for leaked DSML. — [Cline #15003](https://github.com/cline/cline/issues/15003); [Cline #13348](https://github.com/cline/cline/issues/13348); [Cline PR #14156](https://github.com/cline/cline/pull/14156)
- **[unverified]** Hermes-agent reports `deepseek-v4-flash` via OpenRouter emitting reasoning tokens with end-of-sentence markers and no structured tool calls. Cline #13041 reports V4 Flash collapsing into endless "Let me…" text with zero tool_use in long sessions. Both are known only from search-result titles and summaries. — [hermes-agent #86303](https://github.com/NousResearch/hermes-agent/issues/86303); [Cline #13041](https://github.com/cline/cline/issues/13041)
- **[plausible]** A DSML marker variant, `<｜｜DSML｜｜`, has been seen. A Hugging Face discussion suggests normalizing marker variants before parsing. — [HF DeepSeek-V4-Pro discussion #209](https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro/discussions/209); [DeepSeek-V3 #1807](https://github.com/deepseek-ai/DeepSeek-V3/issues/1807)
- **[docs]** Missing `reasoning_content` produces a 400 (Q2). JSON mode can yield blank content (Q4). Arguments may be invalid JSON (Q2). `latest_reminder` misplacement produces a 400 (Q3). `stream_options` without `stream` produces a 400 (Q4). — see the citations above
- **[plausible]** Cache breaks come from volatile prefix content (timestamps), mid-conversation system messages, and unstable tool-schema serialization (Q3). — [DEV Community](https://dev.to/paipizze/prompt-cache-hits-that-never-happen-the-prefix-has-to-be-byte-identical-371d); [0dev blog](https://0dev.duckdns.org/en/posts/prompt-caching-issue-in-deepseek-v4-flash-0731-and-the-latest-reminder)

### Inferences
- **Client guards to implement:**
  1. When you want a no-tools final turn, **omit `tools` entirely** rather than sending `tool_choice: "none"`. This avoids the #1807 leak, but changes the prefix (the tools array is part of it), so expect a cache miss on that call. Better: keep tools and `auto`, and instruct the model to answer when done.
  2. Scan `content` for DSML markers (regex over `｜DSML｜` / `<｜｜DSML｜｜` / `<｜tool▁calls` variants). Either parse them into tool calls or strip them and retry once. Never render raw markup.
  3. Treat a response with no `tool_calls` but tool-like text, or "results" the tools never returned, as suspect. Since all tools here are local, the agent can check that every cited URL or visit ID came from an actual tool result before display. This also guards against the fabrication pattern in Cline #15003.
  4. Add a loop circuit breaker: max steps (e.g. 6–8), plus a detector for repeated identical calls or "Let me…" text with no tool call.
- Talking to api.deepseek.com directly, rather than through gateways, avoids most of the reported DSML and parsing failures. This also suits privacy-first goals by keeping one fewer intermediary.

### Gaps
- Whether `deepseek-flash` (V4.1-1017) exhibits the #1807 `tool_choice: "none"` leak on the official API is untested and unreported.
- DeepSeek has not officially acknowledged the DSML leak or the `tool_choice` 400 limitations in any changelog entry.

## Q7. Practitioner advice: temperature, prompt style, cost and cache tactics, thinking for retrieval, latency

### Takeaway
Hard practitioner data on V4.1-Flash agents is thin. Most "best practice" pages are SEO guides. The consistent, defensible advice is: non-thinking flash for tool-execution steps, structured error feedback in tool results, a stable prefix, and thinking or Pro reserved for hard planning.

### Cited Findings
- **[unverified]** A split-model pattern from a secondary guide: `deepseek-v4-pro` at `reasoning_effort: "high"` for planning, `deepseek-flash` with thinking disabled for intermediate tool turns, and pro at max for review. The guide also says V4 models self-correct well given structured error feedback but cannot recover from silently swallowed errors. — [Floatboat guide](https://floatboat.ai/blog/deepseek-agent-function-calling); [eesel.ai guide](https://www.eesel.ai/blog/how-to-use-deepseek-v4-flash-api) (SEO-style; consistent with the docs but not independently verified)
- **[plausible]** Users report that disabling thinking reduces latency and token use and unlocks named `tool_choice`. — [DeepSeek-V3 #1376](https://github.com/deepseek-ai/DeepSeek-V3/issues/1376)
- **[plausible]** Stable-prefix discipline: put the system prompt and tool definitions first and volatile content last. One agent fixed cache misses by rounding its timestamp to the date. — [DEV Community](https://dev.to/paipizze/prompt-cache-hits-that-never-happen-the-prefix-has-to-be-byte-identical-371d); [TechJack Solutions](https://techjacksolutions.com/ai-knowledge-hub/prompt-caching-mechanics/)
- **[plausible]** Non-thinking V4.1 Flash time-to-first-token is ~1.26 s on DeepSeek's API, while reasoning mode adds multi-second thinking before the first answer token. — [Artificial Analysis](https://artificialanalysis.ai/models/deepseek-v4-1-flash-non-reasoning)
- **[unverified]** Wise's pricing blogs quote older cache prices ($0.028/$0.28; 2025's $0.07/$0.27). These are stale relative to current flash pricing and should not be used. — [Wise UK blog](https://wise.com/gb/blog/deepseek-pricing)

### Inferences
- For a history-search agent whose tools are cheap local IndexedDB or `chrome.history` queries, thinking mode is unlikely to pay for itself. The model's job is query reformulation plus summarization. Use non-thinking flash, and offer a user-visible "deep search" toggle mapped to `reasoning_effort: "low"` (with the reasoning_content passback implemented) if quality issues appear.
- Prompt style: a concise, stable system prompt with explicit tool-use rules ("call search_history before answering; cite only URLs returned by tools; if no results, broaden the query once, then say nothing found"). Tool results should be compact, structured JSON with error objects (`{"error": "...", "hint": "..."}`) instead of thrown exceptions.
- Temperature: there is no official current guidance. Low temperature (0–0.3) is a reasonable default for non-thinking tool steps, and it is ignored anyway if thinking is on.

### Gaps
- No Reddit, HN or X thread with concrete V4.1-Flash agent numbers (hit rate, cost per task, thinking-vs-not accuracy) surfaced in my searches. Practitioner claims beyond GitHub issues remain unverified.
- No empirical comparison of temperature settings for DeepSeek tool calling on current models.

## Q8. Is streaming worth it for a side-panel agent, and how do others render `reasoning_content`?

### Takeaway
Yes, stream. Non-thinking flash starts answering in ~1.3 s, but a 2–4-step tool loop plus the final answer can take several seconds, and streaming the final answer and showing tool-step status makes that feel responsive. If thinking is enabled, the standard pattern is a collapsible "Thinking…" block that auto-collapses when the answer starts.

### Cited Findings
- **[docs]** The stream carries separate `reasoning_content` and `content` deltas, plus incremental `tool_calls` fragments (Q4). — [Chat Completions API](https://api-docs.deepseek.com/api/create-chat-completion.md)
- **[plausible]** Common UI pattern: a collapsible reasoning block that is open while streaming and collapsed when done (Vercel AI SDK Elements, which works with DeepSeek reasoning parts). MUI uses native `<details>`/`<summary>` labelled "Thinking…" then "Reasoning". Neon exposes streaming state via a data attribute for accessibility. — [AI SDK Elements: Reasoning](https://ai-sdk.dev/elements/components/reasoning); [MUI X Chat reasoning](https://mui.com/x/react-chat/ai-and-agents/reasoning/); [Neon UI reasoning](https://ui.neon.com/agent/reasoning)
- **[plausible]** Open WebUI reads `reasoning_content`, `reasoning` or `thinking` deltas as well as inline think tags. Apache Answer renders DeepSeek `reasoning_content` in a collapsible panel above the answer, hidden when empty. — [Open WebUI reasoning docs](https://docs.openwebui.com/features/chat-conversations/chat-features/reasoning-models.md); [apache/answer PR #1530](https://github.com/apache/answer/pull/1530)
- **[plausible]** Latency figures: ~1.26 s time-to-first-token non-thinking, versus ~5–7 s to the first answer token with max-effort reasoning on fast third-party hosts. — [Artificial Analysis](https://artificialanalysis.ai/models/deepseek-v4-1-flash-non-reasoning); [DeepInfra page](https://deepinfra.com/blog/deepseek-v4-1-flash-api-benchmarks)

### Inferences
- In a side panel, the most useful streamed signals are (a) tool-step status chips ("Searching history for 'rust async'… 14 results"), driven by the client's own tool execution, and (b) final-answer tokens. Intermediate tool-calling turns can be non-streaming for simpler code, since their visible content is usually empty. Streaming them only helps if you want to show the model's text before a call.
- Tool-call argument deltas must be buffered until complete. Do not execute on partial JSON.
- With `stream: true`, set `stream_options: {include_usage: true}` to get cache-hit stats on the final chunk for the cost or debug display.
- If thinking is enabled, render reasoning in a collapsed-by-default `<details>` element, store it in session memory only (privacy), and do not persist it to disk beyond what passback requires.
- An MV3 service worker can be suspended during long requests. Run the streaming `fetch` from the side-panel document (or keep the worker alive via an open port) so streams are not cut off.

### Gaps
- No published study quantifies perceived-latency gains from streaming specifically for DeepSeek agents. The recommendation rests on general UX practice plus the TTFT figures above.
- The MV3 service-worker lifetime point is general Chrome-extension knowledge, not sourced in this research. Verify it against Chrome docs.
