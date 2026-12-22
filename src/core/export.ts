import { AGENT_LABELS } from '../adapters/index.js';
import type { AgentId } from './types.js';
import type { SessionDetail } from './query.js';

function fence(text: string): string {
  let ticks = '```';
  while (text.includes(ticks)) ticks += '`';
  return ticks;
}

export function sessionToMarkdown(session: SessionDetail): string {
  const lines: string[] = [];
  const label = AGENT_LABELS[session.agent as AgentId] ?? session.agent;
  lines.push(`# ${session.title || 'Untitled session'}`, '');
  lines.push(`- **Agent:** ${label}`);
  lines.push(`- **Session:** \`${session.key}\``);
  if (session.cwd) lines.push(`- **Directory:** \`${session.cwd}\``);
  if (session.model) lines.push(`- **Model:** ${session.model}`);
  if (session.createdAt) lines.push(`- **Started:** ${new Date(session.createdAt).toISOString()}`);
  if (session.updatedAt) lines.push(`- **Updated:** ${new Date(session.updatedAt).toISOString()}`);
  lines.push('', '---', '');

  if (session.metadataOnly) {
    lines.push('> This agent keeps only session metadata locally (no transcript available).', '');
    return lines.join('\n');
  }

  for (const message of session.messages) {
    if (message.role === 'user') {
      lines.push('## User', '', message.text, '');
    } else if (message.role === 'assistant') {
      lines.push('## Assistant', '', message.text, '');
    } else if (message.role === 'tool') {
      const name = message.toolName || 'tool';
      const body = message.text || '(empty)';
      const ticks = fence(body);
      lines.push(`### Tool · ${name}`, '', `${ticks}text`, body, ticks, '');
    }
  }
  return lines.join('\n');
}
