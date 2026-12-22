#!/usr/bin/env node
// Builds a throwaway home directory full of realistic agent sessions, so you
// can preview the UI without touching your real history:
//
//   node scripts/make-demo-home.mjs .demo-home
//   DEJA_HOME=.demo-home/.deja node dist/cli.js --home .demo-home --no-open
//
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const out = path.resolve(process.argv[2] || '.demo-home');
fs.rmSync(out, { recursive: true, force: true });

function write(rel, content) {
  const file = path.join(out, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}
const jsonl = (rows) => rows.map((row) => JSON.stringify(row)).join('\n') + '\n';

// ---------------------------------------------------------------- Claude Code
const c1 = [
  { type: 'summary', summary: 'Fix SSRF in the QQ attachment downloader', leafUuid: 'u1' },
  {
    type: 'user',
    sessionId: 'c-demo-1',
    cwd: 'C:/work/langbot',
    timestamp: '2026-12-18T10:02:00.000Z',
    message: {
      role: 'user',
      content:
        'QQ Official sends attachment URLs straight from inbound events. Right now get_qq_official_image_base64 fetches whatever it gets. Can we lock it down?\n<system-reminder>Keep the public API unchanged.</system-reminder>',
    },
  },
  {
    type: 'assistant',
    sessionId: 'c-demo-1',
    cwd: 'C:/work/langbot',
    timestamp: '2026-12-18T10:02:25.000Z',
    message: {
      role: 'assistant',
      model: 'claude-sonnet-4-5',
      content: [
        {
          type: 'text',
          text: 'The fix is to validate every hop: scheme, public address, and re-check what the connector actually resolves. I will add a guard helper in outbound_url.py and a PublicResolver so a name cannot flip to 127.0.0.1 between check and connect.',
        },
        { type: 'tool_use', name: 'Read', input: { file_path: 'src/langbot/pkg/utils/image.py' } },
      ],
    },
  },
  {
    type: 'user',
    sessionId: 'c-demo-1',
    cwd: 'C:/work/langbot',
    timestamp: '2026-12-18T10:02:26.000Z',
    message: {
      role: 'user',
      content: [{ type: 'tool_result', content: 'async def get_qq_official_image_base64(pic_url, content_type):\n    async with session.get(pic_url) as response: ...' }],
    },
  },
  {
    type: 'assistant',
    sessionId: 'c-demo-1',
    cwd: 'C:/work/langbot',
    timestamp: '2026-12-18T10:09:12.000Z',
    message: {
      role: 'assistant',
      model: 'claude-sonnet-4-5',
      content: [
        {
          type: 'text',
          text: 'Done. Every redirect hop is validated, private and metadata ranges are refused, and 13 guard tests pass. Legacy plain-http QQ links keep working because the risk is the destination, not the scheme.',
        },
      ],
    },
  },
];

const c2 = [
  {
    type: 'user',
    sessionId: 'c-demo-2',
    cwd: 'C:/work/deja',
    timestamp: '2026-12-20T14:21:00.000Z',
    message: { role: 'user', content: 'FTS5 unicode61 treats 中文分词 as one giant token, so deja search misses Chinese queries. How do I make CJK search actually work?' },
  },
  {
    type: 'assistant',
    sessionId: 'c-demo-2',
    cwd: 'C:/work/deja',
    timestamp: '2026-12-20T14:21:40.000Z',
    message: {
      role: 'assistant',
      model: 'claude-sonnet-4-5',
      content: [
        {
          type: 'text',
          text: 'Use the trigram tokenizer. It indexes every 3-character window, so substring matching works for CJK without a dictionary. One catch: queries shorter than 3 characters cannot match a trigram, so fall back to LIKE for those.',
        },
        { type: 'tool_use', name: 'Bash', input: { command: "node -e \"const {DatabaseSync}=require('node:sqlite'); const d=new DatabaseSync(':memory:'); d.exec(\\\"create virtual table t using fts5(x, tokenize='trigram')\\\")\"" } },
      ],
    },
  },
  {
    type: 'user',
    sessionId: 'c-demo-2',
    cwd: 'C:/work/deja',
    timestamp: '2026-12-20T14:21:44.000Z',
    message: { role: 'user', content: [{ type: 'tool_result', content: 'ok (no errors)' }] },
  },
  {
    type: 'assistant',
    sessionId: 'c-demo-2',
    cwd: 'C:/work/deja',
    timestamp: '2026-12-20T14:22:30.000Z',
    message: {
      role: 'assistant',
      model: 'claude-sonnet-4-5',
      content: [{ type: 'text', text: 'Verified on a throwaway table: trigram finds 中文分词, and 中文 goes through the LIKE path. Added tests for both.' }],
    },
  },
];

const c3 = [
  {
    type: 'user',
    sessionId: 'c-demo-3',
    cwd: 'C:/work/deja',
    timestamp: '2026-12-21T09:10:00.000Z',
    message: { role: 'user', content: 'What should the MCP surface look like? I do not want to dump 20 tools on the model.' },
  },
  {
    type: 'assistant',
    sessionId: 'c-demo-3',
    cwd: 'C:/work/deja',
    timestamp: '2026-12-21T09:10:30.000Z',
    message: {
      role: 'assistant',
      model: 'claude-sonnet-4-5',
      content: [
        {
          type: 'text',
          text: 'Three tools are enough: search_sessions (query, optional agent, limit), get_session (key, max_chars), list_recent_sessions. Search returns snippets plus keys so the model only reads the one session it needs — that keeps context small and avoids dumping the whole archive into the prompt.',
        },
      ],
    },
  },
];

write(
  '.claude/projects/C--work-langbot/c-demo-1.jsonl',
  jsonl(c1),
);
write('.claude/projects/C--work-deja/c-demo-2.jsonl', jsonl(c2));
write('.claude/projects/C--work-deja/c-demo-3.jsonl', jsonl(c3));

// ---------------------------------------------------------------------- Codex
const codex = [
  { type: 'session_meta', timestamp: '2026-12-19T07:30:00.000Z', payload: { id: '019b0d9e-1f2a-7c3d-9e4f-demo00000001', cwd: 'C:/work/deja' } },
  {
    type: 'response_item',
    timestamp: '2026-12-19T07:30:01.000Z',
    payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'You are Codex...' }] },
  },
  {
    type: 'response_item',
    timestamp: '2026-12-19T07:30:02.000Z',
    payload: {
      type: 'message',
      role: 'user',
      content: [
        {
          type: 'input_text',
          text: '<environment_context>\n  <cwd>C:/work/deja</cwd>\n</environment_context>\nDraft the v0.1 release checklist: build, tests, npm pack dry-run, tag, publish.',
        },
      ],
    },
  },
  {
    type: 'response_item',
    timestamp: '2026-12-19T07:30:20.000Z',
    payload: {
      type: 'message',
      role: 'assistant',
      content: [
        {
          type: 'output_text',
          text: 'Release checklist for v0.1.0:\n1. npm run build\n2. node --test tests/*.test.mjs (19 passing)\n3. npm pack --dry-run — expect dist/, README.md, LICENSE only\n4. Smoke test in a clean folder: npx -y ./deja-memory-0.1.0.tgz index\n5. Tag v0.1.0 and publish\n6. Announce with a 30-second demo GIF, not a wall of text',
        },
      ],
    },
  },
  { type: 'event_msg', timestamp: '2026-12-19T07:30:21.000Z', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 18432 } } } },
  { type: 'event_msg', timestamp: '2026-12-19T07:30:22.000Z', payload: { type: 'thread_settings_applied', thread_settings: { model: 'gpt-6.3-astra' } } },
];
write('.codex/sessions/2026/12/19/rollout-2026-12-19T07-30-00-demo00000001.jsonl', jsonl(codex));
write('.codex/session_index.jsonl', jsonl([{ id: '019b0d9e-1f2a-7c3d-9e4f-demo00000001', thread_name: 'deja v0.1 release checklist', updated_at: '2026-12-19T07:30:22.000Z' }]));

// --------------------------------------------------------------------- Gemini
write(
  '.gemini/tmp/8f3a21/chats/session-demo-g1.json',
  JSON.stringify(
    {
      sessionId: 'demo-g1',
      startTime: '2026-12-17T16:00:00.000Z',
      lastUpdated: '2026-12-17T16:04:00.000Z',
      messages: [
        {
          type: 'user',
          content: 'Compare SQLite FTS5 tokenizers for mixed English and Chinese chat logs. We are embedding SQLite in a CLI.',
        },
        {
          type: 'gemini',
          content:
            'For mixed-language chat logs, unicode61 is fast but splits Chinese poorly. trigram gives substring search for any script at the cost of a larger index — a good default for a local CLI. pair with a LIKE fallback for 1–2 character queries.',
          toolCalls: [{ name: 'read_file', args: { path: 'docs/fts5.md' } }],
        },
      ],
    },
    null,
    2,
  ),
);

// ------------------------------------------------------------------- WorkBuddy
fs.mkdirSync(path.join(out, '.workbuddy'), { recursive: true });
const wb = new DatabaseSync(path.join(out, '.workbuddy', 'workbuddy.db'));
wb.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, custom_title TEXT, cwd TEXT, model TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT)`);
const insert = wb.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
const day = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-12-22T02:00:00.000Z');
insert.run('wb-demo-1', '整理 deja 的发布计划与 500 星目标', null, 'C:/work/deja', 'deep-model', String(now - day), String(now - 3 * 3600 * 1000), null);
insert.run('wb-demo-2', '简历项目：跨 Agent 记忆检索', null, 'C:/Users/me/Desktop/resume', 'deep-model', String(now - 2 * day), String(now - day), null);
insert.run('wb-demo-old', '旧会话（已删除）', null, 'C:/work/old', 'deep-model', String(now - 9 * day), String(now - 9 * day), String(now - 8 * day));
wb.close();

console.log(`Demo home written to ${out}`);
console.log(`Preview: DEJA_HOME=${path.join(out, '.deja')} node dist/cli.js --home ${out} --no-open`);
