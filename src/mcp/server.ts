import readline from 'node:readline';
import type { DatabaseSync } from 'node:sqlite';
import { AGENT_LABELS } from '../adapters/index.js';
import { sessionToMarkdown } from '../core/export.js';
import { getSession, getStats, listSessions, searchSessions } from '../core/query.js';
import { resolveSessionKey } from '../core/scan.js';
import type { AgentId } from '../core/types.js';

export const MCP_SERVER_NAME = 'deja';

const AGENT_ENUM = ['claude', 'codex', 'workbuddy', 'gemini'];

export const TOOL_DEFINITIONS = [
  {
    name: 'search_sessions',
    description:
      "Search the user's past AI coding-agent sessions on this machine (Claude Code, Codex, WorkBuddy, Gemini CLI). " +
      "Use it when the user refers to earlier work, past decisions, or asks 'what did we do about X' — the answer may live in another agent's history.",
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keywords to look for. All words must match; CJK queries of 2+ characters work.' },
        agent: { type: 'string', enum: AGENT_ENUM, description: 'Only search one agent.' },
        limit: { type: 'integer', minimum: 1, maximum: 25, default: 8, description: 'Maximum number of sessions to return.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_session',
    description:
      "Read a session returned by search_sessions or list_recent_sessions. Returns the conversation as Markdown, oldest message first.",
    inputSchema: {
      type: 'object',
      properties: {
        session: { type: 'string', description: 'Session key (e.g. "codex:01a27ddc-…") or a unique part of it.' },
        max_chars: {
          type: 'integer',
          minimum: 500,
          maximum: 60000,
          default: 12000,
          description: 'Truncate the transcript to this many characters.',
        },
      },
      required: ['session'],
      additionalProperties: false,
    },
  },
  {
    name: 'list_recent_sessions',
    description: 'List the most recently updated AI agent sessions on this machine, newest first.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
        agent: { type: 'string', enum: AGENT_ENUM, description: 'Only list one agent.' },
      },
      additionalProperties: false,
    },
  },
] as const;

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface ToolContent {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

function textResult(text: string, isError = false): ToolContent {
  return isError ? { content: [{ type: 'text', text }], isError: true } : { content: [{ type: 'text', text }] };
}

function formatDate(ms: number | null): string {
  if (!ms) return 'unknown date';
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
}

function agentLabel(agent: string): string {
  return AGENT_LABELS[agent as AgentId] ?? agent;
}

function runTool(db: DatabaseSync, name: string, args: Record<string, unknown>): ToolContent {
  if (name === 'search_sessions') {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (!query) return textResult('query must be a non-empty string.', true);
    const agent = typeof args.agent === 'string' && AGENT_ENUM.includes(args.agent) ? args.agent : undefined;
    const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.min(Math.max(Math.trunc(args.limit), 1), 25) : 8;
    const results = searchSessions(db, query, { agent, limit });
    if (results.length === 0) return textResult(`No sessions matched "${query}".`);
    const lines: string[] = [`Found ${results.length} session(s) for "${query}":`, ''];
    results.forEach((session, index) => {
      lines.push(`${index + 1}. [${agentLabel(session.agent)}] ${session.title}`);
      lines.push(`   key: ${session.key}`);
      lines.push(`   when: ${formatDate(session.updatedAt)}${session.cwd ? ` · dir: ${session.cwd}` : ''}${session.metadataOnly ? ' · metadata only' : ''}`);
      for (const hit of session.hits) {
        lines.push(`   > ${hit.snippet}`);
      }
      lines.push('');
    });
    lines.push('Call get_session with a key to read the full conversation.');
    return textResult(lines.join('\n'));
  }

  if (name === 'get_session') {
    const input = typeof args.session === 'string' ? args.session.trim() : '';
    if (!input) return textResult('session must be a non-empty string.', true);
    const maxChars = typeof args.max_chars === 'number' && Number.isFinite(args.max_chars) ? Math.min(Math.max(Math.trunc(args.max_chars), 500), 60000) : 12000;
    const key = resolveSessionKey(db, input);
    if (!key) {
      const matches = db.prepare(`SELECT key, title FROM sessions WHERE key LIKE ? LIMIT 6`).all(`%${input}%`) as Array<{ key: string; title: string }>;
      if (matches.length === 0) return textResult(`No session matches "${input}". Try search_sessions first.`, true);
      return textResult(`"${input}" matched multiple sessions; pass a full key:\n${matches.map((m) => `- ${m.key} — ${m.title}`).join('\n')}`, true);
    }
    const full = getSession(db, key);
    if (!full) return textResult(`Session ${key} not found.`, true);
    const markdown = sessionToMarkdown(full);
    const text = markdown.length > maxChars ? `${markdown.slice(0, maxChars)}\n\n…[truncated ${markdown.length - maxChars} chars]` : markdown;
    return textResult(text);
  }

  if (name === 'list_recent_sessions') {
    const agent = typeof args.agent === 'string' && AGENT_ENUM.includes(args.agent) ? args.agent : undefined;
    const limit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.min(Math.max(Math.trunc(args.limit), 1), 50) : 10;
    const sessions = listSessions(db, { agent, limit });
    if (sessions.length === 0) return textResult('No sessions indexed yet. Run `deja index` on this machine first.');
    const lines = sessions.map((session, index) => {
      const parts = [
        `${index + 1}. [${agentLabel(session.agent)}] ${session.title}`,
        `   key: ${session.key} · ${formatDate(session.updatedAt)} · ${session.messageCount} msg${session.messageCount === 1 ? '' : 's'}${session.cwd ? ` · ${session.cwd}` : ''}`,
      ];
      return parts.join('\n');
    });
    return textResult(lines.join('\n'));
  }

  return textResult(`Unknown tool: ${name}`, true);
}

export function handleMessage(db: DatabaseSync, message: JsonRpcRequest, version: string): Record<string, unknown> | null {
  const { id, method, params } = message;
  const isNotification = id === undefined;
  const ok = (result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });
  const fail = (code: number, text: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message: text } });

  if (typeof method !== 'string') {
    return isNotification ? null : fail(-32600, 'Invalid Request');
  }

  if (method === 'initialize') {
    const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18';
    return ok({
      protocolVersion: requested,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: MCP_SERVER_NAME, version },
      instructions:
        'deja exposes the user\'s local AI coding-agent history. Call search_sessions before saying you do not know about earlier work; then get_session to read the relevant session.',
    });
  }

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return null;
  if (method === 'ping') return ok({});

  if (method === 'tools/list') return ok({ tools: TOOL_DEFINITIONS });

  if (method === 'tools/call') {
    const name = typeof params?.name === 'string' ? params.name : '';
    const rawArgs = params?.arguments;
    const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Record<string, unknown>) : {};
    if (!TOOL_DEFINITIONS.some((tool) => tool.name === name)) return fail(-32602, `Unknown tool: ${name}`);
    try {
      return ok(runTool(db, name, args));
    } catch (error) {
      return ok(textResult(`Tool failed: ${error instanceof Error ? error.message : String(error)}`, true));
    }
  }

  if (method === 'resources/list') return ok({ resources: [] });
  if (method === 'prompts/list') return ok({ prompts: [] });

  return isNotification ? null : fail(-32601, `Method not found: ${method}`);
}

export interface McpOptions {
  db: DatabaseSync;
  version: string;
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
}

/** Serve MCP over stdio. Lines in, JSON-RPC lines out; nothing else is written to stdout. */
export function runMcpServer(options: McpOptions): Promise<void> {
  const { db, version } = options;
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const rl = readline.createInterface({ input, crlfDelay: Infinity });

  return new Promise((resolve) => {
    const write = (payload: Record<string, unknown>) => {
      output.write(`${JSON.stringify(payload)}\n`);
    };

    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let parsed: JsonRpcRequest;
      try {
        parsed = JSON.parse(trimmed) as JsonRpcRequest;
      } catch {
        write({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
        return;
      }
      try {
        const response = handleMessage(db, parsed, version);
        if (response) write(response);
      } catch (error) {
        if (parsed.id !== undefined) {
          write({ jsonrpc: '2.0', id: parsed.id, error: { code: -32603, message: error instanceof Error ? error.message : 'Internal error' } });
        }
      }
    });

    rl.on('close', () => resolve());
  });
}

/** Tiny helper used by `deja mcp` self-test / docs. */
export function mcpStats(db: DatabaseSync) {
  return getStats(db);
}
