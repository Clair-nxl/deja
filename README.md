# déjà

**Your agents' memory, searchable.** One local index over every AI coding-agent session on your machine — Claude Code, Codex, WorkBuddy, Gemini CLI — with a CLI, a web UI, and an MCP server so any agent can recall what another agent did.

[![npm](https://img.shields.io/npm/v/deja-memory?color=a78bfa)](https://www.npmjs.com/package/deja-memory)
[![npm downloads](https://img.shields.io/npm/dm/deja-memory?color=a78bfa)](https://www.npmjs.com/package/deja-memory)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D22.5-3c873a)](https://nodejs.org)
[![dependencies](https://img.shields.io/badge/runtime%20deps-0-success)](#)

![deja search UI](https://raw.githubusercontent.com/Clair-nxl/deja/main/docs/demo-search.png)

## The problem

Every agent keeps its own history in its own format:

- Claude Code → `~/.claude/projects/**/*.jsonl`
- Codex → `~/.codex/sessions/**/rollout-*.jsonl`
- Gemini CLI → `~/.gemini/tmp/*/chats/*.json`
- WorkBuddy → `~/.workbuddy/workbuddy.db`

So you spend 20 minutes explaining a bug to Claude Code, close the terminal, ask Codex the next morning — and it has no idea what "that SSRF fix from yesterday" was. Your context is fragmented across four vendors and none of them can see the others.

**déjà fixes that.** It reads each agent's local store (read-only), normalises it into one SQLite index with full-text search, and gives you three ways in:

| Surface | What you get |
| --- | --- |
| **Web UI** | `deja` → search, browse, read and export sessions at `http://127.0.0.1:4317` |
| **CLI** | `deja search "ssrf"` · `deja export <session>` · `deja index` |
| **MCP server** | `deja mcp` → any MCP client can call `search_sessions`, `get_session`, `list_recent_sessions` |

## Quick start

```bash
npx -y deja-memory
```

That's it — it scans what's on disk, builds `~/.deja/index.db`, and opens the web UI. Zero runtime dependencies, no config file, no account.

Or install globally:

```bash
npm install -g deja-memory
deja
```

Or straight from GitHub (no registry needed):

```bash
npx -y github:Clair-nxl/deja
```

Requires **Node.js ≥ 22.5** (uses the built-in `node:sqlite`; no native modules to compile).

## CLI

```bash
deja                        # refresh index + open the web UI
deja index                  # refresh the index only
deja search "ssrf fix"      # terminal search
deja search "分词" --agent claude --json
deja export claude:c-1      # Markdown to stdout
deja export codex:01a27d --format json --out session.json
deja mcp                    # MCP server over stdio
```

Useful flags: `--home <dir>` (read agent data from another home, handy for tests/demos), `--port <n>` (default `4317`), `--no-open`, `DEJA_HOME=<dir>` (where the index lives, default `~/.deja`).

### Search notes

- Uses **SQLite FTS5 with the `trigram` tokenizer**, so substring search works for English *and* Chinese without a dictionary (`中文分词` matches directly).
- Queries shorter than 3 characters (e.g. `中文`) automatically fall back to `LIKE`.
- Session titles are searchable too, even when the word only appears in the summary.
- Agent-injected noise (`<system-reminder>`, `<environment_context>`, tool definitions) is stripped before indexing.

## Benchmark

`npm run bench` builds a deterministic synthetic corpus (3,000 sessions / 31,446 messages across Claude Code, Codex, Gemini CLI and WorkBuddy, mixed English and Chinese) and measures deja against two baselines on the same SQLite file — a brute-force `LIKE '%term%'` scan and FTS5's default `unicode61` tokenizer — using 40 planted queries (18 English, 22 Chinese). Ground truth is brute-forced; results are in [`bench/RESULTS.md`](bench/RESULTS.md).

Headline numbers (Node 22, warm cache, top-10):

| engine | hit@10 | Chinese hit@10 | P95 on the 30 FTS-eligible queries |
| --- | --- | --- | --- |
| **deja** (trigram + LIKE fallback) | 40/40 | 22/22 | **3.4 ms** |
| `LIKE` scan | 40/40 | 22/22 | 51 ms |
| FTS5 `unicode61` | 18/40 | **0/22** | — (misses the matches) |

The trigram path is ~15× faster at P95 than scanning with `LIKE`, the 2-character Chinese queries fall back to `LIKE` and cost ~30–40 ms at this size, and the default tokenizer finds none of the Chinese queries. Caveats (synthetic corpus, single machine, warm cache) are spelled out in the report.

## MCP: let your agents remember

`deja mcp` speaks MCP over stdio. It exposes three deliberately small tools:

| Tool | Purpose |
| --- | --- |
| `search_sessions` | Query across all agents; returns matching sessions with keys and snippets |
| `get_session` | Read one session as Markdown (truncated with `max_chars`) |
| `list_recent_sessions` | Recent sessions, newest first |

**Claude Code**

```bash
claude mcp add deja -- npx -y deja-memory mcp
```

**Codex** — `~/.codex/config.toml`

```toml
[mcp_servers.deja]
command = "npx"
args = ["-y", "deja-memory", "mcp"]
```

**Any other MCP client**

```json
{
  "mcpServers": {
    "deja": { "command": "npx", "args": ["-y", "deja-memory", "mcp"] }
  }
}
```

Then ask your agent *"what did we decide about the attachment downloader last week?"* — it calls `search_sessions`, finds the Claude Code session, and reads it.

## Supported agents

| Agent | Status | Where déjà reads |
| --- | --- | --- |
| Claude Code | Full transcript | `~/.claude/projects/**/*.jsonl` |
| Codex | Full transcript | `~/.codex/sessions/**/*.jsonl` + `session_index.jsonl` titles |
| Gemini CLI | Full transcript | `~/.gemini/tmp/*/chats/*.json` |
| WorkBuddy | Session index (title, folder, model, time) | `~/.workbuddy/workbuddy.db` |

WorkBuddy currently keeps only session metadata in its local database, so déjà indexes those sessions with an *index only* badge. When transcripts are available locally, the adapter can be extended in a few lines.

Wanted next: Cursor, OpenCode, Windsurf, aider, Continue. See [Contributing](#contributing).

## Web UI

![deja session reader](https://raw.githubusercontent.com/Clair-nxl/deja/main/docs/demo-session.png)

- Dark, keyboard-friendly (`/` focuses search, `Esc` clears or goes back)
- Deep links: `#q=trigram`, `#s=claude:c-demo-1`
- Export any session to Markdown with one click
- Metadata-only sessions are clearly marked, never silently dropped
- Demo data is synthetic (`scripts/make-demo-home.mjs`) so the screenshots contain no personal history

## Privacy

- **100% local.** The server binds to `127.0.0.1` only; there is no telemetry, no analytics, no network calls.
- **Read-only on your agents' data.** déjà never writes to `~/.claude`, `~/.codex`, `~/.gemini` or `~/.workbuddy`.
- **One index file** at `~/.deja/index.db`. Delete it to reset; run `deja index` to rebuild.
- Your transcripts stay on your disk. Search happens in SQLite, not in the cloud.

## How it works

```
adapter.discover()  →  adapter.parse()  →  SQLite (sessions, messages, FTS5 trigram)
                                                   │
                       ┌───────────────────────────┼───────────────────────────┐
                       ▼                           ▼                           ▼
                   CLI (`deja search`)      HTTP API + web UI           MCP stdio server
```

- **Incremental**: files are tracked by `(mtime, size)`; unchanged files are never re-parsed.
- **Fault tolerant**: one malformed line or locked database never aborts a scan.
- **Zero runtime dependencies**: Node's built-in `http`, `sqlite`, `readline` do all the work.
- **Tests**: 19 tests cover adapters, incremental scans, FTS/LIKE search, CJK queries, HTTP API, export and a real MCP child process.

```bash
git clone https://github.com/Clair-nxl/deja && cd deja
npm install
npm test          # builds, then runs node --test
node scripts/make-demo-home.mjs .demo-home
DEJA_HOME=.demo-home/.deja node dist/cli.js --home .demo-home --no-open
```

## 中文简介

**déjà** 把你电脑上多个 AI Agent 的本地会话统一索引起来，用一个本地 SQLite 库做全文搜索：

- 支持 **Claude Code / Codex / Gemini CLI** 的完整对话，以及 **WorkBuddy** 的会话索引（标题、目录、模型、时间）
- 一条命令 `npx -y deja-memory` 打开本地网页：搜索、阅读、导出 Markdown
- `deja mcp` 提供 MCP 服务，让任何一个 Agent 都能“想起”另一个 Agent 做过什么
- 中文查询不需要分词词典：FTS5 trigram 直接做子串匹配，1–2 个字的查询自动回退到 `LIKE`
- 全部本地运行、只读你的 Agent 数据、不联网、无遥测；索引在 `~/.deja/index.db`

配置 MCP（Claude Code）：`claude mcp add deja -- npx -y deja-memory mcp`

## Contributing

The easiest way to help is **adding an adapter**. Each one is a small file in `src/adapters/`:

1. `discover(home, env)` — return the absolute paths of the files to index.
2. `parse(file, ctx)` — return `RawSession[]` (`key`, `agent`, `title`, `cwd`, `model`, timestamps, `messages`).
3. Register it in `src/adapters/index.ts` and add a fixture-based test in `tests/deja.test.mjs`.

Also welcome: bug reports with a sample (redacted) line of the format that broke, UI polish, and docs in other languages.

If déjà saved you some context, a ⭐ helps other people find it.

## License

[MIT](LICENSE)
