import { gateAfter } from './stages';
import { DEFAULT_RETRY_LIMIT } from './types';
import type { GateId, GateVerdict, RoleId, Ticket } from './types';
import type { TicketRecord } from '../store/ticketSchema';

/** Verdicts that let a ticket through a gate. Everything else holds it. */
const PASSING: ReadonlySet<GateVerdict> = new Set<GateVerdict>(['PASS', 'WAIVED']);

export function verdictOf(
  ticket: Ticket,
  gate: GateId
): GateVerdict | 'AWAITING' | undefined {
  for (const chip of ticket.chips) {
    if (chip.kind === 'gate' && chip.gate === gate) return chip.verdict;
  }
  return undefined;
}

export function canAdvance(ticket: Ticket): boolean {
  const gate = gateAfter(ticket.stage);
  if (!gate) return true;
  const verdict = verdictOf(ticket, gate.id);
  if (verdict === undefined || verdict === 'AWAITING') return false;
  return PASSING.has(verdict);
}

export function retryExhausted(ticket: Ticket): boolean {
  for (const chip of ticket.chips) {
    if (chip.kind === 'retry') return chip.attempt >= chip.limit;
  }
  return false;
}

/** A `run` this old with no `finish_run` is a session that died. Shown as stalled, not running. */
export const STALE_RUN_MS = 30 * 60 * 1000;

/** Whether the store says a session is on this ticket right now. */
export function inFlight(record: TicketRecord, nowMs: number = Date.now()): boolean {
  const run = record.ticket.run;
  if (!run) return false;
  const started = Date.parse(run.started_at);
  return Number.isFinite(started) && nowMs - started < STALE_RUN_MS;
}

/** The role a person may start by hand from the modal. Follows the stage alone. */
export function manualRun(record: TicketRecord): RoleId | null {
  if (record.malformed) return null;
  switch (record.ticket.stage) {
    case 'intake':
    case 'ba':
      return 'ba';
    case 'dev':
      return 'engineer';
    case 'qa':
      return 'qa';
    default:
      return null;
  }
}

/**
 * The spin guard. The role due next already ran, that run ended, and the
 * ticket has not changed since — the session left no evidence (crashed,
 * refused, or was denied its tools). Restarting it would produce the same
 * nothing. Bookkeeping writes never bump `updated`, so this only clears when
 * a person acts or another role writes.
 */
export function stalled(record: TicketRecord): boolean {
  const role = manualRun(record);
  if (!role) return false;
  const runs = record.ticket.runs ?? [];
  const last = runs[runs.length - 1];
  if (!last || last.role !== role || !last.ended_at) return false;
  return record.ticket.updated <= last.ended_at;
}

/**
 * What the autopilot may start on its own. Never pre-empts a person: a ticket
 * held at BA by a question, a partial, or a block waits for them. A ticket a
 * person sent back is the one case where BA re-runs on existing requirements.
 */
export function nextRun(record: TicketRecord, nowMs: number = Date.now()): RoleId | null {
  const role = manualRun(record);
  if (!role) return null;
  if (inFlight(record, nowMs) || stalled(record)) return null;

  const retry = record.ticket.retry ?? { attempt: 0, limit: DEFAULT_RETRY_LIMIT };
  if (retry.attempt > 0 && retry.attempt >= retry.limit) return null;

  const requirements = record.requirements;
  if (role === 'ba' && requirements !== null) {
    if (requirements.completeness === 'blocked') return null;
    const open = (requirements.questions ?? []).some((q) => q.answer === null || q.answer === undefined);
    if (open) return null;
  }
  return role;
}
