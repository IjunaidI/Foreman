import { startRun } from './foremanClient';
import type { RoleId } from '../../shared/types';
import type { RunOptions } from '../../shared/autopilot';
import type { StartRunResult } from '../../shared/ipc';

export type { RoleId, RunOptions };

/**
 * Ask main to start a role on a ticket.
 *
 * Main owns the run: it records `prepare_run`, spawns the session with the
 * role as the main-thread agent, and records `finish_run` when it ends. This
 * resolves as soon as the run is recorded — minutes before it ends — so a
 * click handler can await it. A second request for the same role and ticket
 * is refused by main with a reason, which is what the board shows.
 */
export async function startRole(
  role: RoleId,
  ticketId: string,
  opts: RunOptions = {}
): Promise<StartRunResult> {
  return startRun({ role, id: ticketId, ...opts });
}

export const startBA = (ticketId: string): Promise<StartRunResult> => startRole('ba', ticketId);
