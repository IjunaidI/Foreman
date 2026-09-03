import type { Criterion, CriterionResult } from '../../shared/ticketSchema';
import type { GateVerdict } from '../../shared/types';

/**
 * Worst first. `WAIVED` is absent on purpose: only a person waives a gate, and
 * `writeTestReport` rejects an agent that claims it.
 */
const SEVERITY: readonly GateVerdict[] = ['FAIL', 'NOT_VERIFIED', 'CONCERNS', 'PASS'];

/** The worse of two verdicts. An unrecognised verdict is treated as the worst. */
export function worseOf(a: GateVerdict, b: GateVerdict): GateVerdict {
  const rank = (v: GateVerdict) => {
    const i = SEVERITY.indexOf(v);
    return i === -1 ? 0 : i;
  };
  return rank(a) <= rank(b) ? a : b;
}

/**
 * The verdict the results support, ignoring what QA claimed.
 *
 * Driven by the criteria, not by the results, so a criterion nobody reported on
 * counts against the verdict instead of vanishing from the tally. That is
 * constraint 6 in code: a criterion with no runnable assertion is never a
 * silent pass, and neither is one QA simply did not mention.
 *
 * Evidence is required in substance. A result that claims `verified` with a
 * blank `evidence` is counted as not verified — an unfalsifiable claim is not a
 * check.
 *
 * `effectiveStatus` is deliberately not used here. It guards a criterion whose
 * text moved after verification, which is a read-time concern; this runs at
 * write time, when the hash is being set.
 */
export function verdictFromResults(
  criteria: Criterion[],
  results: CriterionResult[]
): GateVerdict {
  if (criteria.length === 0) return 'NOT_VERIFIED';

  const byId = new Map(results.map((r) => [r.id, r]));
  let unverified = false;

  for (const criterion of criteria) {
    const result = byId.get(criterion.id);
    if (!result || !result.evidence?.trim()) {
      unverified = true;
      continue;
    }
    if (result.status === 'failed') return 'FAIL';
    if (result.status !== 'verified') unverified = true;
  }

  return unverified ? 'NOT_VERIFIED' : 'PASS';
}
