import { effectiveStatus } from '../../main/store/hash';
import type { Criterion, CriterionStatus } from '../../shared/ticketSchema';

const GLYPH: Record<CriterionStatus, string> = {
  verified: '✓',
  failed: '✗',
  not_verified: '?',
};

const LABEL: Record<CriterionStatus, string> = {
  verified: 'verified',
  failed: 'failed',
  not_verified: 'not verified',
};

/**
 * Status comes from `effectiveStatus`, never from `criterion.status` directly: a
 * criterion whose text changed after QA read it has not been verified.
 */
export function CriterionRow({ criterion }: { criterion: Criterion }) {
  const status = effectiveStatus(criterion);
  return (
    <li className="foreman-criterion" data-status={status} data-testid={`criterion-${criterion.id}`}>
      <span className="foreman-criterion__id">{criterion.id}</span>
      <span className="foreman-criterion__mark" role="img" aria-label={LABEL[status]}>
        {GLYPH[status]}
      </span>
      <span className="foreman-criterion__text">{criterion.text}</span>
    </li>
  );
}
