# deja retrieval benchmark

Generated: 2026-12-22 · Node v22.23.4 on win32 · AMD Ryzen 7 7435H
Seed: 20261222 · corpus v1 · queries v1 · repeats: 15 (+2 warmups)

## Corpus

Synthetic but shaped like a real developer machine, built by `bench/corpus.mjs`:

- **3,000 sessions / 31,446 messages** across 4 agents
  (claude 1500, codex 750, gemini 500, workbuddy 250; WorkBuddy is metadata-only, like the real adapter)
- raw transcripts: 8.73 MB · SQLite index: 24.77 MB · index build: 11416 ms
- messages are mixed English / Chinese; each of the 40 queries (18 English, 22 Chinese) is planted in
  exactly one session, and filler text is validated to contain none of the query terms

**Ground truth** is brute-forced over every message and session title: a session is relevant when every
query term appears as a (case-insensitive) substring. All 40 queries resolve to exactly one session.

## Engines

| engine | what it does |
| --- | --- |
| **deja** | FTS5 `trigram` index + `bm25` when every term is ≥ 3 chars; falls back to `LIKE '%term%'` when any term is shorter (e.g. 2-character Chinese words); session titles always matched via `LIKE` |
| **like-scan** | `LIKE '%term%' AND ...` over every message, `GROUP BY` session, newest first — the naïve SQL/grep port |
| **fts-unicode61** | the same messages indexed with FTS5's default `unicode61` tokenizer (the obvious first attempt), `bm25` order |

All three read the same SQLite file. Top 10 session keys per query.

## Overall results

| engine | hit@1 | hit@3 | hit@10 | MRR | P50 (ms) | P95 (ms) |
| --- | --- | --- | --- | --- | --- | --- |
| **deja** | 100.0% | 100.0% | 100.0% | 1.000 | 2.16 | 35.55 |
| **like-scan** | 100.0% | 100.0% | 100.0% | 1.000 | 36.84 | 50.62 |
| **fts-unicode61** | 45.0% | 45.0% | 45.0% | 0.450 | 0.05 | 0.13 |

## Hit@10 by query language

| engine | English (18) | Chinese (22) |
| --- | --- | --- |
| **deja** | 100.0% (18/18) | 100.0% (22/22) |
| **like-scan** | 100.0% (18/18) | 100.0% (22/22) |
| **fts-unicode61** | 100.0% (18/18) | 0.0% (0/22) |

## Where the latency goes (P95, pooled per query)

| path | queries | P50 (ms) | P95 (ms) |
| --- | --- | --- | --- |
| deja · FTS5 trigram path | 30 | 1.86 | 3.38 |
| deja · LIKE fallback path (short terms) | 10 | 31.66 | 41.10 |
| like-scan (all 40 queries) | 40 | 36.84 | 50.62 |
| like-scan (same 30 FTS-eligible queries) | 30 | 37.15 | 50.99 |
| fts-unicode61 (all 40 queries) | 40 | 0.05 | 0.13 |

## What the numbers say

1. **Recall: deja matches the brute-force LIKE baseline** — hit@10 100.0% vs 100.0% (both 40/40). Nothing is lost by moving to the trigram index, including the 10 short-term queries that take the LIKE fallback.
2. **The default tokenizer is the trap**: `unicode61` gets 100.0% of English queries but only 0.0% of Chinese ones (0/22) — it treats a run of CJK characters as a single token, so a 2–4 character query never matches. Across all 40 queries that is 45.0%.
3. **Speed**: on the 30 FTS-eligible queries deja answers at P95 3.38 ms vs 50.99 ms for the LIKE scan on the same queries — about 15.1× faster at the tail (P50 1.86 vs 37.15 ms).
4. **Short queries pay the fallback price**: the 10 queries with a term shorter than 3 characters fall back to LIKE inside deja and land at P95 41.10 ms (P50 31.66 ms), in the same range as the LIKE baseline. That is the expected trade-off: at this corpus size it is tens of milliseconds and stays interactive, but it is the part that will need a smarter approach once an archive gets much larger. It is also why deja's *overall* P95 (35.55 ms) sits well above its FTS-path P95 — the average is pulled up by those 10 short queries.
5. **Method caveats**: this is a synthetic corpus with planted queries, not real usage; latency is single-process, warm-cache wall clock and should be read as relative numbers on this machine, not absolute SLAs. The `fts-unicode61` latency looks tiny partly because it misses almost every Chinese query and therefore does less work — read its row together with the hit-rate columns. The corpus and query set are checked in so anyone can rerun `npm run bench` and get the same table.

## Reproduce

```bash
npm run bench
```

Raw per-query output: `bench/results.json`. The generated corpus is cached by content fingerprint under `bench/.tmp/` (git-ignored) and reused on reruns; the throwaway index is rebuilt each run.
