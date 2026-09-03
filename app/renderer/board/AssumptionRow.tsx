import type { Assumption } from '../../shared/ticketSchema';

/**
 * An assumption is read-only here. Disagreeing with one is a `Send back to BA`
 * with a reason, not an edit — the file belongs to BA, and the store is the
 * only writer.
 */
export function AssumptionRow({ assumption }: { assumption: Assumption }) {
  return (
    <li className="foreman-assumption" data-testid={`assumption-${assumption.id}`}>
      <div className="foreman-assumption__head">
        <span className="foreman-assumption__id">{assumption.id}</span>
        <span className="foreman-assumption__text">{assumption.text}</span>
      </div>
      <p className="foreman-assumption__basis">{assumption.basis}</p>
    </li>
  );
}
