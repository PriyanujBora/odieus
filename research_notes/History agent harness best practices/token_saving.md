# Token-saving techniques for LLM agents: proven vs hype

Context: browser-history search agent on DeepSeek `deepseek-flash`, 4 read-only tools, compact text-line results with short page ids. Research date December 2026. I made about 22 tool calls. Several claims could not be verified; see the Gaps sections.

## Q1. Prefix/KV caching and cache-friendly prompt layout (PROVEN, highest leverage)

### Takeaway
Prefix caching is the biggest proven lever. On deepseek-flash a cache hit costs 1/50 of a miss ($0.003 vs $0.15 per 1M off-peak), and output costs 200x a hit. Any byte-level change early in the prompt (timestamps, reordered tools, non-deterministic JSON) turns everything after it into misses. Design the prompt as a stable prefix followed by append-only turns.

### Cited Findings
- deepseek-flash (DeepSeek-V4.1-Flash-1017) prices per 1M tokens, off-peak/peak: input cache hit $0.003/$0.006, input cache miss $0.15/$0.30, output $0.60/$1.20. deepseek-v4-pro: hit $0.022/$0.044, miss $0.66/$1.32, output $1.98/$3.96. Off-peak is half of peak. Peak is 01:00–04:00 and 06:00–10:00 UTC on weekdays. Context window is 1M tokens. Thinking mode is the default. — [DeepSeek pricing](https://api-docs.deepseek.com/quick_start/pricing)
- DeepSeek caching is on by default and needs no code changes. A request can only hit the cache if it "fully matches a cache prefix unit". Prefix units are persisted at the end of each user input and model output, when a common prefix is detected, and at fixed token intervals. Caching is "best-effort" with no 100% guarantee. Unused caches are cleared "within a few hours to a few days". Usage fields are `prompt_cache_hit_tokens` and `prompt_cache_miss_tokens`. The page states no minimum token count. — [DeepSeek KV cache guide](https://api-docs.deepseek.com/guides/kv_cache)
- Manus calls KV-cache hit rate the "single most important metric for a production-stage AI agent". Its input:output ratio is about 100:1, and a typical task makes about 50 tool calls. With Claude Sonnet, cached input cost $0.30/MTok vs $3 uncached (10x). Recommendations: keep the prefix stable, with no precise timestamps at the start; make context append-only; use deterministic serialization, because some JSON libraries don't keep key order; don't add or remove tools mid-run, and use logit masking with a state machine instead; prefix tool names consistently. — [Manus blog](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- OpenAI says to "Put stable developer instructions and shared reference material first" and to move timestamps and user-specific content to the end. Cached input is "discounted up to 95%". The minimum is 1,024 visible tokens on GPT-5.6+. Tool definitions, schemas and their order are part of the prefix, so changing them prevents reuse. Changing `reasoning.effort` or `text.format` can also affect the prefix. Hit rate = cached_tokens / total input tokens. — [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)

### Inferences
- Worked example for one agent step on deepseek-flash, off-peak: 18k cached-prefix tokens cost $0.000054, a 2k-token new tool result (miss) costs $0.0003, and 300 output tokens cost $0.00018. Hit tokens are close to free. Cost is driven by new uncached tokens (tool results, user turn) and output, including reasoning. Shrinking already-cached history saves almost nothing. Shrinking tool results and output saves real money.
- Layout for this agent, in order: [system prompt + tool schemas, byte-identical every session] → [optional stable user settings] → [conversation, append-only] → [current date/time inside the latest user message, not in the system prompt].
- Serialize tool results deterministically: fixed field order, stable id assignment, no timestamps such as "fetched at". Otherwise a replay of the same history produces misses.
- Since the cache is persisted at the end of each request's input and output, a multi-step tool loop should get hits on everything up to the previous turn automatically.

### Gaps
- DeepSeek doesn't document a minimum cacheable length or exact interval sizes, so observe actual hit rates through `prompt_cache_hit_tokens`.

## Q2. Compact tool-result formats: plain lines vs JSON vs CSV vs TOON vs markdown-KV

### Takeaway
Format affects both tokens and accuracy, and the cheapest format is not the most accurate. Pretty-printed JSON is the clearly wasteful option. Compact JSON, TOON and CSV are within a few percent of each other on tokens. Bare delimited rows (CSV, pipe-delimited) scored lowest on accuracy in the one large independent tabular test. Labelled key:value rows scored highest but cost about 2.7x CSV.

### Cited Findings
- Independent test (GPT-4.1-nano, 1,000 records × 8 fields, 1,000 questions): Markdown-KV 60.7% at 52,104 tokens; XML 56.0% at 76,114; INI 55.7% at 48,100; YAML 54.7% at 55,395; HTML 53.6% at 75,204; JSON 52.3% at 66,396; Markdown-Table 51.9% at 25,140; Natural-Language 49.6% at 43,411; JSONL 45.0% at 54,407; CSV 44.3% at 19,524; Pipe-Delimited 41.1% at 43,098. The authors caution that this is one model, one data pattern and simple tables. — [ImprovingAgents](https://www.improvingagents.com/blog/best-input-data-format-for-llms)
- A secondary summary of the same group's tests says TOON ranked 9th of 12 at 47.5% vs JSON at 52.3% (GPT-4.1-nano), and that GPT-5-nano reached 43.1% with TOON on nested data vs 96.1% in the official benchmark. This is secondhand. — [DEV Community critique](https://dev.to/ikaganacar/toon-benchmarks-a-critical-analysis-of-different-results-5h66)
- He et al. (Microsoft/MIT, NAACL 2025) found that GPT-3.5-turbo varied "up to 40%" across plain text, Markdown, JSON and YAML templates on a code translation task, while GPT-4 was more robust. — [arXiv 2411.10541](https://arxiv.org/abs/2411.10541)
- FormatSpread (Sclar et al.) found up to 76 accuracy points of difference from formatting alone on LLaMA-2-13B few-shot. — [arXiv 2310.11324](https://arxiv.org/pdf/2310.11324)

### Inferences
- Our plain-text lines look most like pipe-delimited or CSV, the lowest-accuracy group in that test. But that test asked lookups over a 1,000-row table. With about 10–30 result rows per tool call the risk is probably much smaller. A cheap hedge is a header line naming the fields, or short inline labels on fields that could be confused (dates vs visit counts). This needs an A/B test on our own eval set, not more literature.
- Never send pretty-printed JSON to the model. Compact JSON or lines get most of the available savings (see Q3).

### Gaps
- I found no format-accuracy study run on DeepSeek V4 models.

## Q3. TOON / TRON and the "TOON saves 60%" claim (PARTLY HYPE)

### Takeaway
The roughly 60% figure is real only against pretty-printed JSON on flat, uniform arrays. Against compact JSON on mixed data, TOON's own README shows about 0% (+1.6%), and CSV beats it on pure tables. An independent agentic tool-calling study concludes TOON is not safe as a default in multi-turn agents.

### Cited Findings
- TOON's own README (4 models, 244 questions, 5,856 calls): TOON 72.2% at 2,474 tokens; JSON 71.4% at 4,308; YAML 70.1% at 3,487; JSON compact 69.0% at 2,892. On the flat-only track TOON is 58.7% smaller than JSON but 35.2% smaller than compact JSON and "+5.9% vs CSV". On the mixed track it is "+1.6%" vs compact JSON. The README says compact JSON "often wins outright" on deeply nested or non-uniform data. It also notes local or quantized models may process compact JSON faster. — [toon-format/toon README](https://github.com/toon-format/toon)
- An earlier TOON docs version reported 76.4% vs JSON 75.0% with 39.9% fewer tokens (4 models, 209 questions). It tested reading only, not generating TOON. That page now returns 410, so this is from a search snippet. — [TOON benchmarks (mintlify)](https://www.mintlify.com/toon-format/toon/advanced/benchmarks)
- Kutschka & Geiger, "Notation Matters" (arXiv 2605.29676v2, June 2026), tested Mistral-Small-24B, Qwen3-32B with and without thinking, R1-Distill-32B and Llama-4-Scout on BFCL, MCPToolBench++, MCP-Universe and StableToolBench:
  - Input-only token savings vs JSON were 2–18% for TOON and 0–27% for TRON.
  - Under full compression, Qwen3-32B used +8% to +11% more tokens because of parse failures.
  - TRON accuracy ranged from +3 pp to −14 pp.
  - The largest drop was BFCL non-live, from 89% to 53% under TOON.
  - Parallel-call categories fell to "near zero" under full compression.
  - The authors conclude "TOON is not safe as a default in multi-turn agentic systems."
  - Caveat: only models up to 32B active parameters were tested. — [arXiv 2605.29676](https://arxiv.org/html/2605.29676)

### Inferences
- Our agent already returns compact lines with short ids, which is the case where TOON adds nothing. Verdict: don't adopt TOON. Its marketing compares against pretty JSON.

## Q4. Short ids instead of URLs/UUIDs; truncation and pagination defaults; smaller tool schemas (PROVEN in principle)

### Takeaway
Anthropic recommends response limits with sensible defaults and semantic or short identifiers, and reports accuracy as well as token benefits. Its only token numbers are illustrative. Tool schemas sit in the cached prefix, so on DeepSeek their size matters mainly on the first call and for accuracy, not for per-step cost.

### Cited Findings
- Anthropic recommends "some combination of pagination, range selection, filtering, and/or truncation" with sensible defaults. Claude Code limits tool responses to 25,000 tokens by default. A `response_format` concise/detailed enum gave 206 vs 72 tokens in one example ("~⅓ of the tokens"). Resolving UUIDs to semantic identifiers "significantly improves Claude's precision in retrieval tasks by reducing hallucinations". Namespacing and fewer tools reduce the descriptions loaded into context. Many redundant calls may mean pagination or limits need tuning. — [Anthropic: Writing tools for agents](https://www.anthropic.com/engineering/writing-tools-for-agents)
- Tool definitions are part of the cached prefix, and changing them breaks reuse. — [OpenAI prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching); [Manus](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)

### Inferences
- Short page ids (e.g. `p12`) instead of full URLs probably save the most tokens per row, because URLs break into many byte-level BPE tokens (query strings, hex hashes). They also lower the risk of the model inventing a URL. Show the URL only in the UI, or have one tool expand an id when needed.
- Keep 4 stable tools and never change them per request. Trimming schema text is a small one-off saving because it is cached after the first call.

### Gaps
- I found no published benchmark of URL vs short-id token counts on the DeepSeek tokenizer. Measure it with the official offline tokenizer (see Q9).

## Q5. Parallel tool calls, batching, early stopping, retrieval quality reducing steps

### Takeaway
Plausible but weakly quantified. Each extra round trip re-sends the context (cheap when cached) and adds output, reasoning tokens and latency. Fewer, better-targeted calls are the main saving. Parallel calls are fragile when combined with exotic formats.

### Cited Findings
- Manus: about 50 tool calls per task, input:output about 100:1, so per-step overhead adds up. — [Manus](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- Anthropic: consolidate operations into one tool, for example a search that "only returns relevant log lines" rather than chaining list and read calls. — [Anthropic tools post](https://www.anthropic.com/engineering/writing-tools-for-agents)
- BFCL parallel-call accuracy collapsed under TOON/TRON full compression, so keep tool-call arguments in the provider's native JSON. — [arXiv 2605.29676](https://arxiv.org/html/2605.29676)

### Inferences
- For this agent, letting `search` take several query strings in one call (fan-out inside the tool, deduplicated results) probably beats relying on the model to emit parallel calls. It cuts round trips, and with them repeated reasoning output.
- Better retrieval ranking (hybrid lexical + embedding, domain/date filters) cuts steps, and steps are where output and reasoning tokens accumulate.

### Gaps
- I found no controlled study quantifying token savings from parallel tool calls or from early stopping.

## Q6. Reasoning effort, thinking budgets, "just tell the model to be concise", max_tokens

### Takeaway
Lowering reasoning effort, or turning thinking off for simple lookups, is the provider-supported way to cut the most expensive tokens. Prompt-level "be concise" or budget instructions do shorten chain-of-thought somewhat, but models overshoot tight budgets ("token elasticity"), so these are weak controls.

### Cited Findings
- DeepSeek thinking is on by default. Toggle it with `{"thinking": {"type": "enabled/disabled"}}` (OpenAI format), or set effort with `reasoning_effort` low/high/max. minimal and low map to low; medium, high and xhigh map to high. With tools, "`reasoning_content` must be fully passed back" in later requests, or the API returns a 400 error. The page doesn't say whether `max_tokens` includes reasoning, or how reasoning tokens are reported. — [DeepSeek thinking mode](https://api-docs.deepseek.com/guides/thinking_mode)
- TALE (arXiv 2412.18547): a prompt token budget cut one GPT-4o-mini CoT from 258 to 86 tokens with the correct answer. A 10-token budget produced 157 tokens ("Token Elasticity"), so overly small budgets are ignored. The method "largely" keeps correctness. — [arXiv 2412.18547](https://arxiv.org/html/2412.18547v5)
- JetBrains' paired Claude Code benchmark of Caveman did not measure thinking or reasoning tokens. — [InfoWorld](https://www.infoworld.com/article/4193775/talk-like-a-caveman-prompts-save-tokens-but-far-less-than-promised.html)

### Inferences
- For this agent, try `reasoning_effort=low`, or thinking disabled, as the default for simple lookups. Escalate to high only on failure, an empty result or multi-hop questions. Validate on an eval set.
- Because DeepSeek requires passing back `reasoning_content` when tools are used, reasoning tokens become input context on later turns. They are cached after the first resend, but still make the context grow.
- `max_tokens` is a safety cap, not a saving. If it counts reasoning, a tight cap can cut the answer off mid-thought. Set it generously and alert on `finish_reason == "length"`. This is unverified for DeepSeek.

### Gaps
- DeepSeek docs don't specify a numeric thinking budget, whether `max_tokens` covers reasoning, or a `reasoning_tokens` usage field.

## Q7. Structured outputs, tool-result clearing vs cache, model routing

### Takeaway
Strict JSON-mode output can hurt reasoning, so use it only for the final structured payload, or generate in natural language first. Tool-result clearing has proven token savings but breaks the cache. At DeepSeek's 50:1 ratio it rarely pays in short sessions. Routing is proven in the literature, but deepseek-flash is already the cheap tier.

### Cited Findings
- "Let Me Speak Freely?" (Tam et al., EMNLP 2024 Industry): format restrictions significantly reduce reasoning, and stricter constraints degrade more. JSON mode was worst, then format-restricting instructions, then NL-to-Format (answer, then convert). Example: Claude 3 Haiku, Last Letter task, 56.8 free text vs 39.0 JSON; GSM8K 86.5 vs 84.2. — [arXiv 2408.02442](https://arxiv.org/html/2408.02442v3)
- Anthropic context editing:
  - Cut token use by 84% in a 100-turn web-search eval, a self-reported figure.
  - Context editing alone improved performance by 29%, and 39% combined with the memory tool.
  - The default trigger is 100k input tokens, keeping the 3 most recent tool pairs.
  - Clearing breaks prompt-cache prefix matches.
  - Sources: [Anthropic context management](https://www.anthropic.com/news/context-management); [Claude docs: context editing](https://docs.claude.com/en/docs/build-with-claude/context-editing); [TowardsAI critique](https://pub.towardsai.net/what-context-editing-actually-clears-and-what-it-costs-53f580a7e62e)
- Manus: compress only in restorable ways, dropping content but keeping a pointer (URL or path). — [Manus](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- RouteLLM: over 85% cost reduction on MT-Bench vs GPT-4-only while keeping 95% of GPT-4 performance. It was 45% on MMLU and 35% on GSM8K. The paper's conservative headline is "over 2x". — [LMSYS](https://lmsys.org/blog/2024-07-01-routellm/); [arXiv 2406.18665](https://arxiv.org/pdf/2406.18665)

### Inferences
- Break-even for clearing on DeepSeek: removing X tokens at position p in a context of length L saves about X × $0.003/M per later step. It costs a one-time re-miss of the suffix, about (L − p − X) × $0.147/M. The suffix is 49x more expensive per token, so clearing only pays when many steps remain or the cleared block is near the end. For a history agent with sessions of a few turns, don't clear. Cap tool-result size instead, and clear only once context nears the model's quality degradation zone.
- Routing: "small model first" is already the default with flash. Possible further routing: thinking off vs on, and flash vs v4-pro for hard multi-hop questions. Pro costs 4.4x flash on misses and 3.3x on output.

## Q8. Hype check: caveman/telegraphic prompting, whitespace/punctuation removal, emoji/Unicode, Chinese compression, LLMLingua in agents

### Takeaway
Measured savings are much smaller than claimed and sometimes negative once input overhead is counted. Accuracy is mostly unchanged in agent tests for caveman but drops sharply for aggressive prompt compression on weaker models. Chinese/emoji compression is unsupported.

### Cited Findings
- **Caveman (paired test):** claimed 65% output savings. JetBrains' paired benchmark (86 Claude Code tasks) measured about 8.5%. The first 10 tasks suggested about 30%. It had "no detectable impact on task success rates". Cumulative cost was higher for the Caveman runs because one task crossed a pricing tier. — [InfoWorld](https://www.infoworld.com/article/4193775/talk-like-a-caveman-prompts-save-tokens-but-far-less-than-promised.html)
- **Caveman (SWE-bench Pro):** an independent blog using Haiku 4.5 measured about 14%, with resolve rate falling from 93.5% to 90.2%, and tokens increasing on 34% of instances. From a search summary; I did not open the page. — [ncvgl blog](https://ncvgl.github.io/posts/caveman-prompt-tested/)
- **Caveman (single query):** Better Stack found it about 10% more expensive than baseline when input overhead is counted. From a search summary. — [Better Stack](https://betterstack.com/community/guides/ai/caveman-llm/)
- **Brevity and accuracy:** a brevity-constraint paper reported up to +26 pp accuracy on some benchmarks. This is about brevity in general, not caveman. Secondhand via Better Stack and not verified.
- **CAVEWOMAN (arXiv 2606.24083):** warns that reporting accuracy without auditing extraction can overstate compressors. — [arXiv 2606.24083](https://arxiv.org/pdf/2606.24083)
- **LLMLingua-style compression:** a code-agent preprint ran LLMLingua-2 at a 0.6 rate. Accuracy went from about 99.5% to 77.33% on gpt-3.5-turbo and to 35.00% on gemini-2.5-flash-lite, but stayed at 97.17% on gpt-4o. Executable blocks had to be detached before compression. — [arXiv 2606.03618](https://arxiv.org/pdf/2606.03618)
- **Long vs short contexts:** an empirical study says compression hurts more in long contexts than short ones. — [arXiv 2505.00019](https://arxiv.org/html/2505.00019v1)
- **Chinese compression:** a Reddit claim of 30–50% fewer tokens is unbenchmarked. One controlled test (Classical Chinese constraint encoding) found only 4.6% savings, vs 25–30% from compact English headers, and states "human-perceived information density ≠ tokenizer efficiency". — [DEV thought experiment](https://dev.to/hammermei/what-if-you-compressed-your-prompts-into-chinese-emoji-a-token-saving-thought-experiment-3m5b); [arXiv 2604.07192](https://arxiv.org/pdf/2604.07192)
- **Whitespace removal in JSON is real:** TOON's README shows JSON 4,308 tokens vs compact JSON 2,892 (about 33% less) on the same data. — [toon-format/toon](https://github.com/toon-format/toon)

### Inferences
- In LLMLingua-style agent loops, compressed text changes every turn. That breaks prefix caching, which on DeepSeek is worth far more than the compression ratio. Compression also needs an extra model pass. Verdict: hype for this use case.
- Chinese on DeepSeek: about 0.6 tokens per Chinese character vs 0.3 per English character (Q9). An English word of about 5 characters plus a space is about 1.8 tokens. A 2-character Chinese word is about 1.2 tokens, so the saving is at most modest. It also adds translation errors, and history titles are mostly in the user's own language. Not worth it.
- Emoji and rare Unicode are multi-byte in UTF-8 and usually split into several byte-level tokens. Expect more tokens, not fewer. Unverified for DeepSeek.

### Gaps
- I couldn't read the pre-registered randomized trial on prompt compression in production (arXiv 2603.23525). The PDF didn't parse.
- I found no rigorous study of removing punctuation from natural-language prompts, or of emoji compression.
- No Reddit or X threads were directly read. Claims came via the secondary write-ups above.

## Q9. Tokenizer facts (DeepSeek) and how to measure and display cost

### Takeaway
DeepSeek's official ratios are about 0.3 tokens per English character (about 3.3 characters per token) and about 0.6 tokens per Chinese character. Exact counts for JSON punctuation, URLs and ISO timestamps aren't documented. Measure them with DeepSeek's official offline tokenizer. Report cost as three buckets: cache-hit input, cache-miss input, and output including reasoning. Also report hit rate.

### Cited Findings
- "1 English character ≈ 0.3 token", "1 Chinese character ≈ 0.6 token". Ratios vary by model, and API usage gives the real counts. An official demo tokenizer is available at `deepseek_v4_tokenizer.zip` on cdn.deepseek.com. — [DeepSeek token usage](https://api-docs.deepseek.com/quick_start/token_usage)
- The DeepSeek-V3/V4 tokenizer is byte-level BPE with about 128K vocabulary (128,815 entries). One analysis says V3 and V4 share the same pre-tokenizer and merges, differing only in added tokens. — [splintr docs](https://docs.rs/crate/splintr/latest/source/docs/bytelevel_bpe.md); [Tokenizer Myths, arXiv 2611.04215](https://arxiv.org/pdf/2611.04215)
- DeepSeek usage reports `prompt_cache_hit_tokens` and `prompt_cache_miss_tokens`. — [DeepSeek KV cache](https://api-docs.deepseek.com/guides/kv_cache)
- OpenAI defines hit rate as cached_tokens / total input. — [OpenAI caching](https://developers.openai.com/api/docs/guides/prompt-caching)
- Manus treats KV-cache hit rate as the top production metric. — [Manus](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)

### Inferences
- Representation choices that probably change counts the most, in order:
  1. Full URLs vs short ids. URLs contain query strings and hashes that tokenize poorly.
  2. Pretty vs compact JSON (about 33%, measured above for another tokenizer mix).
  3. Repeated field names per row vs a header line.
  4. ISO-8601 timestamps with seconds and zone, e.g. `2026-12-05T14:03:22Z`, vs relative or day-precision dates like `2026-12-05` or "3d ago". Digits often split into short chunks.
  5. Language: Chinese text is not cheaper per idea.
- Verify each of these with the official tokenizer before acting on them.
- Suggested per-turn display:
  - `in: hit N ($), miss M ($) | out: K ($), reasoning R if exposed | hit rate = N/(N+M)`
  - Total $ computed with the peak/off-peak rate in effect at request time.
  - Per-session totals.
  - Because hits cost 1/50 of misses, show $ rather than raw token totals. Otherwise users may think that 30k-token contexts are expensive when mostly cached.

### Gaps
- No public DeepSeek-specific token counts for JSON punctuation, URLs or timestamps. I did not download the tokenizer zip because that needs user permission. Running it offline on sample result lines would settle these questions.
- Whether DeepSeek reports reasoning tokens separately in `usage` (e.g. `completion_tokens_details.reasoning_tokens`) isn't stated on the thinking-mode page.

## Verdict table (summary)

| Technique | Verdict | Token effect | Accuracy effect | Key evidence |
|---|---|---|---|---|
| Stable prefix + append-only context (prefix caching) | PROVEN, top priority | Hit = 1/50 miss on deepseek-flash | None | DeepSeek pricing/KV docs; Manus; OpenAI |
| Deterministic serialization, no timestamps in system prompt, fixed tool set | PROVEN | Preserves hits | None / positive | Manus; OpenAI |
| Compact results (no pretty JSON) | PROVEN | about 33% vs pretty JSON | Neutral | TOON README table |
| Bare CSV/pipe rows vs labelled KV | TRADE-OFF | CSV about 2.7x fewer tokens than MD-KV | CSV 44% vs MD-KV 61% (1k-row lookup, nano model) | ImprovingAgents |
| TOON | MOSTLY HYPE for agents | about 0–6% vs compact JSON/CSV; 2–18% in agent study | −9 pp avg, unsafe multi-turn | TOON README; arXiv 2605.29676 |
| Short ids vs URLs/UUIDs | LIKELY REAL | Large per row (unmeasured on DeepSeek) | Fewer hallucinated ids | Anthropic tools post |
| Truncation/pagination defaults, concise response_format | PROVEN (practice) | 206→72 tokens example; 25k cap | Neutral if ids kept | Anthropic tools post |
| Fewer/smaller tool schemas | MINOR on cached providers | One-off (cached) | Fewer tools helps selection | Anthropic; OpenAI |
| Batch queries in one tool call / parallel calls | LIKELY REAL | Fewer round trips (unquantified) | Fragile with exotic formats | Anthropic; arXiv 2605.29676 |
| Lower reasoning effort / thinking off for easy queries | PROVEN lever, validate | Cuts the most expensive tokens | Task-dependent | DeepSeek thinking docs; TALE |
| "Be concise" prompt for reasoning | WEAK | 258→86 example; tight budgets ignored | Mostly kept | TALE |
| max_tokens caps | SAFETY ONLY | Bounds worst case | Truncation risk | Inference |
| Strict JSON-mode output | USE SPARINGLY | Small | Can hurt reasoning (e.g. 56.8→39.0) | Let Me Speak Freely |
| Tool-result clearing | REAL but cache-costly | 84% in 100-turn eval | +29% (self-reported) | Anthropic; break-even inference |
| Model routing | PROVEN in literature | Up to 85% (MT-Bench) | 95% of strong-model quality | RouteLLM |
| Caveman/telegraphic | HYPE (small) | 8.5% (claimed 65%); can be net more expensive | Mostly neutral; 93.5→90.2 in one test | JetBrains via InfoWorld; ncvgl |
| LLMLingua in agent loops | HYPE for this use | Compresses input but breaks caching | 99.5→35–97% by model | arXiv 2606.03618 |
| Chinese-character compression | HYPE | 4.6% in one test; DeepSeek 0.6 tok/char | Translation risk | arXiv 2604.07192; DeepSeek docs |
| Emoji/Unicode compression, punctuation removal | NO EVIDENCE / likely negative | Probably more tokens (byte-level) | Unknown | Gap |
