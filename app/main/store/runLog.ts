import { open, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { RoleId } from '../../shared/types';

/**
 * The live feed's source: the transcript the Claude CLI writes for every
 * session Foreman starts. Nothing the agent does is needed; this reads what
 * is already on disk. Layout and naming are from
 * docs/host-contracts/2026-09-02-sendprompt-cwd-and-transcripts.md — the
 * delegating session is in `<id>.jsonl` and the role's real work is in
 * `<id>/subagents/*.jsonl` beside it.
 */

export interface RunEvent {
  at: string;
  kind: 'text' | 'tool';
  summary: string;
}

export const FEED_LIMIT = 60;
const TEXT_LIMIT = 120;
const COMMAND_LIMIT = 60;

/** How the CLI names a project directory: every non-alphanumeric character becomes a dash. */
export function projectDirName(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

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

interface AssistantLine {
  type?: string;
  timestamp?: string;
  message?: { content?: Array<{ type?: string; text?: string; name?: string; input?: unknown }> };
}

/** Assistant lines become events; everything else — tool results, hooks, queue noise — is ignored. */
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

export function eventsFromLines(lines: string[], base: string): RunEvent[] {
  const out: RunEvent[] = [];
  for (const raw of lines) {
    if (!raw.trim()) continue;
    let parsed: AssistantLine;
    try {
      parsed = JSON.parse(raw) as AssistantLine;
    } catch {
      continue;
    }
    if (parsed.type !== 'assistant' || !Array.isArray(parsed.message?.content)) continue;
    const at = typeof parsed.timestamp === 'string' ? parsed.timestamp : '';
    for (const part of parsed.message!.content!) {
      if (part.type === 'tool_use' && typeof part.name === 'string') {
        const input = typeof part.input === 'object' && part.input !== null
          ? (part.input as Record<string, unknown>)
          : {};
        const summary = summarise(part.name, input, base);
        if (summary) out.push({ at, kind: 'tool', summary });
      } else if (part.type === 'text' && typeof part.text === 'string') {
        const first = part.text.split('\n').find((l) => l.trim())?.trim() ?? '';
        if (first) out.push({ at, kind: 'text', summary: clip(first, TEXT_LIMIT) });
      }
    }
  }
  return out;
}

export interface RunLogSource {
  configDir: string;
  workspacePath: string;
  ticketId: string;
  role: RoleId | null;
  /** Known after the run, from `runs[]`. During a run the prompt is the match. */
  sessionId?: string;
}

/** The first line of a file without reading all of it — transcripts run to megabytes. */
async function firstLine(file: string): Promise<string> {
  const handle = await open(file, 'r');
  try {
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    return buf.toString('utf8', 0, bytesRead).split('\n')[0] ?? '';
  } finally {
    await handle.close();
  }
}

async function findTranscript(dir: string, src: RunLogSource): Promise<string | undefined> {
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith('.jsonl'));
  } catch {
    return undefined;
  }
  if (src.sessionId && names.includes(`${src.sessionId}.jsonl`)) return `${src.sessionId}.jsonl`;

  const candidates: Array<{ name: string; mtime: number }> = [];
  for (const name of names) {
    const file = path.join(dir, name);
    let head: string;
    try {
      head = await firstLine(file);
    } catch {
      continue;
    }
    const namesTicket = head.includes(`Foreman ticket ${src.ticketId}`);
    const namesRole = src.role === null || head.includes(`foreman:${src.role}`);
    if (!namesTicket || !namesRole) continue;
    candidates.push({ name, mtime: (await stat(file)).mtimeMs });
  }
  candidates.sort((a, b) => b.mtime - a.mtime);
  return candidates[0]?.name;
}

export async function readRunLog(src: RunLogSource): Promise<RunEvent[]> {
  const dir = path.join(src.configDir, 'projects', projectDirName(src.workspacePath));
  const name = await findTranscript(dir, src);
  if (!name) return [];

  const lines = (await readFile(path.join(dir, name), 'utf8')).split('\n');
  const subagents = path.join(dir, name.slice(0, -'.jsonl'.length), 'subagents');
  try {
    for (const sub of await readdir(subagents)) {
      if (!sub.endsWith('.jsonl')) continue;
      lines.push(...(await readFile(path.join(subagents, sub), 'utf8')).split('\n'));
    }
  } catch {
    // No subagent directory: the main session did the work itself.
  }

  return eventsFromLines(lines, src.workspacePath)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .slice(-FEED_LIMIT);
}
