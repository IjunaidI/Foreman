import { nextRun, inFlight } from './transitions';
import type { RoleId } from './types';
import type { TicketRecord } from './ticketSchema';

export interface RunOptions {
  /** Set when Engineer is re-run after a failed verdict; names the failure in the prompt. */
  attempt?: number;
  limit?: number;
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

/** Roles that write to the workspace. Until Plan 8b gives each ticket a worktree, only one of these runs at a time. */
const BUILDING: ReadonlySet<RoleId> = new Set<RoleId>(['engineer', 'qa']);

export async function tick(
  records: TicketRecord[],
  start: (role: RoleId, id: string, opts: RunOptions) => boolean | Promise<boolean>,
  nowMs: number = Date.now()
): Promise<Started[]> {
  const started: Started[] = [];
  let building = records.some((r) => inFlight(r, nowMs) && r.ticket.run !== undefined && BUILDING.has(r.ticket.run.role));
  for (const record of records) {
    const role = nextRun(record, nowMs);
    if (!role) continue;
    if (BUILDING.has(role) && building) continue;
    const retry = record.ticket.retry ?? { attempt: 0, limit: 3 };
    if (await start(role, record.ticket.id, { attempt: retry.attempt, limit: retry.limit })) {
      started.push({ id: record.ticket.id, role });
      if (BUILDING.has(role)) building = true;
    }
  }
  return started;
}
