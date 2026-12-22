import fs from 'node:fs';
import os from 'node:os';
import type { DatabaseSync, StatementSync } from 'node:sqlite';
import { ADAPTERS } from '../adapters/index.js';
import type { AgentAdapter, AgentId, ParseContext, RawSession } from './types.js';
import { titleFromText } from './util.js';

export interface ScanOptions {
  db: DatabaseSync;
  /** Overrides os.homedir(); tests point this at fixture trees. */
  home?: string;
  env?: NodeJS.ProcessEnv;
}

export interface ScanReport {
  totalSessions: number;
  totalMessages: number;
  filesChanged: number;
  filesRemoved: number;
  sessionsIndexed: number;
  byAgent: Record<string, { sessions: number; messages: number }>;
}

interface FileRow {
  path: string;
  mtime_ms: number;
  size: number;
}

interface Statements {
  upsertFile: StatementSync;
  deleteFile: StatementSync;
  deleteSession: StatementSync;
  deleteMessages: StatementSync;
  deleteFts: StatementSync;
  insertSession: StatementSync;
  insertMessage: StatementSync;
  insertFts: StatementSync;
  sessionsForSource: StatementSync;
}

function prepareStatements(db: DatabaseSync): Statements {
  return {
    upsertFile: db.prepare(
      `INSERT INTO files(path, mtime_ms, size, indexed_at) VALUES(?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET mtime_ms = excluded.mtime_ms, size = excluded.size, indexed_at = excluded.indexed_at`,
    ),
    deleteFile: db.prepare(`DELETE FROM files WHERE path = ?`),
    deleteSession: db.prepare(`DELETE FROM sessions WHERE key = ?`),
    deleteMessages: db.prepare(`DELETE FROM messages WHERE session_key = ?`),
    deleteFts: db.prepare(`DELETE FROM messages_fts WHERE session_key = ?`),
    insertSession: db.prepare(
      `INSERT INTO sessions(key, agent, title, cwd, model, created_at, updated_at, message_count, tokens, metadata_only, source_path)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         agent = excluded.agent, title = excluded.title, cwd = excluded.cwd, model = excluded.model,
         created_at = excluded.created_at, updated_at = excluded.updated_at,
         message_count = excluded.message_count, tokens = excluded.tokens,
         metadata_only = excluded.metadata_only, source_path = excluded.source_path`,
    ),
    insertMessage: db.prepare(
      `INSERT OR REPLACE INTO messages(session_key, idx, role, text, ts, tool_name) VALUES(?, ?, ?, ?, ?, ?)`,
    ),
    insertFts: db.prepare(`INSERT INTO messages_fts(text, session_key, idx, role) VALUES(?, ?, ?, ?)`),
    sessionsForSource: db.prepare(`SELECT key FROM sessions WHERE source_path = ?`),
  };
}

function deleteSessionsBySource(db: DatabaseSync, statements: Statements, sourcePath: string): number {
  const rows = statements.sessionsForSource.all(sourcePath) as Array<{ key: string }>;
  for (const row of rows) {
    statements.deleteMessages.run(row.key);
    statements.deleteFts.run(row.key);
    statements.deleteSession.run(row.key);
  }
  return rows.length;
}

function insertSession(db: DatabaseSync, statements: Statements, session: RawSession, sourcePath: string): number {
  const title = (session.title || '').slice(0, 200) || 'Untitled session';
  const realMessageCount = session.messages.length;
  const messages = session.messages.slice();
  if (messages.length === 0 && session.metadataOnly) {
    // No local transcript: still index the title so the session is findable.
    messages.push({ role: 'title', text: title, ts: session.updatedAt ?? session.createdAt });
  }

  const firstTs = messages.find((message) => message.ts !== undefined)?.ts;
  const lastTs = [...messages].reverse().find((message) => message.ts !== undefined)?.ts;
  const createdAt = session.createdAt ?? firstTs ?? lastTs ?? null;
  const updatedAt = session.updatedAt ?? lastTs ?? firstTs ?? createdAt;

  statements.insertSession.run(
    session.key,
    session.agent,
    title,
    session.cwd ?? null,
    session.model ?? null,
    createdAt,
    updatedAt,
    realMessageCount,
    session.tokens ?? null,
    session.metadataOnly ? 1 : 0,
    sourcePath,
  );

  messages.forEach((message, idx) => {
    statements.insertMessage.run(session.key, idx, message.role, message.text, message.ts ?? null, message.toolName ?? null);
    if (message.text.trim()) {
      statements.insertFts.run(message.text, session.key, idx, message.role);
    }
  });

  return realMessageCount;
}

export function scan(options: ScanOptions): ScanReport {
  const { db } = options;
  const home = options.home ?? os.homedir();
  const env = options.env ?? process.env;
  const statements = prepareStatements(db);
  const ctx: ParseContext = { home, env, cache: new Map() };

  // Discover files per adapter. First adapter to claim a path wins.
  const discovered = new Map<string, AgentAdapter>();
  const adapterHome = new Map<AgentId, string>();
  for (const adapter of ADAPTERS) {
    adapterHome.set(adapter.id, home);
    let files: string[] = [];
    try {
      files = adapter.discover(home, env);
    } catch {
      files = [];
    }
    for (const file of files) {
      if (!discovered.has(file)) discovered.set(file, adapter);
    }
  }

  const known = new Map<string, FileRow>();
  for (const row of db.prepare(`SELECT path, mtime_ms, size FROM files`).all() as unknown as FileRow[]) {
    known.set(row.path, row);
  }

  let filesChanged = 0;
  let filesRemoved = 0;
  let sessionsIndexed = 0;

  // Drop files that disappeared (or whose adapter is gone).
  for (const path of known.keys()) {
    if (!discovered.has(path)) {
      db.exec('BEGIN');
      try {
        deleteSessionsBySource(db, statements, path);
        statements.deleteFile.run(path);
        db.exec('COMMIT');
        filesRemoved += 1;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  }

  for (const [file, adapter] of discovered) {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    const previous = known.get(file);
    if (previous && previous.mtime_ms === stat.mtimeMs && previous.size === stat.size) continue;

    db.exec('BEGIN');
    try {
      deleteSessionsBySource(db, statements, file);
      let sessions: RawSession[] = [];
      try {
        sessions = adapter.parse(file, ctx);
      } catch {
        sessions = [];
      }
      for (const session of sessions) {
        if (!session.key) continue;
        insertSession(db, statements, session, file);
        sessionsIndexed += 1;
      }
      statements.upsertFile.run(file, stat.mtimeMs, stat.size, Date.now());
      db.exec('COMMIT');
      filesChanged += 1;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const totals = db
    .prepare(`SELECT COUNT(*) AS sessions, COALESCE(SUM(message_count), 0) AS messages FROM sessions`)
    .get() as { sessions: number; messages: number };
  const byAgent: ScanReport['byAgent'] = {};
  for (const row of db
    .prepare(`SELECT agent, COUNT(*) AS sessions, COALESCE(SUM(message_count), 0) AS messages FROM sessions GROUP BY agent`)
    .all() as Array<{ agent: string; sessions: number; messages: number }>) {
    byAgent[row.agent] = { sessions: row.sessions, messages: row.messages };
  }

  return {
    totalSessions: totals.sessions,
    totalMessages: totals.messages,
    filesChanged,
    filesRemoved,
    sessionsIndexed,
    byAgent,
  };
}

/** Resolve a user-entered session key: exact match first, then unique suffix match. */
export function resolveSessionKey(db: DatabaseSync, input: string): string | undefined {
  const exact = db.prepare(`SELECT key FROM sessions WHERE key = ?`).get(input) as { key?: string } | undefined;
  if (exact?.key) return exact.key;
  const rows = db.prepare(`SELECT key FROM sessions WHERE key LIKE ? LIMIT 10`).all(`%${input}%`) as Array<{ key: string }>;
  if (rows.length === 1) return rows[0].key;
  return undefined;
}

const MAX_TITLE = 88;
export function tidyTitle(text: string): string {
  return titleFromText(text, MAX_TITLE);
}
