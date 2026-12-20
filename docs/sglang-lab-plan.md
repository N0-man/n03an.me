# Plan: rebuilding the remaining 20 chapters of the SGLang lab page

Target file: `html/sglang_inference_lab.html` (published at n03an.me via `publish_html_pages.py`).
Status when written (2026-11-30): **Part 1 · Chapter 2 is done** and is the quality bar; the other 20 chapters still use the old compressed template. Nothing in this plan is committed or pushed.
Working mode agreed with the owner: **one chapter at a time, with a review stop after each chapter.** Parallel sub-agents are not available (the workspace they run in rejects every call with a 429 / 0 requests per minute), so every chapter is written in the main session.

---

## 1. What "done" means for a chapter (the Chapter 2 bar)

Chapter 2 measured: ~3,000 counted words (≈3,500 incl. widgets text) · 7 sections · 8 widgets · 6 quizzes · 5 exercises · 16 callouts (8 "nuance") · 330 lines of module code.
Every chapter must reach at least: **≥6 sections, ≥5 widgets, ≥5 short inline quizzes, ≥8 callouts (≥3 nuance), ≥2,800 words** (end-of-chapter exercises are NOT required: owner, 2026-11-30), every section with an `ask` line and a check-yourself block. These are enforced automatically (see §6). They are floors; rich chapters should exceed them.

**Owner rules added 2026-11-30:** (a) **all math in proper LaTeX**, rendered offline with the vendored KaTeX (`$…$` inline, `math()` blocks, `String.raw` for backslashes); (b) **examples are real**: realistic request sizes that *differ* between users (e.g. 134, 238 and 91 tokens), real constants from the code, and for batching a comparison of pad-to-longest vs bucketing vs ragged packing vs chunking vs one-at-a-time, not padding alone; (c) **one chapter at a time, then stop for the owner's feedback**.

**Content rules (from the owner's feedback):** first principles, own words, more visual than the guide, add the nuances the guide omits, never invent measurements, widgets must reproduce the guide's numbers at default settings and say so, toy data is labelled, no remote images, link back to the original chapter.

**Two further requirements (added 2026-11-30 at the owner's request), applying to every chapter:**
1. **Fundamentals first.** Section 1 (or 2, after a one-paragraph hook) is a *primer*: the chapter's core concept in plain words, worked through on a tiny example with 3–5 numbers *before* any machinery or code. A reader who skips everything else should still leave with the idea.
2. **Traceable end to end.** Every chapter has at least one **walkthrough widget** (tagged "Walkthrough"): a step/play/back player that follows one concrete scenario through the chapter's mechanism with the relevant state visible at every step: what moved, what changed, *why that decision was made*, what it cost. Not just a calculator. Part 2 and Part 3 chapters use the **shared scenario** (§2b); Part 1 chapters use the scenario's data at smaller scale.

**Voice recipe per section:** `ask` (the question) → plain explanation derived step by step → a lab where the reader changes something → a `nuance`/`pitfall` callout the guide doesn't give → a quiz. Closing: a short summary. **No exercise section.**

## 2. The course arc: one idea, reused

Chapter 2's unifying idea is **tokens per weight read** (arithmetic intensity ≈ tokens that share one pass over the weights, so decode ≈ 1 and prefill ≈ P), plus the ridge point and the fact that the KV cache is *per sequence* and therefore caps what batching can do. Each later chapter is, at heart, a way to raise tokens-per-weight-read, shrink bytes, or avoid recomputation. Keeping this thread explicit is how the 21 chapters will read as one book.

| Ch | Question it answers | Which Ch 2 idea it extends |
|---|---|---|
| p1c3 GPU | What hardware sits behind the roofline? | ridge point = peak ÷ bandwidth; why tiling raises AI |
| p1c4 KV cache | Exactly how big is the cache and why does it dominate memory? | per-sequence KV caps batching |
| p1c5 Benchmark | How do we measure TTFT/ITL/throughput honestly? | TTFT = prefill; ITL = decode step; knee of the batching curve |
| p2c1 mini-sglang | Where does each Ch 2 concept live in code? | prefill/decode, scheduler, KV pool, sampling |
| p2c2 Request path | Where does TTFT go across processes? | TTFT budget |
| p2c3 Forward pass | What are the shapes/FLOPs inside one pass? | derives the 24·N·d² per layer used in Ch 2 |
| p2c4 KV optimisation | What exactly is saved, and how is it stored/read? | recompute vs cache, per-layer read path |
| p2c5 HTTP/concurrency | How do many clients share one engine? | streaming = perceived TTFT/ITL |
| p2c6 Continuous batching | How do we keep tokens-per-weight-read high? | batching rescues weights, not KV |
| p2c7 Paged KV | How do we stop wasting KV memory? | KV capacity = concurrency |
| p2c8 RadixAttention | How do we skip prefill we already did? | multi-turn/agent prefix reuse |
| p2c9 TP | How do we split one model across GPUs? | weight streaming ÷ TP vs all-reduce cost |
| p2c10 Speculative decoding | How do we get >1 token per weight read in decode? | AI ≈ tokens per read |
| p3c1 Attention backends | How is attention actually executed? | attention is the memory-bound part |
| p3c2 Quantization | How do fewer bytes speed decode? | AI ≈ 2M ÷ bytes-per-weight |
| p3c3 HiCache | What if the KV doesn't fit on the GPU? | restore vs recompute |
| p3c4 DP/EP/PP | How do we scale beyond TP? | KV replication, MoE routing, bubbles |
| p3c5 PD disaggregation | How do we stop prefill hurting decode? | compute-bound vs memory-bound phases |
| p4c1 Cookbook | How do all choices become a launch command? | budget = weights + KV |
| p4c2 Profiling | How do we find the real bottleneck? | Amdahl + roofline at kernel level |

## 2b. The scenario thread: trace the whole system, not just its parts *(owner requirement, 2026-11-30)*

**Requirement (owner's words, condensed):** in the mini-sglang overview I must be able to trace the flow for a scenario where **multiple users send requests at the same time**: how **prefill is batched**, how **decoding is batched and scheduled**, how the **KV cache is managed over a request's whole life**, how it is **reused when the same user sends a follow-up**, **when it is invalidated**, how the **earlier cache is injected into the next inference (prefix cache)**, and **how the scheduler's choice depends on which request has a cache hit**. Every other chapter must also state its fundamentals clearly and let me walk through them visually.

**Approach: one scripted scenario, one deterministic engine, many views.**
1. **Scenario Engine** (`Art.sim.engine`, plain JS, no hidden randomness): a faithful model of mini-sglang's *scheduling and cache logic* (not of GPU time or tensor maths). It steps one scheduler iteration at a time and emits a **trace**. For each step it records: arrivals; the waiting queue; for each candidate the admission verdict **and the reason** (request slot / prefill token budget / KV capacity); the batch (prefill chunks showing `cached_len` vs `extend_len`, or the decode set); the KV pool (every page: free · owned by a running request · locked prefix · cached but unlocked); the radix tree (nodes, ref counts, timestamps); each request's page-table row; and per-request metrics (queue wait, TTFT, ITL, finish).
2. **Flight Recorder** (built in p2c1): the full dashboard over that trace: user lanes, scheduler queue + decision log, batch composition, KV pool grid, radix tree, page-table rows, transport (step / play / back / jump to event) and a "what to notice" caption per step.
3. **Guided tours**: question chips that jump the recorder to the right steps and highlight the right panels: *How is prefill batched? · How is decoding batched? · How does the scheduler choose? · How is KV managed during one request? · What does Alice's follow-up reuse and how is it injected? · When is cache evicted or invalidated? · Who benefits when two users share a prefix?*
4. **Every later chapter is a zoomed view of the same scenario** (same users, same colours, same step numbers), so the reader builds one mental model instead of twenty.

**Mechanics the engine must reproduce.** Verified from the guide's code walkthroughs (Part 2, chapters 4, 6 and 8; mini-sglang commit `9a91cfa…`, which the guide pins). Re-verify against the repository before the engine is frozen.
- *Queue and admission:* `PrefillManager.pending_list` is **arrival order (FCFS)**. Candidates are tried in order and **admission stops at the first one that does not fit** (no skipping ahead, so head-of-line blocking is real). Unfinished chunked requests go back to the **front**.
- *Three separate limits:* a free request-table row; the prefill **token budget** for this step; and **KV capacity**: `estimated_len = (input_len − cached_len) + output_len`, plus `reserved_size` (tokens in flight for running decodes and for requests already added this step), against `available_size = evictable_prefix_tokens + free_pages × page_size`. The capacity check is repeated **after** locking the matched prefix.
- *Step selection:* `prefill batch or decode batch`: prefill is preferred when a batch can be formed, otherwise decode. **Prefill and decode are not mixed in one batch**; continuous batching here means the *membership* changes every step. Decode batches are the running set ordered by uid. Long prompts are **chunked**: a chunk is `min(token_budget, remaining)`; intermediate chunks never sample or enter decode.
- *Matching:* `match_req` matches `input_ids[: input_len − 1]` (**the last prompt token is always recomputed**, because its logits are needed); match length is **rounded down to a multiple of `page_size`** (a partial last page is never shared); matched nodes get a fresh LRU timestamp; a mid-node mismatch **splits** the node (indices split, KV not moved).
- *Locking:* `lock` raises `ref_count` from the matched node up to the root and moves those tokens from *evictable* to *protected*; a locked prefix cannot be evicted.
- *Injection of the cached prefix:* the matched slot indices (`handle.get_matched_indices()`) are copied into the request's **page-table row** for positions `[0, cached_len)`; only the **miss interval** `[cached_len, device_len)` gets newly allocated pages; the model is fed only the `extend_len` new tokens (positions start at `cached_len`); attention **reads** prefix K/V through the page table and `store_kv` **writes** new K/V into the freshly allocated slots.
- *When prefix nodes are inserted:* **after** the forward pass: `cache_req(finished=False)` after prefill (insert, then keep the new handle locked for decode) and `cache_req(finished=True)` at completion (insert the page-aligned part, **free the unaligned tail and any pages another request already inserted**). Decode steps write to the request's own slots and are **not** inserted step by step.
- *Eviction:* `allocate` evicts **leaf** nodes with `ref_count == 0`, oldest timestamp first, only when free pages run short; evicted indices return to the free list; nothing is time-based.
- *Abort:* `AbortBackendMsg` removes the request from the waiting queue or running set and calls the same cleanup as normal completion.
- *Overlap scheduling:* in `normal_loop` the engine call for the new step is issued and the **previous** step's results are then processed (`ongoing_data`, `_process_last_data`), so GPU work and CPU bookkeeping overlap; EOS is detected on the host after the GPU→CPU token copy. **Confirm the exact ordering in the code** (inferred from the guide's excerpt). Shown as a toggle ("overlap on/off") because it changes *when* slots free up, not *what* is scheduled.

**What full SGLang does differently** (guide's comparison; shown in the recorder as clearly-labelled toggles, "not mini-sglang"): prefix-aware policies (`lpm`, `dfs-weight`, `hrrn`, shortest-prefill-first) and prefix-unaware ones (`fcfs`, `lof`, `random`, routing-key), plus an **in-batch prefix check** to avoid recomputing the same prefix twice in one batch. Cache-aware routing across replicas: verify before mentioning.

**The default scenario: "Four users, one system prompt"** (token counts are toy; constants chosen so every teaching moment occurs, tune when building):

| Step | Event | What it demonstrates |
|---|---|---|
| 0 | **Alice T1** `SYS_A(12)+q(6)` and **Bob T1** `SYS_A(12)+q(8)` arrive together | batched prefill; token budget; **same-step duplicate**: Bob's match runs at admission, before Alice's prefix is inserted (insertion happens after the forward pass), so both compute `SYS_A` *(derived from the code order; confirm in M-E)* |
| 1 | **Carol** `SYS_B(10)+q(6)`: different system prompt | miss; a third request slot; admission reasons |
| 2–3 | decode steps for the running set | decode batching; one token per request; finish frees a slot; Bob's finish frees his duplicate pages |
| 4 | **Alice T2** `SYS_A + q_A1 + a_A1 + q_A2`: the follow-up | longest-prefix hit on her own previous prompt **and answer**; which page-aligned part is matched; extend_len; injection into the page table |
| 5 | **Dave** `SYS_A+q(5)` | partial hit (only `SYS_A`); radix split; shared prefix with two branches |
| 6 | **Eve**: long prompt (≈40 tokens), unrelated | **chunked prefill** across steps under the token budget; head-of-line blocking of whoever is behind her |
| 7 | Dave **disconnects** | abort path: resources freed, prefix kept or freed accordingly |
| 8 | pool is full: Eve's pages need room | **eviction** of the oldest unlocked leaf (Carol's branch); locks protect running prefixes |
| 9 | **Alice T3** with one edited token in the system prompt, then with the previous answer **re-tokenised differently** | **invalidation by mismatch**: reuse stops at the first differing token; why a *same-user* follow-up can still miss |

Variants (toggles): cache off (`naive`) vs radix; page size 1/2/4; pool size; token budget; max running requests; overlap on/off; FCFS vs prefix-aware (labelled); contiguous allocator instead of paging (p2c7 view).

**Answer map: the owner's questions → where they are answered**

| Question | First answered (visually) in | Deep dive |
|---|---|---|
| Several users at once: what happens to arrivals? | p2c1 recorder, step 0–1 | p2c5 (HTTP), p2c6 (queue/admission) |
| How is **prefill batched**? | p2c1 tour + `prefill-pack` | p2c6 (budget, ragged mask, chunking), p3c1 (kernel) |
| How is **decoding batched and scheduled**? | p2c1 tour + `decode-batch` | p2c6, p2c3 (shapes), p2c9/p2c10 |
| How does the scheduler **pick** among requests with different cache hits? | p2c1 `policy` toggle (FCFS vs prefix-aware) | p2c6 (admission), p2c8 (what a hit changes) |
| How is the **KV cache managed over one request's life**? | p2c1 `kv-life` | p2c4 (storage, page table), p2c7 (paging) |
| How is it **reused for the same user's next turn**? | p2c1 `follow-up` (step 4) | p2c8 |
| How is the **earlier cache injected** into the new inference? | p2c1 `follow-up` (page-table row, extend_len, positions) | p2c4, p2c8, p3c1 |
| **When is cache evicted or invalidated?** | p2c1 steps 8–9 | p2c8 (eviction, locks), p3c3 (tiers) |

**Engine fidelity and validation (hard requirement):** if the real `RadixPrefixCache` / `PrefillManager` / `CacheManager` classes can be imported on CPU (they may need `torch` but not CUDA), run them on randomised request streams and compare their decisions, tree shape, free-page counts and evictions with the JS engine (differential test, results recorded in the engine's test file). If they cannot, derive expected traces by hand from the code and assert them. Either way the page labels the recorder "a faithful model of mini-sglang's scheduling and cache logic at commit … (not a GPU measurement)", states the page size/pool constants, and lists what is simplified (no real attention maths, durations from the Ch 2 cost model or scheduler steps).

**Questions to verify in code before the engine is frozen:** does `cache_req(finished=True)` insert the *generated* tokens (so a follow-up can hit the previous answer)? Is the last generated token's KV ever cached? Is there any explicit flush/reset path in mini-sglang (SGLang has a cache-flush endpoint; verify)? How does the chat template + tokenizer round trip behave for the previous answer? Is the same-step duplicate exactly as derived (match at admission, insert after forward) and does `insert_prefix` free the duplicate pages at Bob's finish? What is the exact tie-break for decode batch order and for eviction timestamps?

## 3. Process for every chapter (the loop)

1. **Read** the guide chapter and its walkthrough in full (text already downloaded to `/tmp/sglang-build/guide/`; re-fetch with `tools/fetch_guide.py`). For code chapters, read the real files in https://github.com/sgl-project/mini-sglang (and SGLang where the guide compares), via raw URLs; check LICENSE before quoting; excerpts ≤15 lines with path.
2. **Recompute** every number and worked example; list guide gaps/errors (these become nuance callouts). **Write the chapter's fundamentals primer and its scenario trace first** (what the reader must be able to follow, step by step), then derive the sections from them.
3. **Outline** 6–8 sections with `ask` lines; choose widgets so the visual types vary (grids, Gantt/timelines, stacked bars, log plots, step players, diagrams, side-by-side compare).
4. **Build** the module `ch-pXcY.js` (+ `test-pXcY.js`) against the framework; any new shared engine goes in the framework first and gets its own tests.
5. **Test**: `smoke_test.py pXcY` (depth gates, fuzz, quizzes, links, phone width, chapter numbers) green; look at ≥4 screenshots (2 desktop widgets, 1 phone widget, 1 section) and fix.
6. **Regression**: all other chapters fingerprint-identical; Chapter 2's 52-check suite still passes.
7. **Review stop**: I report what changed, what is beyond the guide, what I could not verify, and show screenshots. You read it in the browser and ask for changes. Only then do we move on.
8. **Commit** (only when you say so): one commit per chapter containing the HTML (and the sources if we adopt Decision 1b).

Effort per chapter ≈ one long working session like Chapter 2's. Sizes below: **S** (short guide, depth comes from connecting earlier chapters), **M**, **L** (long guide and/or a new shared engine).

## 4. Decisions needed from you (recommendations first)

**D1. Where do chapter sources live?** **Decided (2026-11-30): keep editing the single HTML**, as Chapter 2 does. Consequences: the page will grow to ≈1.3 MB / ≈10,000 lines, so chapters stay lazily mounted and are edited in place with targeted edits; the build/test tooling still lives in `/tmp/sglang-build/` and is lost on reboot (see D5).
**D2. Remove the legacy template code** once all 21 chapters are articles (≈60 KB of old labs/scenes/player). Recommended yes, as the last step, behind the regression suite.
**D3. Commit cadence:** one commit per chapter (recommended) vs one at the end. Push only when you say so.
**D4. Independent review:** your CLAUDE.md requires an approval pass that is not the author. The reviewer sub-agent is blocked by the same 429; until that is fixed the gates are automated checks + your review. Retry the reviewer after the quota is fixed.
**D5. Persist the toolchain?** With D1 decided, the smoke tests, screenshot tool, authoring brief and downloaded guide text stay in `/tmp`. Recommended: copy `tools/`, `BRIEF.md`, `run_tests.py`, `art-core.js`/`art.css` (as read-only references) into the repo under `tools/sglang-lab/` (uncommitted until you say). Small, and it keeps the test gates reproducible.
**D6. Build order.** Recommended: **build the Scenario Engine milestone (M-E) and p2c1 first**, then p1c3 → p1c4 → p1c5 → p2c2 → … in course order. Reason: the scenario is the spine of the book, the Part 1 trace widgets (p1c4 KV bytes, p1c5 benchmark replay) reuse its data, and you asked for the overview to be the place where everything can be traced. Alternative: strict course order (M-E happens right before p2c1, after p1c5). The reader still sees chapters in course order either way.

## 5. Shared infrastructure (built at first use, then reused; each with its own tests)

| Piece | First needed by | Reused by |
|---|---|---|
| `kit.plot` (log/linear SVG axes, series, markers, tooltips) | p1c3 | p1c5, p2c6, p2c7, p2c10, p3c1–p3c5, p4c2 (the roofline in Ch 2 could migrate) |
| `kit.gantt` (lanes × time bars, markers, legend) | p1c3 | p1c5, p2c2, p2c5, p2c6, p2c10, p3c3, p3c4, p3c5, p4c2 |
| `kit.stepper` (prev/play/next, state panel, optional code panel with highlighted lines) | M-E / p2c1 | p2c4–p2c10, p4c1 |
| `sim.queue` (seeded discrete-event: open/closed loop, service time model) | p1c5 | p2c5, p2c6, p3c5 |
| **`sim.engine`: the Scenario Engine** (deterministic model of mini-sglang's queue, admission, chunked prefill, decode batching, page pool, radix tree with locks/LRU, abort, overlap toggle; emits a step-by-step trace; also contains the variant switches: FCFS vs prefix-aware (labelled), cache off/radix, page size, pool size, contiguous allocator) | **M-E (before p2c1)** | every Part 2 chapter, p3c1, p3c2, p3c3, p3c4, p3c5, p4c1, p4c2, and the Part 1 trace widgets |
| **Flight Recorder** (dashboard over an engine trace: user lanes, queue + decision log, batch composition, pool grid, radix tree, page-table rows, transport, guided tours) | p2c1 | p2c6, p2c7, p2c8 embed it with panels pre-selected; p3c3/p3c5 add tier/pool panels |
| `sim.batch`, `sim.alloc`, `sim.radix` as *stand-alone views* (what-if explorers with their own controls) | p2c6 / p2c7 / p2c8 | thin wrappers over `sim.engine` modules, not separate re-implementations |
| `model.tp` (all-reduce time, compute/comm per layer, KV-head replication) | p2c9 | p3c4 |
| `model.spec` (expected tokens per round, speed-up surface) | p2c10 | p3c5? (no) |
| Tiny-tensor engine (real small matrices for attention/TP/paging equivalence demos) | p2c3 | p2c7, p2c9, p3c1 |

Rule: an engine is introduced when first needed, with unit-style checks (deterministic expected outputs, and for `sim.engine` the differential test against the real mini-sglang classes described in §2b) in its test file, and is then read-only for later chapters. **M-E (Scenario Engine milestone) is its own working session**: read the real scheduler/cache code, write the engine, write the differential or hand-derived traces, freeze the API, *then* build p2c1 on top.

---

## 6. Quality gates & verification (automatic where possible)

- `smoke_test.py <id>`: depth floors; every widget mounts; no NaN/undefined/Infinity after driving every control to min/max/each option/each button; quizzes (wrong → retry, right → locked, varied answer indexes, explanations can contain LaTeX); chapter-map and side-nav links; no placeholder text; safe external links; link to original chapter; **phone width 500px: no horizontal scroll, no overflowing boxes**; plus the chapter's own ≥6 numeric assertions that reproduce the guide. **New gates:** ≥1 widget tagged *Walkthrough* (a stepper with visible state); ≥1 section marked `primer` and placed first or second; every Part 2/3/4 chapter embeds at least one view driven by the shared scenario trace (`Art.sim.engine`) with the same user names/colours; every walkthrough has a caption per step that says *why* (not only *what*); **math gate:** every LaTeX expression renders (no `katex-error`) and no raw `$…$` is left in the prose.
- **Engine tests:** `sim.engine` passes deterministic golden traces for the default scenario (batch composition, `cached_len`/`extend_len`, free pages, evictions at every step) and, if the real classes run on CPU, the randomised differential test.
- Regression: fingerprints of all other chapters unchanged (figure blocks excluded because remote images make the DOM timing-dependent).
- Visual: ≥4 screenshots per chapter inspected (headless screenshots of scrolled pages are blank, so the tool isolates the element).
- Accuracy: every number recomputed; every hardware/framework claim traced to the guide, a datasheet/paper, or the code; anything unverified is hedged or omitted; code excerpts attributed.
- Performance: widgets mount lazily; budget ≈50 KB per chapter module; final page ≈1.2 MB before gzip.
- Accessibility basics: real buttons/selects/labels; state not conveyed by colour alone.
- Human review after every chapter (the real gate).

## 7. Risks and how they are handled

| Risk | Handling |
|---|---|
| Hardware/framework facts drift or are misremembered | Verify against datasheets/papers/code; cite on the page; hedge rather than guess |
| Guide and real code disagree (names, flags, behaviour) | Say so on the page; trust the code at the pinned commit; record the commit/date |
| Page gets heavy | Lazy mount; shared engines; no remote images; single file kept per D1, so watch the size budget and split only if you ask |
| The engine's behaviour drifts from real mini-sglang (or the guide's pinned commit moves) | Differential/golden tests; pin and print the commit on the page; every simplification listed; verify the open questions in §2b before freezing |
| Scenario becomes too big to follow | Default scenario is small (4–5 users, ≈10 steps); tours show only the relevant panels; advanced variants hidden behind toggles |
| A shared-engine change breaks earlier chapters | Engines versioned by tests; full regression every chapter |
| Licence/attribution (course is CC BY-NC-SA 4.0; code repos have their own licences) | Own words; footer already attributes; short attributed excerpts only; check each LICENSE |
| Toy simulations mistaken for measurements | Every simulated widget says "illustrative model" and states its formula |
| Long contexts (token budget) | One chapter per session; checkpoints saved in memory; plan file is the handoff |

---

## 8. Chapter plans

Notation: *ask* = the section's guiding question. Labs are named `<chapter id>-<name>`. "Verify" lists what must be checked before writing. Numbers in "reproduce" come from the guide unless marked (mine).

### p1c3 · Introduction to GPU: **L**
**Source:** 47 KB, 10 tables, 8 figures, no code. A100 PCIe 80GB used as the specimen: board → HBM2e + GPU die → GA100 (8 GPCs, 128 SMs; 108 enabled) → SM; peak table (FP16/BF16 312 TFLOPS, FP64 19.5, TF32 312…); 192 KB L1/shared per SM; execution model (thread/warp/block/grid), memory hierarchy; LLM inference flow on the GPU (prefill vs decode).
**Through-line:** the roofline's two roofs are physical things: ALUs that can do N ops/s and a memory system that can move B bytes/s; everything in the chapter explains why data must be *reused* near the ALUs.
**Fundamentals first:** Why a GPU is a throughput machine: *many ALUs fed by a memory pipe of B bytes/s*, worked on a vector add (2 FLOPs per 12 bytes) before any A100 detail.
**Trace it (Walkthrough widget):** Follow one 128×128 matmul tile HBM → L2 → shared memory → registers → Tensor Core → back, with bytes at each hop and the latency other warps hide; then one decode step as a column of kernels. Data scale from the scenario's batch.
**Sections:** (1) *Why GPUs?* throughput vs latency design, die area split. (2) *What is inside an A100?* drill-down board→SM. (3) *How does a GPU run code?* threads/warps/blocks/grid, SIMT, occupancy, latency hiding. (4) *Where does data live?* registers/shared/L1/L2/HBM/host ladder with bandwidth, latency, capacity. (5) *Why does tiling help?* reuse → arithmetic intensity (ties to "tokens per weight read"). (6) *What does an LLM step look like on a GPU?* per-layer kernel sequence, launch overhead, fusion, CUDA graphs preview. (7) Summary.
**Labs:** `chip-zoom` (clickable board→die→GPC→SM with counts); `warp-sched` (resident warps, memory latency, compute between loads → stall/issue Gantt and utilisation; Little's-law style "warps needed = latency ÷ issue interval"); `mem-ladder` (bandwidth/latency/capacity ladder; "time to stream X bytes" incl. 14 GB weights ≈ 7 ms at ~1.9 TB/s); `tiling` (tile size → bytes per FLOP → AI, bounded by shared-memory capacity, plotted on the Ch 2 roofline via `Art.phys.judge`); `grid-map` (C tiles over 108 SMs → waves and **tail/wave-quantisation** effect); `launch` (CPU launch lane vs GPU lane; kernels per layer, launch µs, kernel µs → GPU idle share; effect of fusion/CUDA graphs); `dtype-peaks` (peak by dtype with **dense vs sparse** toggle → ridge points).
**Beyond the guide:** (a) dense vs sparse: the guide's table lists TF32 at 312 TFLOPS next to BF16 312; NVIDIA's A100 datasheet gives 156 dense / 312 with sparsity for TF32 and 312 dense for BF16 — verify and call out the trap; (b) PCIe 80GB vs SXM variants differ in bandwidth (Chapter 2 used 1.6 TB/s) — reconcile on the page; (c) peak ≠ achievable (typical fractions hedged); (d) wave quantisation; (e) occupancy is a means, not a goal; (f) why decode kernels are tiny and launch-bound.
**Reproduce:** 108 of 128 SMs; 312 TFLOPS BF16; 19.5 TFLOPS FP64; 192 KB per SM L1/shared; weights stream time. (mine) 4096×4096 GEMM with 128×128 tiles = 1,024 tiles ⇒ 9.48 waves ⇒ 10 waves ⇒ ≈94.8% wave efficiency on 108 SMs.
**Verify:** NVIDIA A100 whitepaper/datasheet (SM counts, L2 40 MB, per-SM resources, bandwidths), the guide's footnotes.
**Feeds:** p1c4 (HBM capacity), p3c1 (tiling), p4c2 (launch gaps). **New engines:** `kit.plot`, `kit.gantt`.

### p1c4 · KV Cache: **M**
**Source:** 21 KB, 3 figures. Worked example with a 3-token toy matrix; formula KV bytes = B·T·L·2·n_kv·d_h·s (and Σ-form for unequal lengths); example 2·36·100·8·128·2 = 14,745,600 B ≈ 14.06 MB for one 100-token request (Qwen3-8B-like: 36 layers, 8 KV heads, 128 dims); naive memory usage; multi-request management problems.
**Through-line:** the KV cache is the one memory consumer that grows with *every token of every user*, so it, not compute, decides concurrency.
**Fundamentals first:** What is stored, on a three-token example with real K/V rows, per-token bytes by hand before any formula.
**Trace it (Walkthrough widget):** Follow **Alice's request** from the scenario: bytes allocated, written, appended, locked and freed at each step, with the pool filling and the other users' share beside it.
**Sections:** (1) *Where does the KV cache come from?* tiny numeric attention with explicit K/V rows. (2) *What is stored, exactly?* per layer × K,V × KV heads × head dim × dtype (and what is not: Q, scores, logits). (3) *How big is it?* per-token bytes across MHA/GQA/MQA/MLA and dtypes. (4) *Lifecycle:* prefill writes, decode appends, completion frees. (5) *How many requests fit?* budget = total − weights − activations − workspace. (6) *Why naive management wastes memory:* max-length reservation, internal/external fragmentation (preview of p2c7). (7) Summary.
**Labs:** `rows` (3-token attention with real numbers; add tokens, watch K/V rows append and attention reads); `bytes` (per-token and per-request calculator across model presets and dtypes); `budget` (stacked GPU memory: weights/KV/activations/workspace → max tokens and max concurrent requests at context L); `lifecycle` (a request's KV footprint over time with several requests); `frag` (light allocator demo: static max-length reservation vs actual use, seeded); `variants` (MHA/GQA/MQA/MLA bytes per token side by side, FP8-KV toggle).
**Beyond the guide:** (a) at long context the KV cache of **one** request can exceed the weights: crossover T = weights ÷ bytes-per-token (≈111k tokens for an 8B BF16 model with 144 KiB/token — mine, recompute); (b) 128k context ≈ 18 GiB per request; (c) GQA/MQA/MLA numbers and which choices must be made at training time (links Ch 2); (d) why the KV memory is *reserved up front* by serving engines (static pool), vs "free memory" intuition; (e) KV dtype vs weight dtype are independent knobs.
**Reproduce:** 14.06 MB for T=100; per-token 147,456 B; formula both forms; the guide's scenario proportions (Figure 2).
**Verify:** model configs (model cards), MLA latent size and layer count for DeepSeek-V3 from its paper, SGLang's memory-fraction flag names.
**Division of labour:** p1c4 = what/how big; p2c4 = code & complexity; p2c7 = paging. **Feeds:** p1c5, p2c4, p2c7, p3c2, p3c3.

### p1c5 · Introduction to benchmark: **M**
**Source:** 19.6 KB, 8 figures, 2 tables: purpose of benchmarks, latency metrics (request timeline), throughput, designing a benchmark (target/workload, fixed runtime parameters), interpreting (latency before throughput, pitfalls); constructed TTFT-vs-concurrency example; P99 TTFT 300 ms → 3 s illustration; FP16 vs INT8 can differ >2×.
**Through-line:** a benchmark is a *question with a workload attached*; numbers without the workload, concurrency and percentile are meaningless.
**Fundamentals first:** One request's timeline and the four numbers readable from it (TTFT, ITL, E2E, tokens/s) on a five-token reply, before percentiles or load generators.
**Trace it (Walkthrough widget):** Replay the scenario's requests as a tiny benchmark: request timeline → per-user TTFT/ITL → p50/p95 and throughput; then break it with a closed-loop stall to show what the numbers hide.
**Sections:** (1) *What does a request timeline contain?* queue, prefill, ITLs, finish. (2) *Which latency metrics?* TTFT, ITL/TPOT, E2E and how they relate (E2E = TTFT + (G−1)·ITL). (3) *Which throughput metrics?* output/input/total tokens/s, requests/s, goodput under an SLO. (4) *Why percentiles?* mean vs p50/p95/p99. (5) *How is load generated?* closed-loop concurrency vs open-loop arrival rate, warm-up, length distributions. (6) *How do I read a result?* the concurrency curve, knee, Little's law. (7) *Common pitfalls.* (8) Summary.
**Labs:** `timeline` (editable prompt/queue/prefill/ITL/G → TTFT, E2E, tokens/s); `percentiles` (seeded synthetic latency sample; mean/p50/p95/p99; heavy tail slider); `curve` (closed-loop sweep of concurrency on a simple continuous-batching server model: throughput saturates, TTFT/ITL rise; knee marked; Little's law N = X·R checked); `loadgen` (open vs closed loop; inject a 2 s stall and watch **coordinated omission** hide it in the closed-loop p99); `goodput` (SLO thresholds → fraction of requests meeting both TTFT and ITL); `averages` (mean-of-means vs pooled; why p99 cannot be averaged).
**Beyond the guide:** coordinated omission; Little's law; prefix-cache hits and warm caches invalidate comparisons; dataset length distributions; "GPU utilisation" ≠ useful throughput; streaming vs non-streaming timing; comparing at equal concurrency vs equal SLO.
**Reproduce:** the constructed TTFT example; the 300 ms → 3 s p99 story; the E2E identity.
**Verify:** SGLang's `bench_serving` options (do not invent flags), definition of ITL vs TPOT used by the tool.
**New engine:** `sim.queue`. **Feeds:** p2c5, p2c6, p3c5, p4c1.

### p2c1 · mini-sglang overview: the flagship trace: **XL** (guide 23 KB, 5 code blocks, 4 figures; built on milestone M-E)
**Source:** logical layers (interface / orchestration / execution / state-and-memory); process structure (API server, tokenizer worker, detokenizer worker, scheduler worker, engine); control path vs data path; request state machine (WAITING · PREFILL · DECODE · FINISHED · ABORTED, which the guide calls an educational abstraction, not source-code names); the 8-step single-request example; the source tree at the pinned commit; the shared objects `SamplingParams`, `Req`, `Batch`, `Context` (`cached_len` vs `device_len`, `extend_len = input_len − cached_len`); the Part 2 roadmap.
**Through-line:** an inference engine is the generation loop from Chapter 2 plus the jobs the loop never had: serve many users at once, decide what runs each step, own GPU memory, **reuse earlier work**, stream results. This chapter lets you **watch all of that happen to a concrete set of users** and answer every question in the §2b answer map by pressing play.
**Fundamentals first (sections 1–2):** the single-request loop in four lines, then a three-row table of what changes the moment a second user arrives; a glossary strip that defines request, step, batch, prefill, decode, KV page, prefix, hit *before* they are used. The reader predicts the first step of the scenario on paper before touching the recorder.
**Sections** (each with an `ask`):
1. *What does the generation loop lack?* "If Chapter 2's loop works, why isn't it a server?" Grow the loop one responsibility at a time (accept many requests, schedule, own memory, stream).
2. *Meet the scenario.* "Who asks for what, and when?" Cast, script table (§2b), constants (page size, pool, slots, budget), how to read the recorder, colour legend, "predict, then play".
3. *One request's life.* "What exactly is a request inside the engine?" The state machine plus the `Req` fields updating step by step; Alice alone first; control path vs data path overlaid on the 8-step flow.
4. *Several users at once: how prefill is batched.* "Two prompts arrive together; one after the other, or together?" Token budget, ragged packing, per-request `cached_len`/`extend_len`, block-diagonal causal mask, chunking a long prompt, why prefill batches are compute-bound (Ch 2).
5. *How decoding is batched, and who goes first.* "How do half-finished replies advance together, and when does new work beat running work?" Prefill-first-else-decode, decode batch = running set ordered by uid with one token each, finish → slot reuse, the guide's A/B/C table reproduced from the engine, overlap toggle, why KV capacity (not compute) usually limits the decode batch (Ch 2).
6. *KV memory through a request's whole life.* "Where do a request's K/V rows live, who owns them, when do they go away?" match → lock → reserve → allocate only the miss pages → write → append per decode step → insert on prefill completion and on finish → free the unaligned tail; pool grid with ownership colours; the call names exactly as in the code.
7. *The follow-up turn: how earlier work is reused.* "Alice asks a second question. What is reused, how does it get into the new run, what is still recomputed?" Radix lookup of the new prompt; page-aligned match; the last-token rule; matched slot indices copied into the page-table row; model fed only `extend_len` tokens at positions `cached_len…`; attention reads cached slots, writes new ones; tokens and TTFT saved.
8. *When is cache evicted, or silently useless?* "How long does a cached prefix live, and what makes a follow-up miss?" LRU **leaf** eviction only when free pages run short; locks protect running prefixes; no time-to-live; abort; mismatch cases: an edited system-prompt token, a changed template, the previous answer **re-tokenised differently**, page-alignment tail loss, different model/adapter (verify). Reuse is keyed by **tokens, not users**.
9. *Who gets scheduled when caches differ?* "Dave has a cache hit and Eve does not: does Dave go first?" In mini-sglang: **no**. FCFS, stop at the first request that doesn't fit; a hit only shrinks what that request needs. The same-step duplicate (Bob). Head-of-line blocking behind Eve. Full SGLang's prefix-aware policies as labelled toggles, with what they trade (hit rate vs fairness/starvation).
10. *Processes and files.* "Which process and which file does each step of the recorder belong to?" Layers ↔ processes, repo tour at the pinned commit, recorder panels mapped to components.
11. *The road through Part 2.* "Which chapter zooms into which part of what I just watched?" Problem → chapter map with prerequisites.
12. *Summary.* A short list; no exercises.
**Labs** (all driven by the same engine trace unless noted):
- **`p2c1-scenario`: the Flight Recorder (flagship, tagged Walkthrough):** user lanes; scheduler queue + per-candidate admission verdicts with reasons; batch composition (prefill chunks coloured cached vs computed, or the decode set); KV pool grid (free · running-owned · locked prefix · cached-unlocked); radix tree with ref counts and timestamps; page-table rows; step/play/back/jump-to-event; per-step "what to notice" caption; guided-tour chips for every question in the §2b answer map; variant toggles (cache off, page size, pool size, budget, slots, overlap, FCFS vs prefix-aware).
- `p2c1-loop-grows` (turn responsibilities on and watch the loop diagram grow) · `p2c1-request-life` (Alice alone; state machine + `Req` fields) · `p2c1-prefill-pack` (step 0 packed row, mask, budget bar, chunk boundary) · `p2c1-decode-batch` (running set, token append, finish, slot reuse; A/B/C table) · `p2c1-kv-life` (page lifecycle, call by call) · `p2c1-follow-up` (Alice T2: tree path, page-table row before/after, extend-only compute, tokens/TTFT saved; toggles: page size, re-tokenised answer) · `p2c1-evict` (pressure slider; which leaf goes; lock protection) · `p2c1-policy` (FCFS vs prefix-aware: order, per-user TTFT, hit tokens, starvation) · `p2c1-arch` + `p2c1-repo-tour` (architecture ↔ files ↔ recorder panels) · `p2c1-roadmap`.
**Beyond the guide (each verified before it is stated):** the same-step duplicate and how Bob's duplicate pages are freed at his finish; the last prompt token is always recomputed; page alignment drops a partial last page; admission is conservative because the reserve uses `output_len` (max new tokens); FCFS + break-on-first-failure means head-of-line blocking; a hit reorders nothing; prefix insertion happens **after** the forward pass, decode does not insert step by step; abort shares the completion cleanup path; follow-up reuse depends on identical **token ids**, not on the same user or the same text.
**Verify:** the open questions in §2b; README and source tree at the pinned commit; LICENSE.
**Effort:** M-E ≈ 1–2 working sessions; p2c1 ≈ 1–2 more. **Feeds:** every later chapter. **New:** `kit.stepper`, `sim.engine`, Flight Recorder.

### p2c2 · Inside SGLang: path of a request: **M** (walkthrough 17 KB, 15 code blocks)
**Source:** guide 13 KB + walkthrough: `server/launch.py`, `server/api_server.py`, `tokenizer/server.py`, `scheduler/scheduler.py`, `engine/engine.py`, `engine/sample.py`, `tokenizer/detokenize.py`; why multiple processes (concurrency, multi-GPU, scaling workers, boundaries); mapping to SGLang.
**Through-line:** TTFT is a sum of hand-offs; processes exist so CPU work never blocks the GPU loop.
**Fundamentals first:** A request is data that changes owner: text → token ids → request object → batch row → logits → token → text; what a process boundary costs, on one request.
**Trace it (Walkthrough widget):** **Alice's and Bob's requests** through the process swim-lanes of the scenario: where each spends its TTFT, and how Bob's tokenisation overlaps Alice's prefill.
**Sections:** (1) *Following one request* five hops. (2) *What is on the wire* (ids, request id, sampling params). (3) *Why more than one process?* GIL, overlap, multi-GPU, scaling, debugging boundaries. (4) *Where does TTFT go?* HTTP → tokenize → queue → prefill → first detokenize. (5) *Reading the real code* (excerpts). (6) *Finding it in full SGLang.* (7) Summary.
**Labs:** `swimlane` (step through the hops with payload at each); `overlap` (single-process vs multi-process Gantt: tokenization of request 2 overlaps GPU work of request 1); `ttft-budget` (editable stage times → TTFT, share of each stage); `message-inspector` (fields of each message); `process-map` (what `ps` would show; which process owns what); `abort-path` (client disconnect → abort message → scheduler frees state).
**Beyond the guide:** why ids not strings on the wire; where queueing delay appears and how Ch 5 benchmarks would see it; back-pressure.
**Verify:** every file/function/message name against the repo; where the guide simplifies (it labels excerpts "simplified").
**Feeds:** p2c5, p2c6.

### p2c3 · Forward pass and generation: **L** (guide 22 KB, 9 figures; walkthrough 10 KB: `models/qwen3.py`, `models/utils.py` RopeAttn/GatedMLP, `engine/sample.py`)
**Through-line:** one forward pass is a fixed pipeline of matrix products whose shapes decide cost; derive Chapter 2's `24·N·d²` instead of asserting it.
**Fundamentals first:** What one forward pass computes, on a 3-token toy with 2 heads and numbers checkable by hand (embedding → QKV → mask → softmax → mix → MLP → logits).
**Trace it (Walkthrough widget):** The **actual packed prefill batch of scenario step 0** (positions, block-diagonal mask, which rows' logits are kept) and the **decode batch** of a later step (one row per running request), with tensor shapes and FLOPs for each.
**Sections:** (1) *Tokens → embeddings.* (2) *Positional information (RoPE).* (3) *Attention: Q, K, V, heads, causal mask.* (4) *The transformer block:* pre-norm, gated MLP, residuals. (5) *LM head and logits.* (6) *Structural variants* (GQA, MoE, etc., hedged). (7) *From logits to text:* sampling strategies and the loop. (8) *Prefill, decode, KV in the real code* (ragged batch, last-position gather). (9) Summary.
**Labs:** `shapes` (choose B,T,d,heads,FFN → tensor shapes, params, FLOPs, bytes per op; derives 24·N·d²: 8Nd² attention projections + 16Nd² gated MLP); `attention` (toy Q·K softmax heatmap with causal-mask and temperature toggles, real numbers); `rope` (2-D rotation pairs; numerically shows score depends on relative distance); `sampling` (logits → temperature/top-k/top-p/min-p; surviving mass bars); `block` (residual-stream stepper through a pre-norm block); `ragged` (packed prefill of several requests: gather last position of each; mask); `params` (config → parameter breakdown: embedding/attention/MLP/lm_head; reproduces ~7B).
**Beyond the guide:** the derivation of 24Nd²; why the causal mask makes packing safe; why the LM head is gathered only at last positions; sampling is not part of the model; RoPE's relative-position property.
**Reproduce:** shapes through one decoder layer; the guide's attention/mask figures with numbers.
**Verify:** the real Qwen3 config (heads, kv heads, head_dim, FFN), RopeAttn/GatedMLP code, sampler implementation.
**New engine:** tiny-tensor helper. **Feeds:** p2c4, p3c1, p3c2.

### p2c4 · KV cache optimization: **L** (guide 16 KB, 4 figures; walkthrough 26 KB, 21 code blocks: `kvcache/base.py`, `mha_pool.py`, `scheduler/cache.py`, engine `page_table`, `scheduler/prefill.py`, `attention/fa.py`)
**Through-line:** the cache is a memory layout plus a mapping from logical positions to physical slots; the speed-up is in *which work disappears*.
**Fundamentals first:** Recompute vs remember on the [x₁,x₂]→… example with actual K/V numbers; what is stored and what is not.
**Trace it (Walkthrough widget):** The physical pool and **each request's page-table row** across scenario steps: which slots Alice's prefill writes, which slot each decode step appends, which slots a layer's attention reads (including a cached prefix).
**Sections:** (1) *Repeated work without the cache* ([x₁,x₂]→[x₁,x₂,y₁,y₂] with real numbers). (2) *What the cache stores (and misconceptions).* (3) *Complexity, carefully:* projections vs attention. (4) *Physical storage:* the pool layout. (5) *Position mapping:* `page_table` from logical to physical. (6) *Write, read, reclaim for one request.* (7) *Hooks for reuse* (prefix matching preview). (8) Summary.
**Labs:** `no-cache-trace` (the guide's example with actual K/V matrices); `ops-counter` (projection FLOPs vs attention-score FLOPs per step, with/without cache; log-log slopes 2→1 and 3→2); `misconceptions` (click what is cached); `pool-layout` (layers × K/V × slots × heads × dim picture; compute the offset of any token); `page-table` (logical→physical with free-slot allocator, hover to see the slot); `read-path` (per-layer read from the full buffer, Figure 4-8); `lifecycle-code` (stepper over allocate → write → read → free with real excerpts).
**Beyond the guide:** the "O(n²)→O(n)" headline applies to K/V *projections*; attention scores go from O(n³) total to O(n²), so long-context decode still reads O(n) per step (verify the guide's §4.4–4.5 wording and say so); the write path differs in prefill vs decode.
**Reproduce:** the 2×2, 3×3, 4×4 score-matrix example; complexity table.
**Verify:** all excerpt paths and the pool shape; whether mini-sglang allocates per token slot or per page.
**Feeds:** p2c7, p2c8.

### p2c5 · HTTP and concurrent requests: **M** (guide 16 KB; walkthrough 30 KB, 17 code blocks)
**Through-line:** many clients share one engine, so every message needs an owner (uid) and blocking anywhere stalls everyone.
**Fundamentals first:** What a request and a response actually are on the wire (one example with headers, body, SSE lines) and what *concurrent* means for one event loop.
**Trace it (Walkthrough widget):** The scenario's **concurrent clients**: sockets, uid routing, interleaved SSE chunks, Dave's disconnect and the cleanup it triggers in the scheduler.
**Sections:** (1) *From local program to HTTP service.* (2) *Reading a request and a response.* (3) *Serving many users:* concurrency vs parallelism vs batching. (4) *Keeping requests apart:* uid, shared result channel, per-request mailboxes. (5) *`async` does not remove blocking.* (6) *Streaming with SSE.* (7) *Completion, disconnects, cancellation, slow clients.* (8) Summary.
**Labs:** `http-anatomy` (editable request/response and SSE `data:` lines); `event-loop` (async handler with a blocking call vs an awaited one: lanes show everyone stalling); `mailboxes` (two clients interleaved through one channel; routing by uid; producer/consumer check); `stream-vs-full` (timeline of perceived TTFT/ITL vs total); `cancel` (disconnect → abort message → KV freed; what leaks if not); `backlog` (slow client → unbounded queue vs back-pressure).
**Beyond the guide:** why the event loop is single-threaded and what "blocking" really means; memory growth from slow consumers; error paths the code does not yet handle (the walkthrough lists them).
**Verify:** names (`uid`, abort messages), framework used, SSE format in code.
**Feeds:** p2c6.

### p2c6 · Continuous batching and the scheduler: **L** (guide 30 KB, 8 figures; walkthrough 10 KB: `Scheduler.normal_loop`, `_schedule_next_batch`, `PrefillManager`, `PrefillAdder._try_allocate_one`, `DecodeManager.filter_reqs`)
**Through-line:** re-decide batch membership every step so the weight read is always shared by as many useful tokens as possible, within three hard limits.
**Fundamentals first:** Fixed batching on three requests with a stopwatch: where the waste is, before any scheduler vocabulary.
**Trace it (Walkthrough widget):** **Every scheduler step of the scenario**: waiting queue, the admission test per request with the failing limit named, the prefill-or-decode choice, chunk boundaries, finish and slot reuse; FCFS head-of-line blocking made visible; compare with prefix-aware policies (labelled).
**Sections:** (1) *Why fixed batches waste the GPU.* (2) *Ragged batches:* packing, attention mask, no padding. (3) *Continuous batching:* iteration-level scheduling. (4) *The scheduler's state and loop.* (5) *Admission:* request-count, KV-capacity (with decode headroom), prefill-token limits. (6) *Prefill vs decode priority and chunked prefill.* (7) *Batch size, throughput, waiting time; why equal GPU utilisation can hide different throughput.* (8) *Freeing slots on finish.* (9) Summary.
**Labs:** `batching-gantt` (fixed vs static vs continuous on editable A/B/C or seeded random arrivals; utilisation, mean/p95 latency, throughput); `ragged-pack` (prefill packing and the logical mask, Fig. 2); `admission` (three limits and which one blocks the next request); `chunked-prefill` (one prompt over steps with decode piggy-backing; ITL spikes with/without); `priority` (prefill-first vs decode-first TTFT/ITL trade-off sweep); `throughput-curve` (decode throughput vs batch using Ch 2's KV-capped model); `loop-trace` (stepper over `normal_loop` with real excerpts); `utilisation-trap` (kernel-busy % vs useful tokens/s).
**Beyond the guide:** origin as iteration-level scheduling; head-of-line blocking and starvation; preemption; why the KV limit, not compute, usually caps decode batch size (Ch 2); what "similar utilisation, different throughput" means in numbers.
**Reproduce:** the A/B/C schedule; the five-request example (Fig. 8); admission example (§5.4).
**Verify:** scheduler code at the pinned commit; chunk size defaults.
**Engine:** zoomed views over `sim.engine` (admission/batching modules built in M-E) plus thin what-if explorers (fixed vs static vs continuous, policy sweeps). **Feeds:** p2c7, p3c5.

### p2c7 · Paged KV cache and memory management: **L** (guide 31 KB, 5 figures)
**Through-line:** make KV memory behave like virtual memory: fixed-size blocks, a block table, no contiguity requirement.
**Fundamentals first:** Why memory that cannot be moved wastes space: three requests and a contiguous strip, by hand, before the word *fragmentation*.
**Trace it (Walkthrough widget):** The scenario's **page pool** as arrivals and finishes happen, next to a contiguous allocator receiving the same arrivals: waste, failures, who fits.
**Sections:** (1) *Why contiguous allocation fails.* (2) *Internal and external fragmentation, measured.* (3) *Blocks, block table, logical→physical.* (4) *PagedAttention: reading non-contiguous KV.* (5) *Why it is mathematically identical* (premises). (6) *Choosing the block size.* (7) *Sharing and copy-on-write* (preview of p2c8). (8) Summary.
**Labs:** `alloc-sim` (contiguous reservation vs paged on seeded arrivals/finishes: wasted %, external fragmentation, max concurrent, failed allocations); `block-table` (logical→physical map, hover to trace); `equivalence` (real tiny attention computed contiguous vs gathered blocks with online-softmax merge: max difference printed); `block-size` (sweep: last-block waste vs table size vs kernel efficiency); `refcount` (two requests sharing prefix blocks, copy-on-write on divergence); `capacity` (same GPU budget → how many requests under each scheme).
**Beyond the guide:** virtual-memory analogy and where it breaks; indirection cost; why block size trades three things; the vLLM paper's headline (existing systems waste a large share of KV memory, paging reduces it to a few percent; cite and hedge).
**Reproduce:** Figures 1–5 scenarios with numbers.
**Verify:** PagedAttention paper (Kwon et al.), mini-sglang page size semantics.
**Engine:** the page-pool module of `sim.engine` plus a contiguous-allocator variant for the side-by-side; stand-alone `alloc-sim` explorer. **Feeds:** p2c8, p3c3.

### p2c8 · RadixAttention and prefix caching: **L** (guide 27 KB, 5 figures; walkthrough 31 KB, 20 code blocks)
**Through-line:** many requests start with the same tokens; store KV in a tree keyed by tokens so any shared prefix is computed once.
**Fundamentals first:** A prefix is the first k tokens: why identical prefixes have identical K/V on a two-prompt example, and why one changed token ends reuse.
**Trace it (Walkthrough widget):** The **radix tree growing through the scenario**: Alice+Bob's same-step duplicate, Dave's partial hit and the split, Alice's follow-up hitting her own previous answer, locks, eviction of Carol's branch, and the invalidation cases (edited system prompt; re-tokenised answer).
**Sections:** (1) *From KV cache to prefix cache.* (2) *Why exact-prefix only* (positions and causality). (3) *The radix tree:* nodes, path compression, insert, split, longest-prefix match. (4) *Tree ↔ KV pool* (mapping table vs actual storage). (5) *Lifecycle:* match → lock → allocate → compute suffix → insert → unlock. (6) *Eviction and cancellation.* (7) *Which workloads benefit?* (8) *Compared with real SGLang.* (9) Summary.
**Labs:** `tree-builder` (insert sequences; watch splits, ref counts, matches); `hit-sim` (shared system prompt / multi-turn / few-shot / branching workloads; prefill tokens saved, TTFT effect, hit rate vs cache size); `page-align` (page size and partial-page loss); `lifecycle-stepper` (real code excerpts); `eviction` (LRU vs alternatives under ref-count locks); `mapping-vs-storage` (the distinction in §3 of the walkthrough).
**Beyond the guide:** block-hash caches (vLLM-style) vs radix trees; why reuse stops at the first difference; cache-aware scheduling (longest-prefix-first) hedged to the SGLang paper; cost of locking and cancellation.
**Verify:** `RadixTreeNode`, match/insert/evict code, SGLang's comparison points.
**Engine:** the radix module of `sim.engine`; stand-alone `tree-builder` explorer. **Feeds:** p3c3.

### p2c9 · Multi-process and tensor parallelism: **M** (guide 15 KB, 2 figures; walkthrough 21 KB, 11 code blocks)
**Through-line:** splitting weights across GPUs cuts the bytes each GPU must stream per step, at the price of all-reduces.
**Fundamentals first:** Splitting one matmul across two workers on a 4×4 example: partial results, the sum, what moved.
**Trace it (Walkthrough widget):** One **decode step of the scenario on TP=2**: each rank's weight slice and KV-head slice, the two all-reduces per layer with bytes, what the scheduler broadcasts to the ranks.
**Sections:** (1) *Why more GPUs when the weights fit on one?* (KV capacity, step time). (2) *Column- and row-parallel matmul* (real tiny matrices, partial sums equal the full result). (3) *Communication:* all-reduce cost model. (4) *Sharded weight loading.* (5) *From launch to output:* ranks, process group init, broadcasting requests, gathering output. (6) *What limits scaling.* (7) *Mapping to SGLang.* (8) Summary.
**Labs:** `tp-matmul` (split by columns then rows; all-reduce; equality check); `allreduce` (ring all-reduce time = 2(n−1)/n·bytes ÷ link bandwidth with NVLink vs PCIe presets); `tp-step` (decode step time vs TP degree: weight streaming ÷ TP + 2 all-reduces per layer; diminishing returns; ties to Ch 2); `shard-loader` (which slice of qkv/o/gate-up/down each rank loads); `startup` (stepper: spawn → init NCCL → load → serve); `mem-per-gpu` (32B BF16: 64 GB → per-GPU weights and KV; **KV-head replication when TP > n_kv_heads**).
**Beyond the guide:** why decode feels TP's latency (small messages are latency-bound, not bandwidth-bound); two all-reduces per layer; head divisibility constraints.
**Reproduce:** Qwen2.5-32B ≈ 3.2×10¹⁰ × 2 B ≈ 64 GB; TP=8 data-exchange figure.
**Verify:** NCCL collective cost formulas, layer sharding scheme in the code. **Model:** `model.tp`. **Feeds:** p3c4.

### p2c10 · Speculative decoding: **M** (guide 18 KB, 3 figures; walkthrough 10 KB)
**Through-line:** verifying k+1 tokens costs about one weight read, so if the guesses are right you get several tokens for the price of one.
**Fundamentals first:** Guess-then-check on a four-token toy: why checking k tokens costs one pass.
**Trace it (Walkthrough widget):** **Alice's reply** from the scenario decoded with a draft model: draft k, verify, accept/reject, KV rollback, tokens per target pass at each step.
**Sections:** (1) *The sequential dependency in decode.* (2) *Guess, then verify together.* (3) *Why the target can score k+1 positions at once.* (4) *Greedy verification.* (5) *Sampling-based verification and why it preserves the distribution.* (6) *Where the next round starts; KV boundaries and rollback.* (7) *When does it pay?* (8) Summary.
**Labs:** `round` (draft k tokens, verify, commit accepted prefix + correction; editable first-mismatch); `accept-math` (small-vocab p and q: accept probability min(1,p/q), residual max(0,p−q) renormalised; exact output distribution equals p; seeded empirical check); `speedup` (expected tokens per round = (1−α^{k+1})/(1−α) under i.i.d. acceptance α; cost per round vs draft cost; speed-up surface over k, α, draft cost); `roofline-spec` (k+1 tokens per weight read on the Ch 2 roofline; benefit vanishes when the target pass is compute-bound); `kv-boundary` (rejected tokens' KV rolled back); `code-order` (draft → verify call order from the walkthrough).
**Beyond the guide:** i.i.d. acceptance is an idealisation; batch size interacts with the roofline (spec decoding helps most at small batch); tree/multi-candidate variants only mentioned, hedged.
**Verify:** acceptance rule in the code; the guide's exercises. **Model:** `model.spec`.

### p3c1 · Attention backends: **L** (guide 29 KB, 10 figures)
**Through-line:** attention is where data movement dominates; every backend is a different way to tile it so scores never round-trip through HBM.
**Fundamentals first:** Softmax attention for one query over six keys by hand; the *online* version that handles the keys in two tiles gives the same number.
**Trace it (Walkthrough widget):** The scenario's **step-0 ragged prefill-with-prefix** (extend attention reading cached prefix slots plus new ones) and a **decode step as a gather over each request's page-table row**; which backend path each takes.
**Sections:** (1) *From the formula to a kernel.* (2) *What a backend is responsible for.* (3) *Why several backends:* prefill vs decode shapes, model structures, GPU architectures. (4) *Tiling and online softmax.* (5) *Split-KV for decode.* (6) *The four main backends* (FlashInfer plan/run, Triton, FlashAttention 3 async on Hopper, FlashMLA). (7) *Choosing and validating.* (8) Summary.
**Labs:** `online-softmax` (real numbers; tiles A, B; running max/denominator; equals full softmax; Fig. 5 example); `traffic` (naive S×S materialisation vs fused: bytes and AI); `split-kv` (decode with small batch: SM occupancy with/without splitting KV, waves); `shapes` (Q rows × K columns grids for prefill vs decode); `async-overlap` (Hopper-style overlap timeline, "teaching assumptions" label); `chooser` (hardware × model × workload → candidate backends with reasons; flag names verified); `mla-cache` (MLA vs MHA bytes per token and what FlashMLA must read).
**Beyond the guide:** exactness (not an approximation); numerical differences between backends; why decode attention parallelises along KV, not queries.
**Verify:** SGLang `--attention-backend` values and defaults; FlashAttention/FlashInfer papers for IO claims. **Reuses:** tiny-tensor engine, `kit.gantt`.

### p3c2 · Quantization and low-precision inference: **M** (guide 21 KB, 6 figures, 8 tables)
**Through-line:** fewer bytes per weight raises arithmetic intensity (AI ≈ 2·M ÷ bytes-per-weight) and frees memory for KV; the cost is rounding error, worst with outliers.
**Fundamentals first:** Quantizing eight weights by hand (scale, round, error), with and without an outlier.
**Trace it (Walkthrough widget):** **Re-run the scenario with FP8 weights/KV**: the pool grows, a request that waited is admitted earlier, decode steps get shorter; show the diff against the BF16 run.
**Sections:** (1) *Representing numbers with fewer bits:* formats and ranges. (2) *Scales and rounding.* (3) *How big is a quantized 8B model?* (embeddings/lm_head often stay high-precision). (4) *Why it speeds up decode.* (5) *Why it frees KV capacity.* (6) *The accuracy cost:* outliers; per-tensor vs per-channel vs per-group. (7) *Reading labels and loading models.* (8) Summary.
**Labs:** `formats` (toggle bits of FP32/BF16/FP16/FP8 E4M3/E5M2/INT8/INT4/FP4; value, range, how π rounds); `scale-lab` (symmetric/asymmetric linear quantization of a small weight vector with an outlier; per-tensor vs per-channel vs group error; Fig. 6); `size` (parameter classes × precision → GB; reproduce the guide's Qwen3-8B variants); `speed-model` (predicted decode speed-up from bytes vs the guide's measured table; the gap and why); `kv-capacity` (Qwen3-32B on one H20: freed bytes → tokens/requests); `compute-flow` (W4A16 dequantise-in-kernel vs W8A8 low-precision tensor cores; where the ridge moves).
**Beyond the guide:** weight-only vs weight+activation quantization; why activations are harder (outliers); KV-cache quantization is a separate knob; predicted vs measured speed-up gap.
**Reproduce:** 8B × 0.5 B ≈ 4 GB; AWQ 4.1 GB file size vs memory; the guide's throughput table (1.49×, 1.29×…).
**Verify:** `--quantization` options in SGLang docs; format definitions (OCP FP8). **Feeds:** p3c3.

### p3c3 · Hierarchical caching (HiCache): **M** (guide 18 KB, 5 figures)
**Through-line:** keep cold KV in cheaper tiers and bring it back only when restoring is faster than recomputing.
**Fundamentals first:** Cache tiers as shelves (closer = faster but smaller) and restore-vs-recompute on one 2k-token prefix.
**Trace it (Walkthrough widget):** The scenario with a **CPU tier**: Carol's branch is evicted from the GPU, backed up to L2, and Carol's later request restores it (hit location, transfer time, TTFT vs recompute).
**Sections:** (1) *Why prefix caching alone is not enough.* (2) *L1 GPU, L2 host memory, L3 storage.* (3) *Prefix matching across tiers.* (4) *Lifecycle of a cached document* (first request: compute and keep a copy; second: restore by hit location). (5) *Restore vs recompute.* (6) *Prefetching while queued; layer-wise restore.* (7) *Does my workload fit?* (8) Summary.
**Labs:** `tier-sim` (seeded popularity workload, capacities per tier → hit location mix, evictions/backups); `restore-vs-recompute` (bytes ÷ bandwidth + fixed cost vs prefill time; break-even prefix length; PCIe/NVMe/network presets labelled illustrative); `prefetch` (storage read hidden in queue time, Fig. 4); `layerwise` (transfer layer i+1 while computing layer i; time per layer = max(transfer, compute)); `capacity-planner`; `metrics-checklist`.
**Beyond the guide:** break-even analysis; hit rate vs capacity (Zipf); cache key must include model/dtype/adapter; write-through vs write-back, hedged.
**Verify:** HiCache docs/PR for tier names, flags, defaults. **Reuses:** `sim.engine` (adds an L2/L3 tier panel and a restore lane), `kit.gantt`.

### p3c4 · Scaling out: DP attention, EP, PP: **L** (guide 19 KB, 5 figures)
**Through-line:** each parallelism splits a different thing (weights, requests, experts, layers) and each pays a different tax (all-reduce, replication, all-to-all, bubbles).
**Fundamentals first:** What each parallelism splits (weights, requests, experts, layers) on one 4-GPU picture before any numbers.
**Trace it (Walkthrough widget):** The scenario's requests **distributed under DP attention** (each rank its own KV), an MoE layer's token routing for the step-0 batch, and a 2-stage pipeline with micro-batches.
**Sections:** (1) *Where TP runs out.* (2) *KV can't always be partitioned.* (3) *DP attention.* (4) *MoE and expert parallelism:* dispatch/combine, load balance. (5) *Pipeline parallelism:* stages, bubbles, micro-batch size. (6) *Combining them.* (7) Summary.
**Labs:** `tp-limits` (compute vs communication per layer by TP degree); `kv-replication` (per-GPU KV vs TP when TP > n_kv_heads; Fig. 2); `dp-capacity` (four 1 GB requests, remove 4× replication; Fig. 3); `moe-route` (tokens → top-k experts → GPUs; all-to-all volume; skew → slowest GPU); `pp-gantt` (stages × micro-batches; bubble fraction (p−1)/(m+p−1); in decode each micro-batch re-reads stage weights, so smaller isn't free); `chooser` (TP×DP×EP×PP for a model/GPU count: memory per GPU and communication notes).
**Beyond the guide:** why decode PP bubbles are costlier than training's; expert-load imbalance; communication volume intuition.
**Verify:** DeepSeek-V3 expert counts/top-k from its paper; SGLang flags for DP attention/EP. **Reuses:** `model.tp`, `kit.gantt`.

### p3c5 · Prefill–decode disaggregation: **M** (guide 14 KB, 4 figures; 1 GiB example: 50 ms at 20 GiB/s, 200 ms at 5 GiB/s)
**Through-line:** prefill is compute-bound and bursty, decode is memory-bound and steady; give each its own GPUs so they stop interfering, and pay for moving the KV.
**Fundamentals first:** Why prefill and decode hurt each other on one GPU: one stalled decode stream, by stopwatch.
**Trace it (Walkthrough widget):** The scenario **split across a prefill pool and a decode pool**: P computes and hands KV to D, transfer time per request, what changes in TTFT/ITL versus the single-pool run.
**Sections:** (1) *How prefill hurts decode* (stalls). (2) *Chunked prefill: benefits and limits.* (3) *P and D pools; a request's journey.* (4) *Tuning each side independently.* (5) *What the transfer costs.* (6) *Replicas, memory, and sizing P vs D.* (7) *Which workloads suit it; the published DeepSeek-V3 results (cited).* (8) Summary.
**Labs:** `interference` (Gantt: decode iterations stalled by a long prefill; chunking trade-off); `pd-flow` (P computes KV + first token → transfer → D continues); `transfer` (KV bytes ÷ effective bandwidth; layer-wise overlap; reproduces 50 ms / 200 ms); `pool-sizing` (arrival rate × lengths → P and D GPU counts; utilisation; TTFT/ITL); `hit-on-p` (cache hit on P saves compute but the transfer remains, Fig. 4); `suitability` (workload shape → recommendation).
**Beyond the guide:** queueing intuition for pool sizing; D needs resident KV, P can free after transfer; when chunked prefill is enough.
**Verify:** SGLang PD docs/flags; benchmark numbers quoted exactly from the cited source. **Reuses:** `sim.engine` (two pools and a transfer lane), `sim.queue`.

### p4c1 · Deploying SGLang with the Cookbook: **S** (guide only 7.6 KB, 3 figures, 3 code blocks, so depth must come from connecting Chapters 1–4 and Part 3)
**Through-line:** every flag in a launch command is one of the trade-offs already learned.
**Fundamentals first:** A launch command as a list of decisions, and the three numbers computable before launching (weights, KV-pool tokens, max concurrency).
**Trace it (Walkthrough widget):** **Change flags and re-run the scenario**: pool pages, chunk size, max running requests; see the trace change.
**Sections:** (1) *What the cookbook gives you.* (2) *Anatomy of a launch command:* model path, tensor-parallel size, dtype/quantization, memory fraction, context length, attention backend, host/port, chunked-prefill size, max running requests (each flag verified against SGLang's server-arguments docs). (3) *Will it fit?* memory budget from weights + KV + activations. (4) *Validate the service:* request, logs, GPU memory. (5) *A small benchmark and how to read it* (links p1c5). (6) *When it fails:* decision tree (OOM at load vs at runtime, context too long, port, NCCL). (7) Summary.
**Labs:** `command-builder` (choices → command + one-line why per flag + derived budget); `fit` (reuse p1c4 budget model); `log-reader` (annotated start-up log lines, real sample from docs, labelled with source/version); `troubleshoot` (decision tree); `bench-reader` (interpret a result table; synthetic, labelled); `flag-map` (flag → chapter that explains it).
**Beyond the guide:** how to derive `max tokens in the KV pool` before launching; which flags trade TTFT for ITL.
**Risk:** highest chance of stale facts (flag names/defaults change by release). Pin the SGLang version/date on the page; hedge defaults; link to docs.
**Verify:** `server_args.py` / docs.sglang.ai server arguments; cookbook page.

### p4c2 · Profiling and trace analysis: **M** (guide 12 KB, 4 figures; case study: removing a padding kernel, PR #13587; throughput table across concurrency 1–32)
**Through-line:** a benchmark tells you *that* something is slow; a trace tells you *where*; Amdahl's law tells you whether fixing it matters.
**Fundamentals first:** Reading a timeline (busy vs idle, CPU vs GPU lane) on a ten-kernel toy trace.
**Trace it (Walkthrough widget):** A **synthetic profile of the scenario's decode step** (labelled illustrative) → hypothesis → fix → Amdahl estimate vs the benchmark.
**Sections:** (1) *Benchmark first, trace second.* (2) *What a trace shows:* CPU lane, GPU streams, gaps, kernel names. (3) *Symptom → hypothesis → verification loop.* (4) *Case study: a padding kernel* (before/after traces, the code change). (5) *Back to the benchmark:* why a ~16.7% local gain moves end-to-end only ~1%. (6) *Noise and confidence.* (7) Summary.
**Labs:** `trace-view` (synthetic CPU/GPU lanes, labelled "teaching illustration"; toggle the padding kernel); `amdahl` (local speed-up × fraction → end-to-end gain; reproduces ~1%); `noise` (seeded repeated runs: effect size vs run-to-run noise; the guide's table has ±0.3% entries that are within noise); `hypothesis-loop` (stepper); `kernel-roofline` (kernel FLOPs/bytes → which roof); `decode-waterfall` (Ch 2 numbers: where one decode step's time goes).
**Beyond the guide:** statistical significance of small benchmark deltas; launch-bound gaps and CUDA graphs; GPU idle vs busy distinction.
**Verify:** PR #13587 diff and the guide's table; how to capture traces in SGLang (endpoint/flag names).

---

## 9. Order and checkpoints

**Recommended build order (D6):** **M-E (Scenario Engine) → p2c1 (flagship)** → p1c3 → p1c4 → p1c5 → p2c2 → p2c3 → p2c4 → p2c5 → p2c6 → p2c7 → p2c8 → p2c9 → p2c10 → p3c1 → p3c2 → p3c3 → p3c4 → p3c5 → p4c1 → p4c2. The reader always sees chapters in course order; only the order we *build* them changes. If you prefer strict course order, M-E and p2c1 simply move to after p1c5.

**Checkpoints (you review, then we continue):**
1. After **M-E**: the engine's API and golden traces: do the traces for the default scenario match your mental model of mini-sglang (batches per step, who is admitted, what is cached, what is evicted)?
2. After **p2c1**: the Flight Recorder and tours: this sets the visual language for every later chapter.
3. After p1c5 (end of Part 1), after p2c6 (scheduling), after **p2c8** (the whole cache story), after p2c10 (end of Part 2), after p3c5, then final assembly.

**Final assembly:** full regression on all 21 chapters, optional legacy-code removal (D2), file-size/performance check, the `notes.html` index, a last read-through with you.
**First action once you say go:** D5 (copy the toolchain into the repo, if you want it), then M-E: read the real scheduler/cache code, write the engine and its golden traces, show you the traces.
