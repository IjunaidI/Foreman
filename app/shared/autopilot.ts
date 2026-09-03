import { nextRun, inFlight } from './transitions';
import type { RoleId } from './types';
import type { TicketRecord } from './ticketSchema';
import type { ForemanStorage } from '../renderer/host';

export interface RunOptions {
  /** Set when Engineer is re-run after a failed verdict; names the failure in the prompt. */
  attempt?: number;
  limit?: number;
  /** Fires after the run ends however it ends. How a finished session reloads the board. */
  onSettled?: () => void;
}

/**
 * The autopilot: after every board load, start whatever `nextRun` allows.
 *
 * It is a pure walk. Everything that makes it safe — never pre-empting a
 * person, never restarting a role that left no evidence, never doubling a
 * run — is decided in `nextRun` and in `startRole`'s in-flight guard, both
 * tested on their own. This function only asks and reports.
 */

export const AUTO_KEY = 'foreman.autopilot';

export interface Started {
  id: string;
  role: RoleId;
}

/** Roles that write to the workspace. Until Plan 8b gives each ticket a worktree, only one of these runs at a time. */
const BUILDING: ReadonlySet<RoleId> = new Set<RoleId>(['engineer', 'qa']);

export function tick(
  records: TicketRecord[],
  start: (role: RoleId, id: string, opts: RunOptions) => boolean,
  nowMs: number = Date.now()
): Started[] {
  const started: Started[] = [];
  let building = records.some((r) => inFlight(r, nowMs) && r.ticket.run !== undefined && BUILDING.has(r.ticket.run.role));
  for (const record of records) {
    const role = nextRun(record, nowMs);
    if (!role) continue;
    if (BUILDING.has(role) && building) continue;
    const retry = record.ticket.retry ?? { attempt: 0, limit: 3 };
    if (start(role, record.ticket.id, { attempt: retry.attempt, limit: retry.limit })) {
      started.push({ id: record.ticket.id, role });
      if (BUILDING.has(role)) building = true;
    }
  }
  return started;
}

/** On unless a person turned it off. A11: the default is unattended. */
export function readAuto(storage: ForemanStorage): boolean {
  return storage.get<boolean>(AUTO_KEY) !== false;
}

export function writeAuto(storage: ForemanStorage, on: boolean): Promise<void> {
  return storage.set(AUTO_KEY, on);
}
