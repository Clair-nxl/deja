import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { AGENT_LABELS } from './adapters/index.js';
import { defaultIndexPath, openDb } from './core/db.js';
import { sessionToMarkdown } from './core/export.js';
import { getSession, searchSessions } from './core/query.js';
import { resolveSessionKey, scan } from './core/scan.js';
import type { AgentId } from './core/types.js';
import { runMcpServer } from './mcp/server.js';
import { startServer } from './server/http.js';

export const VERSION = '0.1.0';

interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string | true>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags.set(arg.slice(2, eq), arg.slice(eq + 1));
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          flags.set(arg.slice(2), next);
          i += 1;
        } else {
          flags.set(arg.slice(2), true);
        }
      }
    } else if (arg.startsWith('-') && arg.length > 1) {
      flags.set(arg.slice(1), true);
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function flagString(args: ParsedArgs, name: string): string | undefined {
  const value = args.flags.get(name);
  return typeof value === 'string' ? value : undefined;
}

function homeOverride(args: ParsedArgs): string | undefined {
  return flagString(args, 'home');
}

function openIndexAndScan(args: ParsedArgs) {
  const dbPath = defaultIndexPath();
  const db = openDb({ file: dbPath });
  const report = scan({ db, home: homeOverride(args), env: process.env });
  return { db, dbPath, report };
}

const HELP = `déjà v${VERSION} — search every AI agent session on this machine

Usage
  deja                     Index locally and open the web UI  (default)
  deja index               Refresh the index without opening the UI
  deja search <query>      Search from the terminal
  deja export <session>    Export one session as Markdown or JSON
  deja mcp                 Run the MCP server over stdio (for any MCP client)

Commands
  search   --agent <id>    Only this agent: claude | codex | workbuddy | gemini
           --limit <n>     Max sessions to show (default 10)
           --json          Machine-readable output
  export   --format <fmt>  md (default) or json
           --out <file>    Write to a file instead of stdout
  index / deja              --home <dir>   Read agent data from another home directory
  deja                      --port <n>     Web UI port (default 4317)
  deja                      --no-open      Do not open the browser

MCP clients (Claude Code, Codex, WorkBuddy, …)
  claude mcp add deja -- npx -y deja-memory mcp

Data stays on this machine: the index lives in ~/.deja/index.db (override with DEJA_HOME).
`;

const COLORS: Record<string, string> = {
  dim: '\x1b[2m',
  bold: '\x1b[1m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
  yellow: '\x1b[33m',
  reset: '\x1b[0m',
};

function paint(enabled: boolean, color: keyof typeof COLORS, text: string): string {
  return enabled ? `${COLORS[color]}${text}${COLORS.reset}` : text;
}

function printReport(report: ReturnType<typeof scan>, dbPath: string): void {
  console.log(`déjà — ${report.totalSessions} sessions · ${report.totalMessages} messages (${report.filesChanged} files updated)`);
  for (const [agent, stats] of Object.entries(report.byAgent)) {
    const label = AGENT_LABELS[agent as AgentId] ?? agent;
    console.log(`  ${paint(true, 'cyan', label.padEnd(12))} ${stats.sessions} sessions · ${stats.messages} messages`);
  }
  console.log(paint(true, 'dim', `  index: ${dbPath}`));
}

function openBrowser(url: string): void {
  try {
    const command = process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch {
    /* best effort */
  }
}

async function commandUi(args: ParsedArgs): Promise<void> {
  const { db, report } = openIndexAndScan(args);
  const port = Number(flagString(args, 'port')) || 4317;
  const server = await startServer({ db, version: VERSION, port });
  printReport(report, defaultIndexPath());
  console.log(paint(true, 'bold', `\n  → ${server.url}`));
  console.log(paint(true, 'dim', '  Press Ctrl+C to stop.\n'));
  if (!args.flags.has('no-open') && !process.env.DEJA_NO_OPEN) openBrowser(server.url);

  const shutdown = () => {
    void server.close().then(() => {
      try {
        db.close();
      } catch {
        /* ignore */
      }
      process.exit(0);
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

function commandIndex(args: ParsedArgs): void {
  const { db, dbPath, report } = openIndexAndScan(args);
  printReport(report, dbPath);
  db.close();
}

function commandSearch(args: ParsedArgs): void {
  const query = args.positionals.slice(1).join(' ').trim();
  if (!query) {
    console.error('Usage: deja search <query> [--agent <id>] [--limit <n>] [--json]');
    process.exitCode = 1;
    return;
  }
  const { db } = openIndexAndScan(args);
  const agent = flagString(args, 'agent');
  const limit = Number(flagString(args, 'limit')) || 10;
  const results = searchSessions(db, query, { agent, limit });
  db.close();

  if (args.flags.has('json')) {
    console.log(JSON.stringify({ query, sessions: results }, null, 2));
    return;
  }
  if (results.length === 0) {
    console.log(`No sessions matched "${query}".`);
    return;
  }
  const color = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
  console.log(paint(color, 'dim', `${results.length} session(s) for "${query}"\n`));
  results.forEach((session, index) => {
    const label = AGENT_LABELS[session.agent as AgentId] ?? session.agent;
    const when = session.updatedAt ? new Date(session.updatedAt).toISOString().slice(0, 16).replace('T', ' ') : 'unknown';
    console.log(`${paint(color, 'cyan', `${index + 1}. [${label}]`)} ${paint(color, 'bold', session.title)}`);
    console.log(paint(color, 'dim', `   ${when} · ${session.messageCount} msgs · ${session.key}`));
    for (const hit of session.hits) {
      console.log(`   ${paint(color, 'magenta', '›')} ${hit.snippet}`);
    }
    console.log('');
  });
}

function commandExport(args: ParsedArgs): void {
  const target = args.positionals[1];
  if (!target) {
    console.error('Usage: deja export <session-key> [--format md|json] [--out <file>]');
    process.exitCode = 1;
    return;
  }
  const { db } = openIndexAndScan(args);
  const key = resolveSessionKey(db, target);
  if (!key) {
    const matches = db.prepare(`SELECT key, title FROM sessions WHERE key LIKE ? LIMIT 8`).all(`%${target}%`) as Array<{ key: string; title: string }>;
    if (matches.length > 1) {
      console.error(`"${target}" is ambiguous. Did you mean one of:\n${matches.map((m) => `  ${m.key}  ${m.title}`).join('\n')}`);
    } else {
      console.error(`No session matches "${target}". Try: deja search <query>`);
    }
    db.close();
    process.exitCode = 1;
    return;
  }
  const session = getSession(db, key);
  db.close();
  if (!session) {
    console.error(`Session ${key} not found.`);
    process.exitCode = 1;
    return;
  }
  const format = flagString(args, 'format') ?? 'md';
  const output = format === 'json' ? JSON.stringify(session, null, 2) : sessionToMarkdown(session);
  const out = flagString(args, 'out');
  if (out) {
    fs.writeFileSync(out, `${output}\n`, 'utf8');
    console.log(`Wrote ${out}`);
  } else {
    process.stdout.write(`${output}\n`);
  }
}

async function commandMcp(args: ParsedArgs): Promise<void> {
  const { db } = openIndexAndScan(args);
  await runMcpServer({ db, version: VERSION });
  try {
    db.close();
  } catch {
    /* ignore */
  }
}

export async function main(argv: string[]): Promise<void> {
  const args = parseArgs(argv);
  const command = args.positionals[0] ?? 'ui';

  if (args.flags.has('help') || args.flags.has('h') || command === 'help') {
    process.stdout.write(HELP);
    return;
  }
  if (args.flags.has('version') || args.flags.has('v') || args.flags.has('V')) {
    console.log(VERSION);
    return;
  }

  switch (command) {
    case 'ui':
    case 'open':
    case 'serve':
      await commandUi(args);
      return;
    case 'index':
      commandIndex(args);
      return;
    case 'search':
      commandSearch(args);
      return;
    case 'export':
      commandExport(args);
      return;
    case 'mcp':
      await commandMcp(args);
      return;
    default:
      console.error(`Unknown command: ${command}\n`);
      process.stdout.write(HELP);
      process.exitCode = 1;
  }
}
