import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { DatabaseSync } from 'node:sqlite';
import { sessionToMarkdown } from '../core/export.js';
import { getSession, getStats, listSessions, searchSessions } from '../core/query.js';
import { renderUI } from './ui.js';

export interface ServerOptions {
  db: DatabaseSync;
  version: string;
  port?: number;
  host?: string;
}

export interface RunningServer {
  url: string;
  port: number;
  server: http.Server;
  close(): Promise<void>;
}

function send(res: http.ServerResponse, status: number, body: string, headers: Record<string, string>): void {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  send(res, status, JSON.stringify(payload), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
}

function intParam(value: string | null, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

async function listen(server: http.Server, host: string, preferredPort: number): Promise<number> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const port = preferredPort === 0 ? 0 : preferredPort + attempt;
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => {
          server.removeListener('listening', onListening);
          reject(error);
        };
        const onListening = () => {
          server.removeListener('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });
      return (server.address() as AddressInfo).port;
    } catch (error) {
      if (preferredPort !== 0 && (error as NodeJS.ErrnoException).code === 'EADDRINUSE') continue;
      throw error;
    }
  }
  throw new Error(`No free port found near ${preferredPort}`);
}

export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const { db, version } = options;
  const host = options.host ?? '127.0.0.1';

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const pathname = decodeURIComponent(url.pathname);

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method not allowed' });
      return;
    }

    try {
      if (pathname === '/' || pathname === '/index.html') {
        send(res, 200, renderUI(version), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return;
      }

      if (pathname === '/api/stats') {
        sendJson(res, 200, getStats(db));
        return;
      }

      if (pathname === '/api/sessions') {
        const q = (url.searchParams.get('q') ?? '').trim();
        const agent = url.searchParams.get('agent')?.trim() || undefined;
        const limit = intParam(url.searchParams.get('limit'), 20, 1, 100);
        if (q) {
          sendJson(res, 200, { query: q, sessions: searchSessions(db, q, { agent, limit }) });
        } else {
          const offset = intParam(url.searchParams.get('offset'), 0, 0, 100000);
          sendJson(res, 200, { sessions: listSessions(db, { agent, limit, offset }) });
        }
        return;
      }

      if (pathname.startsWith('/api/sessions/')) {
        const key = pathname.slice('/api/sessions/'.length);
        const session = getSession(db, key);
        if (!session) {
          sendJson(res, 404, { error: 'session not found' });
          return;
        }
        sendJson(res, 200, session);
        return;
      }

      if (pathname.startsWith('/api/export/')) {
        let key = pathname.slice('/api/export/'.length);
        if (key.endsWith('.md')) key = key.slice(0, -3);
        const session = getSession(db, key);
        if (!session) {
          sendJson(res, 404, { error: 'session not found' });
          return;
        }
        const filename = `deja-${session.key.replace(/[^a-zA-Z0-9_-]+/g, '-')}.md`;
        send(res, 200, sessionToMarkdown(session), {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store',
        });
        return;
      }

      sendJson(res, 404, { error: 'not found' });
    } catch (error) {
      sendJson(res, 500, { error: error instanceof Error ? error.message : 'internal error' });
    }
  });

  const port = await listen(server, host, options.port ?? 4317);
  return {
    port,
    url: `http://${host}:${port}`,
    server,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}
