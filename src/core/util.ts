import fs from 'node:fs';
import path from 'node:path';

/** Recursively list files under `dir` whose name ends with one of `exts`. Missing dirs yield []. */
export function walk(dir: string, exts: string[], maxDepth = 8): string[] {
  const out: string[] = [];
  const visit = (current: string, depth: number) => {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        visit(full, depth + 1);
      } else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) {
        out.push(full);
      }
    }
  };
  visit(dir, 0);
  return out;
}

export function readText(file: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

/** Parse a JSON value, returning undefined instead of throwing. */
export function tryJson<T = unknown>(text: string): T | undefined {
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

/** Accept ISO strings, epoch milliseconds and epoch seconds; always return epoch milliseconds. */
export function toMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
  }
  if (typeof value === 'string' && value.trim()) {
    const asNumber = Number(value);
    if (Number.isFinite(asNumber) && /^\d+(\.\d+)?$/.test(value.trim())) {
      return asNumber < 1e12 ? Math.round(asNumber * 1000) : Math.round(asNumber);
    }
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

const TAG_BLOCKS = [
  /<system-reminder>[\s\S]*?<\/system-reminder>/gi,
  /<environment_context>[\s\S]*?<\/environment_context>/gi,
  /<user_instructions>[\s\S]*?<\/user_instructions>/gi,
  /<local-command-caveat>[\s\S]*?<\/local-command-caveat>/gi,
  /<command-name>[\s\S]*?<\/command-name>/gi,
  /<command-message>[\s\S]*?<\/command-message>/gi,
  /<command-args>[\s\S]*?<\/command-args>/gi,
  /<local-command-stdout>[\s\S]*?<\/local-command-stdout>/gi,
  /<ide_opened_file>[\s\S]*?<\/ide_opened_file>/gi,
  /<ide_selection>[\s\S]*?<\/ide_selection>/gi,
];

/** Remove agent-injected wrappers (system reminders, environment blocks) from message text. */
export function cleanText(text: string): string {
  let out = text;
  for (const pattern of TAG_BLOCKS) out = out.replace(pattern, ' ');
  return out.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Turn a message into a compact one-line session title. */
export function titleFromText(text: string, maxLength = 88): string {
  const firstLine = text
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return '';
  const cleaned = firstLine.replace(/^[#>*\-\s]+/, '').replace(/\s+/g, ' ').trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1).trimEnd()}…` : cleaned;
}

/** Flatten an Anthropic/OpenAI-style content value into plain text. */
export function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const item of content) {
    if (typeof item === 'string') {
      parts.push(item);
    } else if (item && typeof item === 'object') {
      const part = item as Record<string, unknown>;
      if (typeof part.text === 'string') parts.push(part.text);
      else if (typeof part.content === 'string') parts.push(part.content);
      else if (typeof part.thinking === 'string') continue;
    }
  }
  return parts.join('\n');
}

/** Stable short id for session keys that lack a native id. */
export function fallbackId(file: string): string {
  return path.basename(file).replace(/\.[^.]+$/, '');
}
