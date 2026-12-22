import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AgentAdapter, RawSession } from '../core/types.js';
import { toMs } from '../core/util.js';

interface SessionRow {
  id?: unknown;
  title?: unknown;
  custom_title?: unknown;
  cwd?: unknown;
  model?: unknown;
  created_at?: unknown;
  updated_at?: unknown;
  deleted_at?: unknown;
}

function workbuddyDb(home: string, env: NodeJS.ProcessEnv): string {
  const base = env.WORKBUDDY_HOME?.trim() || path.join(home, '.workbuddy');
  return path.join(base, 'workbuddy.db');
}

function parseWorkBuddyDb(file: string): RawSession[] {
  if (!fs.existsSync(file)) return [];
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const rows = db
      .prepare(
        `SELECT id, title, custom_title, cwd, model, created_at, updated_at, deleted_at
         FROM sessions WHERE deleted_at IS NULL ORDER BY updated_at DESC`,
      )
      .all() as SessionRow[];

    const sessions: RawSession[] = [];
    for (const row of rows) {
      if (typeof row.id !== 'string' || !row.id) continue;
      const title =
        (typeof row.custom_title === 'string' && row.custom_title.trim()) ||
        (typeof row.title === 'string' && row.title.trim()) ||
        'Untitled WorkBuddy session';
      sessions.push({
        key: `workbuddy:${row.id}`,
        agent: 'workbuddy',
        title,
        cwd: typeof row.cwd === 'string' && row.cwd ? row.cwd : undefined,
        model: typeof row.model === 'string' && row.model ? row.model : undefined,
        createdAt: toMs(row.created_at),
        updatedAt: toMs(row.updated_at) ?? toMs(row.created_at),
        metadataOnly: true,
        messages: [],
      });
    }
    return sessions;
  } catch {
    return [];
  } finally {
    try {
      db?.close();
    } catch {
      /* ignore */
    }
  }
}

export const workbuddyAdapter: AgentAdapter = {
  id: 'workbuddy',
  label: 'WorkBuddy',
  discover(home, env) {
    const file = workbuddyDb(home, env);
    return fs.existsSync(file) ? [file] : [];
  },
  parse(file) {
    return parseWorkBuddyDb(file);
  },
};
