/**
 * The activity feed's vocabulary: one SDK message, or one tool call, as a
 * sentence a person would say. The feed itself lives in memory in main
 * (session/feed.ts), fed by the runner from the SDK stream; nothing reads
 * `~/.claude` any more.
 */
export type { RunEvent } from '../../shared/ipc';
import type { RunEvent } from '../../shared/ipc';

export const FEED_LIMIT = 60;
const TEXT_LIMIT = 120;
const COMMAND_LIMIT = 60;

const ROLE_WORD: Record<string, string> = { ba: 'BA', engineer: 'Engineer', qa: 'QA' };

const FOREMAN_TOOL_WORDS: Record<string, string> = {
  get_ticket: 'Reading the ticket',
  list_tickets: 'Listing the tickets',
  write_requirements: 'Recording the requirements',
  write_impl_notes: 'Recording what was built',
  write_test_report: 'Recording the test results',
  ask_question: 'Asking you a question',
};

function relative(p: unknown, base: string): string {
  if (typeof p !== 'string') return '';
  return p.startsWith(`${base}/`) ? p.slice(base.length + 1) : p;
}

function clip(s: string, limit: number): string {
  return s.length > limit ? `${s.slice(0, limit)}…` : s;
}

/** Tool calls that are plumbing, not work. A person gains nothing from seeing them. */
const HIDDEN: ReadonlySet<string> = new Set(['ToolSearch']);

/**
 * One tool call as a sentence a person would say, or null for plumbing. A
 * tool this does not know keeps its name; another server's MCP tool is read
 * as words, because `mcp__nimbalyst__update_session_meta` is not a sentence.
 */
export function summarise(name: string, input: Record<string, unknown>, base: string): string | null {
  if (HIDDEN.has(name)) return null;
  const foreman = /^mcp__foreman__([a-z_]+)$/.exec(name);
  if (foreman) return FOREMAN_TOOL_WORDS[foreman[1]] ?? foreman[1].replace(/_/g, ' ');
  const mcp = /^mcp__[^_]+(?:_[^_]+)*__([a-z0-9_]+)$/i.exec(name);
  if (mcp) {
    const words = mcp[1].replace(/_/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  switch (name) {
    case 'Read':
      return `Reading ${relative(input.file_path, base)}`;
    case 'Edit':
    case 'NotebookEdit':
      return `Editing ${relative(input.file_path ?? input.notebook_path, base)}`;
    case 'Write':
      return `Writing ${relative(input.file_path, base)}`;
    case 'Glob':
      return `Looking for ${String(input.pattern ?? '')}`;
    case 'Grep':
      return `Searching for "${String(input.pattern ?? '')}"`;
    case 'Bash': {
      const description = typeof input.description === 'string' ? input.description.trim() : '';
      if (description) return description;
      return `Running ${clip(String(input.command ?? '').trim(), COMMAND_LIMIT)}`;
    }
    case 'Task':
    case 'Agent': {
      const role = String(input.subagent_type ?? '').replace(/^foreman:/, '');
      return role ? `Handing to ${ROLE_WORD[role] ?? role}` : 'Handing to a subagent';
    }
    default:
      return name;
  }
}

/**
 * The events in one assistant message from the live SDK stream. Same shape as
 * a transcript line's content: tool calls become sentences, text keeps its
 * first line.
 */
export function eventsFromAssistant(
  message: { content: ReadonlyArray<{ type: string; text?: string; name?: string; input?: unknown }> },
  at: string,
  base: string
): RunEvent[] {
  const out: RunEvent[] = [];
  for (const part of message.content) {
    if (part.type === 'tool_use' && typeof part.name === 'string') {
      const summary = summarise(part.name, (part.input ?? {}) as Record<string, unknown>, base);
      if (summary) out.push({ at, kind: 'tool', summary });
    } else if (part.type === 'text' && typeof part.text === 'string') {
      const line = part.text.split('\n').map((l) => l.trim()).find(Boolean);
      if (line) out.push({ at, kind: 'text', summary: clip(line, TEXT_LIMIT) });
    }
  }
  return out;
}
