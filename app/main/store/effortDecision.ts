import type { Effort } from '../../shared/ticketSchema';

/**
 * How much process a ticket needs — spec A12 and the Plan 7 design.
 *
 * BA declares an effort first and drafts to it. The store then records the
 * smallest effort whose caps the counts fit, never smaller than declared. The
 * label on the card is therefore always honest, and a BA that under-declares
 * leaves a visible trace (`declared`) rather than a silently oversized ticket.
 *
 * Pure. No host imports, no React. `gateDecision` never consults this: effort
 * changes how deep each role goes, never whether a ticket advances.
 */

/** Ordered from least to most process. Resolution walks this list upward. */
export const EFFORTS: readonly Effort[] = ['small', 'standard', 'full'];

export interface EffortCounts {
  criteria: number;
  assumptions: number;
  /** Open (unanswered) questions. */
  questions: number;
}

/**
 * The caps, verbatim from the spec. These are product decisions: a small job
 * is one a person could check by looking, so a handful of criteria and no
 * question; a question means the intent was not readable, which is never small.
 */
export const EFFORT_CAPS: Record<Effort, EffortCounts> = {
  small: { criteria: 3, assumptions: 2, questions: 0 },
  standard: { criteria: 8, assumptions: 5, questions: Infinity },
  full: { criteria: Infinity, assumptions: Infinity, questions: Infinity },
};

export function isEffort(v: unknown): v is Effort {
  return v === 'small' || v === 'standard' || v === 'full';
}

export function fitsEffort(effort: Effort, counts: EffortCounts): boolean {
  const cap = EFFORT_CAPS[effort];
  return (
    counts.criteria <= cap.criteria &&
    counts.assumptions <= cap.assumptions &&
    counts.questions <= cap.questions
  );
}

/**
 * The effort to record, and — only when it differs — what was declared.
 *
 * An absent or unrecognised declaration reads as `standard`, so files written
 * before this field existed behave exactly as they did. From the declared
 * effort the result only ever goes up: nothing is dropped to fit a cap, because
 * raising the label is the honest response and truncating BA's work is not.
 */
export function resolveEffort(
  declared: unknown,
  counts: EffortCounts
): { effort: Effort; declared?: Effort } {
  const base: Effort = isEffort(declared) ? declared : 'standard';
  for (let i = EFFORTS.indexOf(base); i < EFFORTS.length; i++) {
    const candidate = EFFORTS[i];
    if (fitsEffort(candidate, counts)) {
      return candidate === base ? { effort: candidate } : { effort: candidate, declared: base };
    }
  }
  // `full` always fits; this line is unreachable but keeps the return total.
  return { effort: 'full', declared: base };
}
