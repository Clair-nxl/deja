import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { openDb } from '../dist/core/db.js';
import { sessionToMarkdown } from '../dist/core/export.js';
import { getSession, getStats, listSessions, searchSessions } from '../dist/core/query.js';
import { scan } from '../dist/core/scan.js';
import { startServer } from '../dist/server/http.js';
import { renderUI } from '../dist/server/ui.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'dist', 'cli.js');

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

function buildFixtureHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'deja-fixture-'));

  // Claude Code session (with a system-reminder wrapper and a tool round-trip)
  const claudeLines = [
    {
      type: 'user',
      sessionId: 'c-1',
      cwd: '/repo/app',
      timestamp: '2026-12-18T10:00:00.000Z',
      message: { role: 'user', content: 'Fix the SSRF bug in the attachment downloader\n<system-reminder>hidden hint</system-reminder>' },
    },
    {
      type: 'assistant',
      sessionId: 'c-1',
      timestamp: '2026-12-18T10:00:05.000Z',
      message: {
        role: 'assistant',
        model: 'claude-sonnet-4-5',
        content: [
          { type: 'text', text: 'I will restrict downloads to public HTTPS targets.' },
          { type: 'tool_use', name: 'Read', input: { file_path: 'src/image.py' } },
        ],
      },
    },
    {
      type: 'user',
      sessionId: 'c-1',
      timestamp: '2026-12-18T10:00:06.000Z',
      message: { role: 'user', content: [{ type: 'tool_result', content: 'def download(): pass' }] },
    },
    {
      type: 'assistant',
      sessionId: 'c-1',
      timestamp: '2026-12-18T10:00:09.000Z',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Patched the guard and added a test.' }] },
    },
  ]
    .map((line) => JSON.stringify(line))
    .join('\n');
  write(path.join(home, '.claude', 'projects', 'demo', 'c-1.jsonl'), claudeLines);

  // Codex session
  const codexLines = [
    { type: 'session_meta', timestamp: '2026-12-17T08:00:00.000Z', payload: { id: 'codex-1', cwd: 'C:\\repo\\app' } },
    {
      type: 'response_item',
      timestamp: '2026-12-17T08:00:01.000Z',
      payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'system prompt' }] },
    },
    {
      type: 'response_item',
      timestamp: '2026-12-17T08:00:02.000Z',
      payload: {
        type: 'message',
        role: 'user',
        content: [{ type: 'input_text', text: '<environment_context>\n<cwd>C:\\repo</cwd>\n</environment_context>\n如何实现中文分词？' }],
      },
    },
    {
      type: 'response_item',
      timestamp: '2026-12-17T08:00:04.000Z',
      payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Use a dictionary-based segmenter for Chinese.' }] },
    },
    { type: 'event_msg', timestamp: '2026-12-17T08:00:05.000Z', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 4321 } } } },
    { type: 'event_msg', timestamp: '2026-12-17T08:00:06.000Z', payload: { type: 'thread_settings_applied', thread_settings: { model: 'gpt-6.3-astra' } } },
  ]
    .map((line) => JSON.stringify(line))
    .join('\n');
  write(path.join(home, '.codex', 'sessions', '2026', '12', '17', 'rollout-2026-12-17T08-00-00-codex-1.jsonl'), codexLines);
  write(path.join(home, '.codex', 'session_index.jsonl'), JSON.stringify({ id: 'codex-1', thread_name: '中文分词讨论' }) + '\n');

  // Gemini CLI session
  write(
    path.join(home, '.gemini', 'tmp', 'projhash', 'chats', 'session-g1.json'),
    JSON.stringify({
      sessionId: 'g-1',
      startTime: '2026-12-16T09:00:00.000Z',
      lastUpdated: '2026-12-16T09:05:00.000Z',
      messages: [
        { type: 'user', content: 'Explain the sqlite trigram tokenizer' },
        {
          type: 'gemini',
          content: 'A trigram tokenizer indexes three-character sequences.',
          toolCalls: [{ name: 'read_file', args: { path: 'docs/fts5.md' } }],
        },
      ],
    }),
  );

  // WorkBuddy database (metadata only; one deleted session must be skipped)
  const wbDir = path.join(home, '.workbuddy');
  fs.mkdirSync(wbDir, { recursive: true });
  const wb = new DatabaseSync(path.join(wbDir, 'workbuddy.db'));
  wb.exec(`CREATE TABLE sessions (id TEXT PRIMARY KEY, title TEXT, custom_title TEXT, cwd TEXT, model TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT)`);
  const insert = wb.prepare(`INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  insert.run('wb-1', '民俗桌宠立项', null, 'C:/repo/folkpaw', 'deep-model', '1797500000000', '1797503600000', null);
  insert.run('wb-2', 'deleted session', null, 'C:/repo/old', 'deep-model', '1797400000000', '1797400000000', '1797400000001');
  wb.close();

  return home;
}

let tempRoot;
let home;
let db;

before(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'deja-test-'));
  home = buildFixtureHome();
  db = openDb({ file: path.join(tempRoot, 'index.db') });
});

after(() => {
  try {
    db.close();
  } catch {
    /* ignore */
  }
});

describe('scan', () => {
  test('indexes every supported agent and skips deleted WorkBuddy sessions', () => {
    const report = scan({ db, home, env: {} });
    assert.equal(report.totalSessions, 4);
    assert.deepEqual(
      Object.fromEntries(Object.entries(report.byAgent).map(([agent, value]) => [agent, value.sessions])),
      { claude: 1, codex: 1, gemini: 1, workbuddy: 1 },
    );
    assert.equal(report.filesChanged, 4);
    assert.equal(report.sessionsIndexed, 4);
  });

  test('second scan is incremental and does not re-read unchanged files', () => {
    const report = scan({ db, home, env: {} });
    assert.equal(report.filesChanged, 0);
    assert.equal(report.totalSessions, 4);
  });

  test('stats aggregate sessions, messages and tokens', () => {
    const stats = getStats(db);
    assert.equal(stats.sessions, 4);
    assert.ok(stats.messages >= 9);
    assert.equal(stats.tokens, 4321);
    assert.equal(stats.agents.length, 4);
  });
});

describe('session parsing', () => {
  test('Claude Code: strips injected wrappers, title from first user message, keeps tool calls', () => {
    const session = getSession(db, 'claude:c-1');
    assert.ok(session);
    assert.equal(session.title, 'Fix the SSRF bug in the attachment downloader');
    assert.equal(session.model, 'claude-sonnet-4-5');
    assert.equal(session.cwd, '/repo/app');
    assert.equal(session.createdAt, Date.parse('2026-12-18T10:00:00.000Z'));
    assert.equal(session.messages[0].text.includes('hidden hint'), false);
    const tool = session.messages.find((message) => message.role === 'tool' && message.toolName === 'Read');
    assert.ok(tool);
    assert.ok(session.messages.some((message) => message.role === 'tool' && message.text.includes('def download')));
  });

  test('Codex: uses session_index thread name, drops environment_context, reads tokens and model', () => {
    const session = getSession(db, 'codex:codex-1');
    assert.ok(session);
    assert.equal(session.title, '中文分词讨论');
    assert.equal(session.model, 'gpt-6.3-astra');
    assert.equal(session.tokens, 4321);
    assert.equal(session.messages.length, 2);
    assert.equal(session.messages[0].text, '如何实现中文分词？');
    assert.equal(session.messages[0].text.includes('environment_context'), false);
  });

  test('Gemini CLI: parses user/gemini turns and tool calls', () => {
    const session = getSession(db, 'gemini:g-1');
    assert.ok(session);
    assert.equal(session.title, 'Explain the sqlite trigram tokenizer');
    assert.equal(session.messages[0].role, 'user');
    assert.equal(session.messages[1].role, 'assistant');
    assert.equal(session.messages[2].toolName, 'read_file');
  });

  test('WorkBuddy: metadata-only sessions keep title and folder', () => {
    const session = getSession(db, 'workbuddy:wb-1');
    assert.ok(session);
    assert.equal(session.title, '民俗桌宠立项');
    assert.equal(session.metadataOnly, true);
    assert.equal(session.cwd, 'C:/repo/folkpaw');
    assert.equal(getSession(db, 'workbuddy:wb-2'), undefined);
    assert.equal(listSessions(db, { agent: 'workbuddy' }).length, 1);
  });
});

describe('search', () => {
  test('English keyword uses FTS and returns a highlighted snippet', () => {
    const results = searchSessions(db, 'SSRF');
    assert.equal(results.length, 1);
    assert.equal(results[0].key, 'claude:c-1');
    assert.equal(results[0].hits[0].role, 'title');
    assert.match(results[0].hits[0].snippet, /SSRF/);
    // The same session also matched by message text, so both hits are kept.
    assert.ok(results[0].hitCount >= 2);
    assert.ok(results[0].hits.some((hit) => hit.role === 'user'));
  });

  test('multi-word query requires every term', () => {
    const results = searchSessions(db, 'sqlite trigram');
    assert.equal(results.length, 1);
    assert.equal(results[0].key, 'gemini:g-1');
  });

  test('two-character CJK query falls back to LIKE and still matches', () => {
    const results = searchSessions(db, '中文');
    assert.equal(results.length, 1);
    assert.equal(results[0].key, 'codex:codex-1');
    assert.match(results[0].hits[0].snippet, /中文/);
  });

  test('three-plus-character CJK query is answered by the trigram index', () => {
    const results = searchSessions(db, '中文分词');
    assert.equal(results.length, 1);
    assert.equal(results[0].key, 'codex:codex-1');
  });

  test('metadata-only session titles are searchable', () => {
    const results = searchSessions(db, '民俗桌宠');
    assert.equal(results.length, 1);
    assert.equal(results[0].key, 'workbuddy:wb-1');
    assert.equal(results[0].hits[0].role, 'title');
  });

  test('agent filter narrows results', () => {
    assert.equal(searchSessions(db, 'trigram', { agent: 'gemini' }).length, 1);
    assert.equal(searchSessions(db, 'trigram', { agent: 'claude' }).length, 0);
  });

  test('special characters and misses do not throw', () => {
    assert.deepEqual(searchSessions(db, 'zzzznotfound'), []);
    assert.deepEqual(searchSessions(db, '100%_done'), []);
    assert.doesNotThrow(() => searchSessions(db, '"'));
    assert.doesNotThrow(() => searchSessions(db, 'a"b(c)*'));
  });

  test('markdown export contains the transcript and tool calls', () => {
    const session = getSession(db, 'claude:c-1');
    const markdown = sessionToMarkdown(session);
    assert.match(markdown, /^# Fix the SSRF bug/m);
    assert.match(markdown, /## User/);
    assert.match(markdown, /### Tool · Read/);
    assert.match(markdown, /Patched the guard/);
  });
});

describe('web server', () => {
  let server;
  before(async () => {
    server = await startServer({ db, version: '0.0.0-test', port: 0 });
  });
  after(async () => {
    await server.close();
  });

  test('serves the UI shell', async () => {
    const response = await fetch(`${server.url}/`);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /déjà/);
    assert.match(html, /0\.0\.0-test/);
  });

  test('UI script compiles cleanly', () => {
    const html = renderUI('1.2.3');
    const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
    assert.doesNotThrow(() => new Function(script));
  });

  test('API: stats, list, search, session detail and markdown export', async () => {
    const stats = await (await fetch(`${server.url}/api/stats`)).json();
    assert.equal(stats.sessions, 4);

    const all = await (await fetch(`${server.url}/api/sessions`)).json();
    assert.equal(all.sessions.length, 4);

    const search = await (await fetch(`${server.url}/api/sessions?q=${encodeURIComponent('SSRF')}`)).json();
    assert.equal(search.query, 'SSRF');
    assert.equal(search.sessions[0].key, 'claude:c-1');
    assert.ok(search.sessions[0].hits.length >= 2, 'title hit plus message hit');

    const filtered = await (await fetch(`${server.url}/api/sessions?agent=codex`)).json();
    assert.deepEqual(filtered.sessions.map((session) => session.key), ['codex:codex-1']);

    const detail = await (await fetch(`${server.url}/api/sessions/${encodeURIComponent('claude:c-1')}`)).json();
    assert.equal(detail.messages.length, 5);

    const exported = await fetch(`${server.url}/api/export/${encodeURIComponent('claude:c-1')}.md`);
    assert.equal(exported.status, 200);
    assert.match(exported.headers.get('content-disposition'), /attachment; filename="deja-claude-c-1\.md"/);
    assert.match(await exported.text(), /### Tool · Read/);

    const missing = await fetch(`${server.url}/api/sessions/nope`);
    assert.equal(missing.status, 404);
  });
});

describe('mcp server (stdio)', () => {
  test('initialize, tools/list, search, get_session and unknown method over a real process', async () => {
    const mcpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'deja-mcp-'));
    const child = spawn(process.execPath, [CLI, 'mcp', '--home', home], {
      env: { ...process.env, DEJA_HOME: mcpHome },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const pending = new Map();
    const nonJson = [];
    const rl = readline.createInterface({ input: child.stdout });
    rl.on('line', (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        nonJson.push(line);
        return;
      }
      if (message.id !== undefined && pending.has(message.id)) {
        pending.get(message.id)(message);
        pending.delete(message.id);
      }
    });

    let nextId = 1;
    const request = (method, params) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 15000);
        pending.set(id, (message) => {
          clearTimeout(timer);
          resolve(message);
        });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });

    try {
      const init = await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
      assert.equal(init.result.serverInfo.name, 'deja');
      assert.equal(init.result.protocolVersion, '2025-06-18');
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

      const tools = await request('tools/list', {});
      assert.deepEqual(tools.result.tools.map((tool) => tool.name), ['search_sessions', 'get_session', 'list_recent_sessions']);

      const search = await request('tools/call', { name: 'search_sessions', arguments: { query: 'SSRF' } });
      const searchText = search.result.content[0].text;
      assert.match(searchText, /claude:c-1/);
      assert.match(searchText, /SSRF/);

      const read = await request('tools/call', { name: 'get_session', arguments: { session: 'c-1', max_chars: 4000 } });
      const readText = read.result.content[0].text;
      assert.match(readText, /## User/);
      assert.match(readText, /Patched the guard/);

      const recent = await request('tools/call', { name: 'list_recent_sessions', arguments: { limit: 3 } });
      assert.match(recent.result.content[0].text, /codex-1|claude:c-1|workbuddy:wb-1/);

      const wrong = await request('resources/read', {});
      assert.equal(wrong.error.code, -32601);

      const badTool = await request('tools/call', { name: 'nope', arguments: {} });
      assert.equal(badTool.error.code, -32602);

      const emptyQuery = await request('tools/call', { name: 'search_sessions', arguments: { query: '  ' } });
      assert.equal(emptyQuery.result.isError, true);

      assert.deepEqual(nonJson, [], 'stdout must only contain JSON-RPC lines');
    } finally {
      child.stdin.end();
      await new Promise((resolve) => {
        child.once('close', resolve);
        setTimeout(() => {
          child.kill();
          resolve();
        }, 3000);
      });
    }
  });
});
