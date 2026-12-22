import path from 'node:path';
import type { AgentAdapter, RawMessage, RawSession } from '../core/types.js';
import { cleanText, contentToText, fallbackId, readText, titleFromText, toMs, tryJson, walk } from '../core/util.js';

interface CodexRecord {
  type?: string;
  timestamp?: string;
  payload?: Record<string, unknown>;
}

function codexHome(home: string, env: NodeJS.ProcessEnv): string {
  return env.CODEX_HOME?.trim() || path.join(home, '.codex');
}

function loadThreadNames(home: string, env: NodeJS.ProcessEnv, cache: Map<string, unknown>): Map<string, string> {
  const key = 'codex:thread_names';
  const cached = cache.get(key);
  if (cached instanceof Map) return cached as Map<string, string>;
  const names = new Map<string, string>();
  const indexPath = path.join(codexHome(home, env), 'session_index.jsonl');
  for (const line of readText(indexPath).split('\n')) {
    if (!line.trim()) continue;
    const row = tryJson<{ id?: string; thread_name?: string }>(line);
    if (row?.id && row.thread_name && row.thread_name.trim()) names.set(row.id, row.thread_name.trim());
  }
  cache.set(key, names);
  return names;
}

function parseCodexFile(file: string, ctx: { home: string; env: NodeJS.ProcessEnv; cache: Map<string, unknown> }): RawSession[] {
  const messages: RawMessage[] = [];
  let sessionId = '';
  let cwd = '';
  let model = '';
  let createdAt: number | undefined;
  let updatedAt: number | undefined;
  let tokens: number | undefined;

  for (const line of readText(file).split('\n')) {
    if (!line.trim()) continue;
    const record = tryJson<CodexRecord>(line);
    if (!record?.payload || typeof record.payload !== 'object') continue;
    const payload = record.payload;
    const ts = toMs(record.timestamp) ?? toMs(payload.timestamp);
    if (ts !== undefined) {
      createdAt ??= ts;
      updatedAt = ts;
    }

    if (record.type === 'session_meta') {
      if (typeof payload.id === 'string') sessionId = payload.id;
      if (typeof payload.cwd === 'string') cwd = payload.cwd;
      if (typeof payload.model === 'string') model = payload.model;
      continue;
    }

    if (record.type === 'turn_context') {
      if (typeof payload.model === 'string') model = payload.model;
      if (typeof payload.cwd === 'string' && !cwd) cwd = payload.cwd;
      continue;
    }

    if (record.type === 'event_msg' && payload.type === 'thread_settings_applied') {
      const settings = payload.thread_settings as { model?: unknown } | undefined;
      if (typeof settings?.model === 'string') model = settings.model;
      continue;
    }

    if (record.type === 'event_msg' && payload.type === 'token_count') {
      const info = payload.info as { total_token_usage?: { total_tokens?: unknown }; total_token_usage_last?: unknown } | null | undefined;
      const total = info?.total_token_usage?.total_tokens;
      if (typeof total === 'number' && Number.isFinite(total)) tokens = total;
      continue;
    }

    if (record.type !== 'response_item' || payload.type !== 'message') continue;
    const role = payload.role;
    if (role !== 'user' && role !== 'assistant') continue;
    const text = cleanText(contentToText(payload.content));
    if (!text) continue;
    messages.push({ role, text, ts });
  }

  if (messages.length === 0) return [];

  const names = loadThreadNames(ctx.home, ctx.env, ctx.cache);
  const firstUser = messages.find((message) => message.role === 'user');
  const title = (sessionId && names.get(sessionId)) || (firstUser ? titleFromText(firstUser.text) : '') || fallbackId(file);

  return [
    {
      key: `codex:${sessionId || fallbackId(file)}`,
      agent: 'codex',
      title,
      cwd: cwd || undefined,
      model: model || undefined,
      createdAt,
      updatedAt: updatedAt ?? createdAt,
      tokens,
      messages,
    },
  ];
}

export const codexAdapter: AgentAdapter = {
  id: 'codex',
  label: 'Codex',
  discover(home, env) {
    return walk(path.join(codexHome(home, env), 'sessions'), ['.jsonl']);
  },
  parse(file, ctx) {
    return parseCodexFile(file, ctx);
  },
};
