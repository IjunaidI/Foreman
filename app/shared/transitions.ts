import { gateAfter } from './stages';
import { DEFAULT_RETRY_LIMIT } from './types';
import type { GateId, GateVerdict, RoleId, Ticket } from './types';
import type { TicketRecord } from './ticketSchema';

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

/**
 * The role a person may start by hand from the modal. Follows the stage
 * alone, with two cases at Review that a ship left behind (Plan 9): a merge
 * with conflicts is Engineer's, and a re-check the fast path could not settle
 * is QA's.
 */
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
    case 'review':
      if (record.ticket.sync) return 'engineer';
      if (record.ticket.recheck) return 'qa';
      return null;
    default:
      return null;
  }
}

/** Verdicts a person may ship by hand. Auto-ship is narrower: see `nextShip`. */
const SHIPPABLE: ReadonlySet<GateVerdict> = new Set<GateVerdict>(['PASS', 'CONCERNS', 'WAIVED']);

/** Whether a person may ship this ticket now, with the reason when not. */
export function shippable(record: TicketRecord, nowMs: number = Date.now()): { ok: true } | { ok: false; reason: string } {
  const t = record.ticket;
  if (record.malformed) return { ok: false, reason: 'This ticket could not be read.' };
  if (t.shipped) return { ok: false, reason: 'Already shipped.' };
  if (t.stage !== 'review') return { ok: false, reason: 'Not at Review yet.' };
  const verdict = t.gates?.verdict?.verdict;
  if (!verdict || !SHIPPABLE.has(verdict)) return { ok: false, reason: 'The verdict gate has not passed.' };
  if (t.sync) return { ok: false, reason: 'Main moved and the merge has conflicts; Engineer resolves them first.' };
  if (t.recheck) return { ok: false, reason: 'Main moved; QA re-checks the ticket first.' };
  if (t.ship) return { ok: false, reason: 'Already shipping.' };
  if (inFlight(record, nowMs)) return { ok: false, reason: 'A role is still working on it.' };
  return { ok: true };
}

/**
 * What the autopilot may ship on its own when the project's Auto-ship is on:
 * a fresh PASS by QA. CONCERNS is for a person to read first; WAIVED means a
 * person already has their hands on it.
 */
export function nextShip(record: TicketRecord, nowMs: number = Date.now()): boolean {
  if (!shippable(record, nowMs).ok) return false;
  const gate = record.ticket.gates.verdict;
  return gate?.verdict === 'PASS' && gate.by === 'qa';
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
  // A ticket BA held on purpose — a question, or a block with its reason — is
  // a result, not a stall. Seen live: a blocked ticket read "BA stopped
  // without a result" while its requirements said exactly why it stopped.
  if (role === 'ba' && heldByBA(record)) return false;
  const runs = record.ticket.runs ?? [];
  const last = runs[runs.length - 1];
  if (!last || last.role !== role || !last.ended_at) return false;
  return record.ticket.updated <= last.ended_at;
}

/** Whether BA left the ticket waiting on a person: an open question or a block. */
export function heldByBA(record: TicketRecord): boolean {
  const requirements = record.requirements;
  if (!requirements) return false;
  if (requirements.completeness === 'blocked') return true;
  return (requirements.questions ?? []).some((q) => q.answer === null || q.answer === undefined);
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
