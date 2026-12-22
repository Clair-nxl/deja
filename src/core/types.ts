export type AgentId = 'claude' | 'codex' | 'workbuddy' | 'gemini';

export type Role = 'user' | 'assistant' | 'tool' | 'system' | 'title';

export interface RawMessage {
  role: Role;
  text: string;
  ts?: number;
  toolName?: string;
}

export interface RawSession {
  /** Globally unique key, prefixed with the agent id (e.g. `claude:abc`). */
  key: string;
  agent: AgentId;
  title?: string;
  cwd?: string;
  model?: string;
  createdAt?: number;
  updatedAt?: number;
  tokens?: number;
  /** True when only session metadata is available (no local transcript). */
  metadataOnly?: boolean;
  messages: RawMessage[];
}

export interface ParseContext {
  home: string;
  env: NodeJS.ProcessEnv;
  /** Per-scan scratch space so adapters can load shared indexes once. */
  cache: Map<string, unknown>;
}

export interface AgentAdapter {
  id: AgentId;
  label: string;
  /** Absolute paths of the files this adapter wants indexed (deduplicated by the scanner). */
  discover(home: string, env: NodeJS.ProcessEnv): string[];
  parse(file: string, ctx: ParseContext): RawSession[];
}
