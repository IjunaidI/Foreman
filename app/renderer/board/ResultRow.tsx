import type { CriterionResult, CriterionStatus } from '../../shared/ticketSchema';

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
 * One criterion's result over the evidence behind it — the same shape as an
 * assumption over its basis, for the same reason: the claim is worth nothing
 * without what it rests on, so they are never shown apart.
 */
export function ResultRow({ result }: { result: CriterionResult }) {
  return (
    <li
      className="foreman-result"
      data-status={result.status}
      data-testid={`result-${result.id}`}
    >
      <div className="foreman-result__head">
        <span className="foreman-result__id">{result.id}</span>
        <span className="foreman-result__mark" role="img" aria-label={LABEL[result.status]}>
          {GLYPH[result.status]}
        </span>
      </div>
      <p className="foreman-result__evidence">
        {result.evidence?.trim() ? result.evidence : 'No evidence recorded.'}
      </p>
    </li>
  );
}
