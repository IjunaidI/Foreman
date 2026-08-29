import { gateAfter } from './stages';
import type { GateId, GateVerdict, Ticket } from './types';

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
