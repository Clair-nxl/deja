import fs from 'node:fs';
import path from 'node:path';
import type { AgentAdapter, RawMessage, RawSession } from '../core/types.js';
import { cleanText, contentToText, fallbackId, readText, titleFromText, toMs, tryJson } from '../core/util.js';

interface GeminiMessage {
  type?: string;
  role?: string;
  content?: unknown;
  timestamp?: string;
  model?: string;
  toolCalls?: Array<{ name?: string; args?: unknown; result?: unknown }>;
}

interface GeminiSession {
  sessionId?: string;
  startTime?: string;
  lastUpdated?: string;
  model?: string;
  messages?: GeminiMessage[];
}

function discoverGemini(home: string): string[] {
  const root = path.join(home, '.gemini', 'tmp');
  const out: string[] = [];
  let projects: fs.Dirent[] = [];
  try {
    projects = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    const chats = path.join(root, project.name, 'chats');
    let files: string[] = [];
    try {
      files = fs.readdirSync(chats);
    } catch {
      continue;
    }
    for (const file of files) {
      if (file.endsWith('.json')) out.push(path.join(chats, file));
    }
  }
  return out;
}

function parseGeminiFile(file: string): RawSession[] {
  const data = tryJson<GeminiSession>(readText(file));
  if (!data || !Array.isArray(data.messages) || data.messages.length === 0) return [];

  const messages: RawMessage[] = [];
  let model = data.model || '';
  let createdAt = toMs(data.startTime);
  let updatedAt = toMs(data.lastUpdated);

  for (const entry of data.messages) {
    const kind = (entry.type || entry.role || '').toLowerCase();
    const ts = toMs(entry.timestamp);
    if (ts !== undefined) {
      createdAt ??= ts;
      updatedAt = ts;
    }
    if (entry.model) model = entry.model;

    if (kind === 'user') {
      const text = cleanText(contentToText(entry.content));
      if (text) messages.push({ role: 'user', text, ts });
      continue;
    }

    if (kind === 'gemini' || kind === 'model' || kind === 'assistant') {
      const text = cleanText(contentToText(entry.content));
      if (text) messages.push({ role: 'assistant', text, ts });
      if (Array.isArray(entry.toolCalls)) {
        for (const call of entry.toolCalls) {
          if (!call || typeof call.name !== 'string') continue;
          const args = call.args === undefined ? '' : JSON.stringify(call.args);
          messages.push({
            role: 'tool',
            toolName: call.name,
            text: args.length > 2400 ? `${args.slice(0, 2400)}…` : args,
            ts,
          });
        }
      }
    }
  }

  if (messages.length === 0) return [];
  const firstUser = messages.find((message) => message.role === 'user');
  const title = (firstUser ? titleFromText(firstUser.text) : '') || fallbackId(file);

  return [
    {
      key: `gemini:${data.sessionId || fallbackId(file)}`,
      agent: 'gemini',
      title,
      model: model || undefined,
      createdAt,
      updatedAt: updatedAt ?? createdAt,
      messages,
    },
  ];
}

export const geminiAdapter: AgentAdapter = {
  id: 'gemini',
  label: 'Gemini CLI',
  discover(home) {
    return discoverGemini(home);
  },
  parse(file) {
    return parseGeminiFile(file);
  },
};
