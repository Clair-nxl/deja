import path from 'node:path';
import type { AgentAdapter, RawMessage, RawSession } from '../core/types.js';
import { cleanText, contentToText, fallbackId, readText, titleFromText, toMs, tryJson, walk } from '../core/util.js';

interface ClaudePart {
  type?: string;
  text?: string;
  name?: string;
  input?: unknown;
  content?: unknown;
}

interface ClaudeLine {
  type?: string;
  summary?: string;
  isMeta?: boolean;
  sessionId?: string;
  cwd?: string;
  timestamp?: string;
  message?: {
    role?: string;
    model?: string;
    content?: string | ClaudePart[];
  };
}

function claudeRoot(home: string, env: NodeJS.ProcessEnv): string {
  const base = env.CLAUDE_CONFIG_DIR?.trim() || path.join(home, '.claude');
  return path.join(base, 'projects');
}

function parseClaudeFile(file: string): RawSession[] {
  const messages: RawMessage[] = [];
  let sessionId = '';
  let cwd = '';
  let model = '';
  let summary = '';
  let createdAt: number | undefined;
  let updatedAt: number | undefined;
  const pendingToolNames: string[] = [];

  for (const line of readText(file).split('\n')) {
    if (!line.trim()) continue;
    const record = tryJson<ClaudeLine>(line);
    if (!record) continue;

    const ts = toMs(record.timestamp);
    if (ts !== undefined) {
      createdAt ??= ts;
      updatedAt = ts;
    }
    if (record.sessionId) sessionId = record.sessionId;
    if (record.cwd) cwd = record.cwd;
    if (record.type === 'summary' && typeof record.summary === 'string' && record.summary.trim()) {
      summary = record.summary.trim();
      continue;
    }
    if (record.isMeta) continue;

    const message = record.message;
    if (!message || typeof message !== 'object') continue;
    if (typeof message.model === 'string' && message.model && message.model !== '<synthetic>') {
      model = message.model;
    }

    const role = message.role;
    const content = message.content;

    if (role === 'user') {
      if (typeof content === 'string') {
        const text = cleanText(content);
        if (text) messages.push({ role: 'user', text, ts });
      } else if (Array.isArray(content)) {
        for (const part of content) {
          if (!part || typeof part !== 'object') continue;
          if (part.type === 'text' && typeof part.text === 'string') {
            const text = cleanText(part.text);
            if (text) messages.push({ role: 'user', text, ts });
          } else if (part.type === 'tool_result') {
            const text = cleanText(contentToText(part.content));
            const toolName = pendingToolNames.shift();
            if (text) messages.push({ role: 'tool', toolName, text, ts });
          }
        }
      }
      continue;
    }

    if (role === 'assistant') {
      if (typeof content === 'string') {
        const text = cleanText(content);
        if (text) messages.push({ role: 'assistant', text, ts });
      } else if (Array.isArray(content)) {
        for (const part of content) {
          if (!part || typeof part !== 'object') continue;
          if (part.type === 'text' && typeof part.text === 'string') {
            const text = cleanText(part.text);
            if (text) messages.push({ role: 'assistant', text, ts });
          } else if (part.type === 'tool_use' && typeof part.name === 'string') {
            pendingToolNames.push(part.name);
            const input = part.input === undefined ? '' : JSON.stringify(part.input);
            messages.push({
              role: 'tool',
              toolName: part.name,
              text: input.length > 2400 ? `${input.slice(0, 2400)}…` : input,
              ts,
            });
          }
        }
      }
    }
  }

  if (messages.length === 0) return [];

  const firstUser = messages.find((message) => message.role === 'user');
  const title = summary || (firstUser ? titleFromText(firstUser.text) : '') || fallbackId(file);

  return [
    {
      key: `claude:${sessionId || fallbackId(file)}`,
      agent: 'claude',
      title,
      cwd: cwd || undefined,
      model: model || undefined,
      createdAt,
      updatedAt: updatedAt ?? createdAt,
      messages,
    },
  ];
}

export const claudeAdapter: AgentAdapter = {
  id: 'claude',
  label: 'Claude Code',
  discover(home, env) {
    return walk(claudeRoot(home, env), ['.jsonl']).filter((file) => !file.includes(`${path.sep}subagents${path.sep}`));
  },
  parse(file) {
    return parseClaudeFile(file);
  },
};
