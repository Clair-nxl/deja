import type { AgentAdapter, AgentId } from '../core/types.js';
import { claudeAdapter } from './claude.js';
import { codexAdapter } from './codex.js';
import { geminiAdapter } from './gemini.js';
import { workbuddyAdapter } from './workbuddy.js';

export const ADAPTERS: AgentAdapter[] = [claudeAdapter, codexAdapter, workbuddyAdapter, geminiAdapter];

export const AGENT_LABELS: Record<AgentId, string> = {
  claude: claudeAdapter.label,
  codex: codexAdapter.label,
  workbuddy: workbuddyAdapter.label,
  gemini: geminiAdapter.label,
};

export function isAgentId(value: string): value is AgentId {
  return value in AGENT_LABELS;
}
