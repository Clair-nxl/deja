import type { DatabaseSync } from 'node:sqlite';

export interface SessionSummary {
  key: string;
  agent: string;
  title: string;
  cwd: string | null;
  model: string | null;
  createdAt: number | null;
  updatedAt: number | null;
  messageCount: number;
  tokens: number | null;
  metadataOnly: boolean;
}

export interface SearchHit {
  idx: number;
  role: string;
  snippet: string;
  toolName: string | null;
}

export interface SessionSearchResult extends SessionSummary {
  hits: SearchHit[];
  hitCount: number;
}

export interface SessionMessage {
  idx: number;
  role: string;
  text: string;
  ts: number | null;
  toolName: string | null;
}

export interface SessionDetail extends SessionSummary {
  messages: SessionMessage[];
}

export interface AgentStats {
  agent: string;
  sessions: number;
  messages: number;
}

export interface Stats {
  sessions: number;
  messages: number;
  tokens: number;
  agents: AgentStats[];
  oldest: number | null;
  newest: number | null;
}

interface SessionRow {
  key: string;
  agent: string;
  title: string;
  cwd: string | null;
  model: string | null;
  created_at: number | null;
  updated_at: number | null;
  message_count: number;
  tokens: number | null;
  metadata_only: number;
}

const SESSION_COLUMNS = `key, agent, title, cwd, model, created_at, updated_at, message_count, tokens, metadata_only`;

function toSummary(row: SessionRow): SessionSummary {
  return {
    key: row.key,
    agent: row.agent,
    title: row.title,
    cwd: row.cwd,
    model: row.model,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
    messageCount: row.message_count,
    tokens: row.tokens ?? null,
    metadataOnly: Boolean(row.metadata_only),
  };
}

export function normalizeTerms(query: string): string[] {
  return query
    .trim()
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length > 0)
    .slice(0, 8)
    .map((term) => term.slice(0, 64));
}

export function makeSnippet(text: string, terms: string[], radius = 84): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const window = radius * 2;
  if (terms.length === 0) return flat.length > window ? `${flat.slice(0, window)}…` : flat;

  const lower = flat.toLowerCase();
  let best = -1;
  let bestLength = 0;
  for (const term of terms) {
    const index = lower.indexOf(term.toLowerCase());
    if (index !== -1 && (best === -1 || index < best)) {
      best = index;
      bestLength = term.length;
    }
  }
  if (best === -1) return flat.length > window ? `${flat.slice(0, window)}…` : flat;

  const start = Math.max(0, best - radius);
  const end = Math.min(flat.length, best + bestLength + radius);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

export function listSessions(
  db: DatabaseSync,
  options: { agent?: string; limit?: number; offset?: number } = {},
): SessionSummary[] {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 500);
  const offset = Math.max(options.offset ?? 0, 0);
  const rows = options.agent
    ? (db
        .prepare(
          `SELECT ${SESSION_COLUMNS} FROM sessions WHERE agent = ? ORDER BY COALESCE(updated_at, created_at, 0) DESC LIMIT ? OFFSET ?`,
        )
        .all(options.agent, limit, offset) as unknown as SessionRow[])
    : (db
        .prepare(`SELECT ${SESSION_COLUMNS} FROM sessions ORDER BY COALESCE(updated_at, created_at, 0) DESC LIMIT ? OFFSET ?`)
        .all(limit, offset) as unknown as SessionRow[]);
  return rows.map(toSummary);
}

function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/**
 * Search message text. Uses the FTS5 trigram index when every term is long
 * enough (>= 3 chars, required by the trigram tokenizer), and falls back to
 * LIKE for short/2-character CJK queries where trigram cannot match.
 */
export function searchSessions(
  db: DatabaseSync,
  query: string,
  options: { agent?: string; limit?: number; hitsPerSession?: number } = {},
): SessionSearchResult[] {
  const terms = normalizeTerms(query);
  if (terms.length === 0) return [];
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 100);
  const hitsPerSession = Math.min(Math.max(options.hitsPerSession ?? 3, 1), 10);
  const fetchLimit = Math.min(limit * 12, 2000);

  let rows: Array<{ session_key: string; idx: number; role: string; tool_name: string | null; text: string }> = [];
  const canUseFts = terms.every((term) => [...term].length >= 3);

  if (canUseFts) {
    const match = terms.map((term) => `"${term.replace(/"/g, '""')}"`).join(' AND ');
    const sql = `
      SELECT m.session_key, m.idx, m.role, m.tool_name, m.text
      FROM messages_fts
      JOIN messages m ON m.session_key = messages_fts.session_key AND m.idx = messages_fts.idx
      JOIN sessions s ON s.key = m.session_key
      WHERE messages_fts MATCH ? ${options.agent ? 'AND s.agent = ?' : ''}
      ORDER BY bm25(messages_fts), COALESCE(s.updated_at, 0) DESC
      LIMIT ?`;
    const args = options.agent ? [match, options.agent, fetchLimit] : [match, fetchLimit];
    try {
      rows = db.prepare(sql).all(...args) as unknown as typeof rows;
    } catch {
      rows = [];
    }
  } else {
    const where = terms.map(() => `m.text LIKE ? ESCAPE '\\'`).join(' AND ');
    const sql = `
      SELECT m.session_key, m.idx, m.role, m.tool_name, m.text
      FROM messages m
      JOIN sessions s ON s.key = m.session_key
      WHERE ${where} ${options.agent ? 'AND s.agent = ?' : ''}
      ORDER BY COALESCE(s.updated_at, 0) DESC, m.idx ASC
      LIMIT ?`;
    const args: Array<string | number> = [...terms.map(likePattern), ...(options.agent ? [options.agent] : []), fetchLimit];
    rows = db.prepare(sql).all(...args) as unknown as typeof rows;
  }

  const grouped = new Map<string, { hits: SearchHit[]; hitCount: number }>();
  for (const row of rows) {
    let group = grouped.get(row.session_key);
    if (!group) {
      group = { hits: [], hitCount: 0 };
      grouped.set(row.session_key, group);
    }
    group.hitCount += 1;
    if (group.hits.length < hitsPerSession) {
      group.hits.push({
        idx: row.idx,
        role: row.role,
        toolName: row.tool_name ?? null,
        snippet: makeSnippet(row.text, terms),
      });
    }
  }

  // Session titles count as searchable text too: a session's summary line or
  // thread name often mentions the topic even when no message repeats the word.
  const titleWhere = terms.map(() => `title LIKE ? ESCAPE '\\'`).join(' AND ');
  const titleRows = db
    .prepare(
      `SELECT ${SESSION_COLUMNS} FROM sessions WHERE ${titleWhere} ${options.agent ? 'AND agent = ?' : ''}
       ORDER BY COALESCE(updated_at, 0) DESC LIMIT ?`,
    )
    .all(...terms.map(likePattern), ...(options.agent ? [options.agent] : []), limit) as unknown as SessionRow[];

  const results: SessionSearchResult[] = titleRows.map((row) => ({
    ...toSummary(row),
    hits: [{ idx: -1, role: 'title', toolName: null, snippet: makeSnippet(row.title, terms) }],
    hitCount: 1,
  }));
  const seen = new Map(results.map((result) => [result.key, result]));

  for (const [key, group] of grouped) {
    const existing = seen.get(key);
    if (existing) {
      existing.hitCount += group.hitCount;
      existing.hits = [...existing.hits, ...group.hits].slice(0, hitsPerSession);
      continue;
    }
    if (results.length >= limit) continue;
    const row = db.prepare(`SELECT ${SESSION_COLUMNS} FROM sessions WHERE key = ?`).get(key) as unknown as SessionRow | undefined;
    if (!row) continue;
    const result: SessionSearchResult = { ...toSummary(row), hits: group.hits, hitCount: group.hitCount };
    results.push(result);
    seen.set(key, result);
  }
  return results;
}

export function getSession(db: DatabaseSync, key: string): SessionDetail | undefined {
  const row = db.prepare(`SELECT ${SESSION_COLUMNS} FROM sessions WHERE key = ?`).get(key) as unknown as SessionRow | undefined;
  if (!row) return undefined;
  const messages = db
    .prepare(`SELECT idx, role, text, ts, tool_name FROM messages WHERE session_key = ? ORDER BY idx ASC`)
    .all(key) as unknown as Array<{ idx: number; role: string; text: string; ts: number | null; tool_name: string | null }>;
  return {
    ...toSummary(row),
    messages: messages.map((message) => ({
      idx: message.idx,
      role: message.role,
      text: message.text,
      ts: message.ts ?? null,
      toolName: message.tool_name ?? null,
    })),
  };
}

export function getStats(db: DatabaseSync): Stats {
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS sessions, COALESCE(SUM(message_count), 0) AS messages, COALESCE(SUM(tokens), 0) AS tokens,
              MIN(COALESCE(created_at, updated_at)) AS oldest, MAX(COALESCE(updated_at, created_at)) AS newest
       FROM sessions`,
    )
    .get() as { sessions: number; messages: number; tokens: number; oldest: number | null; newest: number | null };
  const agents = db
    .prepare(`SELECT agent, COUNT(*) AS sessions, COALESCE(SUM(message_count), 0) AS messages FROM sessions GROUP BY agent ORDER BY sessions DESC`)
    .all() as unknown as AgentStats[];
  return {
    sessions: totals.sessions,
    messages: totals.messages,
    tokens: totals.tokens,
    agents,
    oldest: totals.oldest ?? null,
    newest: totals.newest ?? null,
  };
}
