import { nextRun } from './transitions';
import type { RoleId } from './types';
import type { RunOptions } from './agentSession';
import type { TicketRecord } from '../store/ticketSchema';
import type { ForemanStorage } from '../host';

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

export function tick(
  records: TicketRecord[],
  start: (role: RoleId, id: string, opts: RunOptions) => boolean,
  nowMs: number = Date.now()
): Started[] {
  const started: Started[] = [];
  for (const record of records) {
    const role = nextRun(record, nowMs);
    if (!role) continue;
    const retry = record.ticket.retry ?? { attempt: 0, limit: 3 };
    if (start(role, record.ticket.id, { attempt: retry.attempt, limit: retry.limit })) {
      started.push({ id: record.ticket.id, role });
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
