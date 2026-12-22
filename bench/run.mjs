#!/usr/bin/env node
// Retrieval benchmark for deja.
//
//   npm run bench                 # build + benchmark (writes bench/RESULTS.md)
//   node bench/run.mjs --repeats 25
//
// Generates a deterministic synthetic corpus (bench/corpus.mjs), indexes it
// with deja's real scan() code path, then measures three retrieval engines on
// the same 40 queries and the same SQLite file:
//
//   1. deja          FTS5 trigram (>= 3 chars) with LIKE fallback, titles via LIKE
//   2. like-scan     message text LIKE '%term%' AND ..., grouped by session
//   3. fts-unicode61 FTS5 default unicode61 tokenizer — the "obvious first try"
//
// Hit rates are checked against brute-force ground truth (all terms present as
// substrings in one message or the session title). Latency is wall-clock,
// in-process, after warmups, so SQLite pages are hot.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { openDb } from '../dist/core/db.js';
import { scan } from '../dist/core/scan.js';
import { searchSessions } from '../dist/core/query.js';
import { CORPUS_VERSION, generateCorpus, matchesQuery, queryTerms, SEED, SHAPE } from './corpus.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
};
const REPEATS = Number(argValue('--repeats', '15'));
const WARMUPS = Number(argValue('--warmups', '2'));
const LIMIT = 10;

const tmp = path.join(here, '.tmp');
fs.mkdirSync(tmp, { recursive: true });

// ---------------------------------------------------------------- load queries
const queries = JSON.parse(fs.readFileSync(path.join(here, 'queries.json'), 'utf8')).queries;

// ---------------------------------------------------------------- corpus + index
// The corpus is a pure function of (seed, corpus version, queries), so it is
// cached under a fingerprint directory: reruns reuse the files and only the
// throwaway index is rebuilt.
const fingerprint = crypto
  .createHash('sha1')
  .update(JSON.stringify({ seed: SEED, version: CORPUS_VERSION, queries: queries.map((q) => [q.id, q.query, q.sentence]) }))
  .digest('hex')
  .slice(0, 8);
const homeDir = path.join(tmp, `corpus-${fingerprint}`);
const metaPath = path.join(homeDir, '.corpus-meta.json');
let corpus;
if (fs.existsSync(metaPath)) {
  corpus = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const expected = new Map(corpus.queries.map((q) => [q.id, q.expectedKey]));
  for (const q of queries) q.expectedKey = expected.get(q.id);
} else {
  corpus = generateCorpus(homeDir, queries);
  fs.writeFileSync(
    metaPath,
    JSON.stringify({
      ...corpus,
      queries: queries.map((q) => ({ id: q.id, lang: q.lang, category: q.category, query: q.query, expectedKey: q.expectedKey })),
    }),
    'utf8',
  );
}

const indexPath = path.join(tmp, 'index.db');
for (const suffix of ['', '-wal', '-shm']) {
  try {
    fs.unlinkSync(indexPath + suffix);
  } catch {
    /* not there */
  }
}

const db = openDb({ file: indexPath });
const indexStart = process.hrtime.bigint();
const report = scan({ db, home: homeDir, env: {} });
const indexMs = Number(process.hrtime.bigint() - indexStart) / 1e6;
const pageCount = db.prepare('PRAGMA page_count').get().page_count;
const pageSize = db.prepare('PRAGMA page_size').get().page_size;
const indexBytes = pageCount * pageSize;

// ---------------------------------------------------------------- ground truth
const allMessages = db.prepare('SELECT session_key, text FROM messages').all();
const allTitles = db.prepare('SELECT key, title FROM sessions').all();
const truth = new Map();
for (const q of queries) {
  const relevant = new Set();
  for (const row of allMessages) if (matchesQuery(row.text, q.query)) relevant.add(row.session_key);
  for (const row of allTitles) if (matchesQuery(row.title, q.query)) relevant.add(row.key);
  truth.set(q.id, relevant);
  if (relevant.size !== 1 || !relevant.has(q.expectedKey)) {
    throw new Error(
      `ground truth for ${q.id} "${q.query}" is not unique: ${relevant.size} sessions (expected ${q.expectedKey})`,
    );
  }
}

// ---------------------------------------------------------------- engines
const dejaPaths = new Map(
  queries.map((q) => {
    const terms = queryTerms(q.query);
    const fts = terms.every((t) => [...t].length >= 3);
    return [q.id, fts ? 'fts' : 'like'];
  }),
);

function likePattern(term) {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

// Engine 2: plain LIKE scan over every message.
const likeStmts = new Map();
for (const q of queries) {
  const terms = queryTerms(q.query);
  const where = terms.map(() => `m.text LIKE ? ESCAPE '\\'`).join(' AND ');
  const stmt = db.prepare(
    `SELECT m.session_key AS key
     FROM messages m JOIN sessions s ON s.key = m.session_key
     WHERE ${where}
     GROUP BY m.session_key
     ORDER BY COALESCE(MAX(s.updated_at), 0) DESC
     LIMIT ?`,
  );
  likeStmts.set(q.id, { stmt, params: [...terms.map(likePattern), LIMIT] });
}

// Engine 3: FTS5 with the default unicode61 tokenizer.
db.exec(`CREATE VIRTUAL TABLE bench_fts_unicode61 USING fts5(text, session_key UNINDEXED, tokenize = 'unicode61')`);
db.exec(`INSERT INTO bench_fts_unicode61(text, session_key) SELECT text, session_key FROM messages`);
const uniStmt = db.prepare(
  `SELECT session_key AS key FROM bench_fts_unicode61 WHERE bench_fts_unicode61 MATCH ? ORDER BY bm25(bench_fts_unicode61) LIMIT 200`,
);

const engines = {
  deja: (q) => searchSessions(db, q.query, { limit: LIMIT }).map((row) => row.key),
  'like-scan': (q) => {
    const { stmt, params } = likeStmts.get(q.id);
    return stmt.all(...params).map((row) => row.key);
  },
  'fts-unicode61': (q) => {
    const terms = queryTerms(q.query);
    const match = terms.map((term) => `"${term.replace(/"/g, '""')}"`).join(' AND ');
    try {
      const rows = uniStmt.all(match);
      const seen = [];
      for (const row of rows) {
        if (!seen.includes(row.key)) seen.push(row.key);
        if (seen.length >= LIMIT) break;
      }
      return seen;
    } catch {
      return [];
    }
  },
};

// ---------------------------------------------------------------- run
const engineIds = Object.keys(engines);
const results = [];
for (const engineId of engineIds) {
  const fn = engines[engineId];
  for (const q of queries) {
    let keys = fn(q); // warm + capture
    for (let w = 0; w < WARMUPS; w += 1) fn(q);
    const samples = [];
    for (let r = 0; r < REPEATS; r += 1) {
      const t0 = process.hrtime.bigint();
      fn(q);
      samples.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    const rank = keys.indexOf(q.expectedKey) + 1; // 0 = miss
    results.push({ engine: engineId, id: q.id, lang: q.lang, category: q.category, path: dejaPaths.get(q.id), rank, samples });
  }
}

// ---------------------------------------------------------------- summarize
const pct = (sorted, p) => {
  if (sorted.length === 0) return NaN;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
};

function summarize(engineId, filter = () => true) {
  const rows = results.filter((r) => r.engine === engineId && filter(r));
  const n = rows.length;
  const hitAt = (k) => rows.filter((r) => r.rank >= 1 && r.rank <= k).length / n;
  const mrr = rows.reduce((sum, r) => sum + (r.rank >= 1 ? 1 / r.rank : 0), 0) / n;
  const samples = rows.flatMap((r) => r.samples).sort((a, b) => a - b);
  const total = samples.reduce((a, b) => a + b, 0);
  return {
    n,
    hit1: hitAt(1),
    hit3: hitAt(3),
    hit10: hitAt(10),
    mrr,
    p50: pct(samples, 0.5),
    p95: pct(samples, 0.95),
    mean: total / samples.length,
  };
}

const fmtPct = (x) => `${(x * 100).toFixed(1)}%`;
const fmtMs = (x) => (Number.isFinite(x) ? x.toFixed(2) : '—');
const table = (header, rows) => {
  const lines = [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`];
  for (const row of rows) lines.push(`| ${row.join(' | ')} |`);
  return lines.join('\n');
};

const overall = engineIds.map((id) => ({ id, s: summarize(id) }));
const byLang = engineIds.map((id) => ({
  id,
  en: summarize(id, (r) => r.lang === 'en'),
  zh: summarize(id, (r) => r.lang === 'zh'),
}));
const dejaFts = summarize('deja', (r) => r.path === 'fts');
const likeFts = summarize('like-scan', (r) => r.path === 'fts');
const dejaLike = summarize('deja', (r) => r.path === 'like');
const dejaFtsCount = results.filter((r) => r.engine === 'deja' && r.path === 'fts').length;
const dejaLikeCount = results.filter((r) => r.engine === 'deja' && r.path === 'like').length;

const dejaOverall = overall.find((o) => o.id === 'deja').s;
const likeOverall = overall.find((o) => o.id === 'like-scan').s;
const uniOverall = overall.find((o) => o.id === 'fts-unicode61').s;
const uniZh = byLang.find((o) => o.id === 'fts-unicode61').zh;
const uniEn = byLang.find((o) => o.id === 'fts-unicode61').en;
const speedupLike = likeFts.p95 / dejaFts.p95;

// ---------------------------------------------------------------- report
const stamp = new Date().toISOString().slice(0, 10);
const cpu = os.cpus()[0]?.model || 'unknown CPU';
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)} MB`;

const md = `# deja retrieval benchmark

Generated: ${stamp} · Node ${process.version} on ${process.platform} · ${cpu}
Seed: ${SEED} · corpus v${corpus.version} · queries v1 · repeats: ${REPEATS} (+${WARMUPS} warmups)

## Corpus

Synthetic but shaped like a real developer machine, built by \`bench/corpus.mjs\`:

- **${corpus.sessions.toLocaleString('en-US')} sessions / ${corpus.messages.toLocaleString('en-US')} messages** across 4 agents
  (${Object.entries(corpus.byAgent)
    .map(([a, v]) => `${a} ${v.sessions}`)
    .join(', ')}; WorkBuddy is metadata-only, like the real adapter)
- raw transcripts: ${mb(corpus.bytes)} · SQLite index: ${mb(indexBytes)} · index build: ${indexMs.toFixed(0)} ms
- messages are mixed English / Chinese; each of the 40 queries (18 English, 22 Chinese) is planted in
  exactly one session, and filler text is validated to contain none of the query terms

**Ground truth** is brute-forced over every message and session title: a session is relevant when every
query term appears as a (case-insensitive) substring. All 40 queries resolve to exactly one session.

## Engines

| engine | what it does |
| --- | --- |
| **deja** | FTS5 \`trigram\` index + \`bm25\` when every term is ≥ 3 chars; falls back to \`LIKE '%term%'\` when any term is shorter (e.g. 2-character Chinese words); session titles always matched via \`LIKE\` |
| **like-scan** | \`LIKE '%term%' AND ...\` over every message, \`GROUP BY\` session, newest first — the naïve SQL/grep port |
| **fts-unicode61** | the same messages indexed with FTS5's default \`unicode61\` tokenizer (the obvious first attempt), \`bm25\` order |

All three read the same SQLite file. Top ${LIMIT} session keys per query.

## Overall results

${table(
  ['engine', 'hit@1', 'hit@3', 'hit@10', 'MRR', 'P50 (ms)', 'P95 (ms)'],
  overall.map(({ id, s }) => [
    `**${id}**`,
    fmtPct(s.hit1),
    fmtPct(s.hit3),
    fmtPct(s.hit10),
    s.mrr.toFixed(3),
    fmtMs(s.p50),
    fmtMs(s.p95),
  ]),
)}

## Hit@10 by query language

${table(
  ['engine', 'English (18)', 'Chinese (22)'],
  byLang.map(({ id, en, zh }) => [`**${id}**`, `${fmtPct(en.hit10)} (${Math.round(en.hit10 * en.n)}/${en.n})`, `${fmtPct(zh.hit10)} (${Math.round(zh.hit10 * zh.n)}/${zh.n})`]),
)}

## Where the latency goes (P95, pooled per query)

${table(
  ['path', 'queries', 'P50 (ms)', 'P95 (ms)'],
  [
    [`deja · FTS5 trigram path`, String(dejaFtsCount), fmtMs(dejaFts.p50), fmtMs(dejaFts.p95)],
    [`deja · LIKE fallback path (short terms)`, String(dejaLikeCount), fmtMs(dejaLike.p50), fmtMs(dejaLike.p95)],
    [`like-scan (all 40 queries)`, String(likeOverall.n), fmtMs(likeOverall.p50), fmtMs(likeOverall.p95)],
    [`like-scan (same 30 FTS-eligible queries)`, String(likeFts.n), fmtMs(likeFts.p50), fmtMs(likeFts.p95)],
    [`fts-unicode61 (all 40 queries)`, String(uniOverall.n), fmtMs(uniOverall.p50), fmtMs(uniOverall.p95)],
  ],
)}

## What the numbers say

1. **Recall: deja matches the brute-force LIKE baseline** — hit@10 ${fmtPct(dejaOverall.hit10)} vs ${fmtPct(likeOverall.hit10)} (both ${Math.round(dejaOverall.hit10 * dejaOverall.n)}/${dejaOverall.n}). Nothing is lost by moving to the trigram index, including the ${dejaLikeCount} short-term queries that take the LIKE fallback.
2. **The default tokenizer is the trap**: \`unicode61\` gets ${fmtPct(uniEn.hit10)} of English queries but only ${fmtPct(uniZh.hit10)} of Chinese ones (${Math.round(uniZh.hit10 * uniZh.n)}/${uniZh.n}) — it treats a run of CJK characters as a single token, so a 2–4 character query never matches. Across all 40 queries that is ${fmtPct(uniOverall.hit10)}.
3. **Speed**: on the ${dejaFtsCount} FTS-eligible queries deja answers at P95 ${fmtMs(dejaFts.p95)} ms vs ${fmtMs(likeFts.p95)} ms for the LIKE scan on the same queries — about ${speedupLike.toFixed(1)}× faster at the tail (P50 ${fmtMs(dejaFts.p50)} vs ${fmtMs(likeFts.p50)} ms).
4. **Short queries pay the fallback price**: the ${dejaLikeCount} queries with a term shorter than 3 characters fall back to LIKE inside deja and land at P95 ${fmtMs(dejaLike.p95)} ms (P50 ${fmtMs(dejaLike.p50)} ms), in the same range as the LIKE baseline. That is the expected trade-off: at this corpus size it is tens of milliseconds and stays interactive, but it is the part that will need a smarter approach once an archive gets much larger. It is also why deja's *overall* P95 (${fmtMs(dejaOverall.p95)} ms) sits well above its FTS-path P95 — the average is pulled up by those ${dejaLikeCount} short queries.
5. **Method caveats**: this is a synthetic corpus with planted queries, not real usage; latency is single-process, warm-cache wall clock and should be read as relative numbers on this machine, not absolute SLAs. The \`fts-unicode61\` latency looks tiny partly because it misses almost every Chinese query and therefore does less work — read its row together with the hit-rate columns. The corpus and query set are checked in so anyone can rerun \`npm run bench\` and get the same table.

## Reproduce

\`\`\`bash
npm run bench
\`\`\`

Raw per-query output: \`bench/results.json\`. The generated corpus is cached by content fingerprint under \`bench/.tmp/\` (git-ignored) and reused on reruns; the throwaway index is rebuilt each run.
`;

const jsonOut = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  cpu,
  seed: SEED,
  corpus: {
    version: corpus.version,
    sessions: corpus.sessions,
    messages: corpus.messages,
    bytes: corpus.bytes,
    byAgent: corpus.byAgent,
    indexBytes,
    indexMs,
  },
  config: { limit: LIMIT, repeats: REPEATS, warmups: WARMUPS },
  summary: {
    overall: Object.fromEntries(overall.map(({ id, s }) => [id, s])),
    byLang: Object.fromEntries(byLang.map(({ id, en, zh }) => [id, { en, zh }])),
    dejaPaths: { fts: dejaFts, like: dejaLike, ftsQueries: dejaFtsCount, likeQueries: dejaLikeCount },
    likeScanOnFtsQueries: likeFts,
  },
  perQuery: results.map((r) => ({
    engine: r.engine,
    id: r.id,
    lang: r.lang,
    path: r.path,
    rank: r.rank || null,
    p50: pct([...r.samples].sort((a, b) => a - b), 0.5),
    p95: pct([...r.samples].sort((a, b) => a - b), 0.95),
  })),
};

fs.writeFileSync(path.join(here, 'RESULTS.md'), md, 'utf8');
fs.writeFileSync(path.join(here, 'results.json'), JSON.stringify(jsonOut, null, 2) + '\n', 'utf8');

// ---------------------------------------------------------------- console
console.log(`corpus: ${corpus.sessions} sessions / ${corpus.messages} messages, index ${mb(indexBytes)} built in ${indexMs.toFixed(0)} ms`);
console.log('');
for (const { id, s } of overall) {
  console.log(
    `${id.padEnd(14)} hit@1 ${fmtPct(s.hit1).padStart(6)}  hit@3 ${fmtPct(s.hit3).padStart(6)}  hit@10 ${fmtPct(s.hit10).padStart(6)}  MRR ${s.mrr.toFixed(3)}  P50 ${fmtMs(s.p50).padStart(6)} ms  P95 ${fmtMs(s.p95).padStart(6)} ms`,
  );
}
console.log('');
console.log(`deja fts path (${dejaFtsCount} q): P50 ${fmtMs(dejaFts.p50)} ms, P95 ${fmtMs(dejaFts.p95)} ms`);
console.log(`deja like path (${dejaLikeCount} q): P50 ${fmtMs(dejaLike.p50)} ms, P95 ${fmtMs(dejaLike.p95)} ms`);
console.log(`like-scan on same ${dejaFtsCount} q: P50 ${fmtMs(likeFts.p50)} ms, P95 ${fmtMs(likeFts.p95)} ms`);
console.log(`wrote bench/RESULTS.md and bench/results.json`);

db.close();
for (const suffix of ['', '-wal', '-shm']) {
  try {
    fs.unlinkSync(indexPath + suffix);
  } catch {
    /* best effort */
  }
}
