import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const SCHEMA_VERSION = 1;

export interface DbOpenOptions {
  /** Path to the SQLite file, or `:memory:` for tests. */
  file: string;
}

/** Where deja keeps its index unless DEJA_HOME overrides it. */
export function defaultIndexPath(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.DEJA_HOME?.trim() || path.join(os.homedir(), '.deja');
  return path.join(base, 'index.db');
}

export function openDb({ file }: DbOpenOptions): DatabaseSync {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 4000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  const current = db.prepare(`SELECT value FROM meta WHERE key = 'schema_version'`).get() as { value?: string } | undefined;
  const currentVersion = current?.value ? Number(current.value) : 0;

  if (currentVersion !== 0 && currentVersion !== SCHEMA_VERSION) {
    // The index is derived data: a schema bump simply rebuilds it on next scan.
    db.exec(`DROP TABLE IF EXISTS messages_fts; DROP TABLE IF EXISTS messages; DROP TABLE IF EXISTS sessions; DROP TABLE IF EXISTS files;`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS files (
      path TEXT PRIMARY KEY,
      mtime_ms REAL NOT NULL,
      size INTEGER NOT NULL,
      indexed_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      key TEXT PRIMARY KEY,
      agent TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      cwd TEXT,
      model TEXT,
      created_at INTEGER,
      updated_at INTEGER,
      message_count INTEGER NOT NULL DEFAULT 0,
      tokens INTEGER,
      metadata_only INTEGER NOT NULL DEFAULT 0,
      source_path TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_agent ON sessions(agent, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sessions_source ON sessions(source_path);

    CREATE TABLE IF NOT EXISTS messages (
      session_key TEXT NOT NULL,
      idx INTEGER NOT NULL,
      role TEXT NOT NULL,
      text TEXT NOT NULL,
      ts INTEGER,
      tool_name TEXT,
      PRIMARY KEY (session_key, idx)
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
      text,
      session_key UNINDEXED,
      idx UNINDEXED,
      role UNINDEXED,
      tokenize = 'trigram'
    );
  `);

  db.prepare(`INSERT INTO meta(key, value) VALUES('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(
    String(SCHEMA_VERSION),
  );
}
