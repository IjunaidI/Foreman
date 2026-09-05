import { nextRun, inFlight } from './transitions';
import type { RoleId } from './types';
import type { TicketRecord } from './ticketSchema';

export interface RunOptions {
  /** Set when Engineer is re-run after a failed verdict; names the failure in the prompt. */
  attempt?: number;
  limit?: number;
  /** Engineer started to resolve a sync conflict (Plan 9), `files` the conflicted paths; BA started because the person wrote (Plan 12). */
  task?: 'resolve' | 'reply';
  files?: string[];
}

/**
 * Whether BA is being started to answer the person (Plan 12): the chat's
 * last message is theirs and BA has written requirements before. A first
 * run reads the request off the ticket as it always did.
 */
export function replyDue(record: TicketRecord): boolean {
  if (record.requirements === null) return false;
  const messages = record.chat?.messages ?? [];
  const last = messages[messages.length - 1];
  return last !== undefined && last.from === 'person';
}

export interface TickOptions {
  /**
   * Whether each ticket builds in its own worktree (Plan 8b). True for a git
   * project with a commit, where the store gives Engineer and QA a worktree
   * each; false for anything else, where every role works in the project and
   * two Engineers at once would edit the same files.
   */
  isolated?: boolean;
}

/**
 * The autopilot: after every board load, start whatever `nextRun` allows.
 *
 * It is a pure walk. Everything that makes it safe — never pre-empting a
 * person, never restarting a role that left no evidence, never doubling a
 * run — is decided in `nextRun` and in main's one-run-per-role guard, both
 * tested on their own. This function only asks and reports. `start` may be
 * async because main records `prepare_run` before it can say a run began.
 */

export interface Started {
  id: string;
  role: RoleId;
}

/** Roles that write to the project. Without worktrees, only one of these runs at a time. */
const BUILDING: ReadonlySet<RoleId> = new Set<RoleId>(['engineer', 'qa']);

export async function tick(
  records: TicketRecord[],
  start: (role: RoleId, id: string, opts: RunOptions) => boolean | Promise<boolean>,
  nowMs: number = Date.now(),
  options: TickOptions = {}
): Promise<Started[]> {
  const started: Started[] = [];
  const serialise = !options.isolated;
  let building = records.some((r) => inFlight(r, nowMs) && r.ticket.run !== undefined && BUILDING.has(r.ticket.run.role));
  for (const record of records) {
    const role = nextRun(record, nowMs);
    if (!role) continue;
    if (serialise && BUILDING.has(role) && building) continue;
    const retry = record.ticket.retry ?? { attempt: 0, limit: 3 };
    const task = role === 'engineer' && record.ticket.sync
      ? { task: 'resolve' as const, files: record.ticket.sync.files }
      : role === 'ba' && replyDue(record)
        ? { task: 'reply' as const }
        : {};
    if (await start(role, record.ticket.id, { attempt: retry.attempt, limit: retry.limit, ...task })) {
      started.push({ id: record.ticket.id, role });
      if (BUILDING.has(role)) building = true;
    }
  }
  return started;
}
