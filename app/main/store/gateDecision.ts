import type { RequirementsFile } from '../../shared/ticketSchema';

export type HoldReason =
  | 'no_requirements'
  | 'unparseable'
  | 'no_criteria'
  | 'not_complete'
  | 'blocked'
  | 'unanswered_questions';

export type GateDecision =
  | { kind: 'hold'; reason: HoldReason }
  | { kind: 'advance' };

/** Shown on the board and in the modal. Foreman voice: states the fact, no apology. */
export const HOLD_MESSAGES: Record<HoldReason, string> = {
  no_requirements: 'BA has not run yet.',
  unparseable: 'Requirements could not be read.',
  no_criteria: 'BA produced no acceptance criteria.',
  not_complete: 'BA has not marked the requirements complete.',
  blocked: 'BA could not determine what this ticket is for.',
  unanswered_questions: 'Questions are waiting on you.',
};

/**
 * Decides whether a ticket passes the design gate unattended.
 *
 * Advancing requires an explicit `completeness: complete` from BA. An absent,
 * unrecognised, or legacy value holds the ticket: silence is never consent,
 * because the failure this guards against is BA not asking when it should have.
 *
 * Note what is NOT consulted below: `assumptions`. A decision BA inferred and
 * recorded with its basis never holds a ticket. That is the whole point — a
 * gate that fires on every ticket is a rubber stamp, and a rubber stamp is
 * indistinguishable from no gate. The human review of an assumption happens
 * after the fact, in the modal, with `Send back to BA` as the recourse.
 */
export function gateDecision(
  requirements: RequirementsFile | null | 'unparseable'
): GateDecision {
  if (requirements === null) return { kind: 'hold', reason: 'no_requirements' };
  if (requirements === 'unparseable') return { kind: 'hold', reason: 'unparseable' };

  // Checked before criteria: a blocked ticket legitimately has none, and
  // "BA could not tell what this is for" is the cause where "no criteria" is
  // only the symptom.
  if (requirements.completeness === 'blocked') return { kind: 'hold', reason: 'blocked' };

  const criteria = requirements.criteria;
  if (!Array.isArray(criteria) || criteria.length === 0) {
    return { kind: 'hold', reason: 'no_criteria' };
  }

  if (requirements.completeness !== 'complete') {
    return { kind: 'hold', reason: 'not_complete' };
  }

  const questions = Array.isArray(requirements.questions) ? requirements.questions : [];
  if (questions.some((q) => q.answer === null || q.answer === undefined)) {
    return { kind: 'hold', reason: 'unanswered_questions' };
  }

  return { kind: 'advance' };
}
