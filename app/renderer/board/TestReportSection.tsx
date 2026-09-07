import { ResultRow } from './ResultRow';
import type { TestReportFile } from '../../shared/ticketSchema';
import { STAMP_WORD } from './words';

/**
 * QA's results. The verdict shown here is the one the store recorded, which is
 * the worse of what QA claimed and what its own results support — so a report
 * whose verdict looks harsher than its prose is working as intended.
 */
export function TestReportSection({ report }: { report: TestReportFile | null }) {
  const results = report?.results ?? [];
  return (
    <section className="foreman-modal__section">
      <h3 className="foreman-modal__section-name">
        What was checked
        {report ? <span className="foreman-modal__count">{STAMP_WORD[report.verdict]}</span> : null}
      </h3>
      {!report ? (
        <p className="foreman-modal__empty">Nothing checked yet.</p>
      ) : (
        <>
          {report.command ? (
            <p className="foreman-modal__command" data-testid="test-command">
              {report.command}
            </p>
          ) : null}
          {results.length === 0 ? (
            <p className="foreman-modal__empty">The checker reported no results.</p>
          ) : (
            <ul className="foreman-modal__list">
              {results.map((r) => <ResultRow key={r.id} result={r} />)}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
