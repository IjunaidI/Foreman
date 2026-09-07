import type { ImplNotesFile } from '../../shared/ticketSchema';

/** What the Engineer built, and which criteria it claims to have satisfied. */
export function ImplNotesSection({ notes, total }: { notes: ImplNotesFile | null; total?: number }) {
  return (
    <section className="foreman-modal__section">
      <h3 className="foreman-modal__section-name">
        What was built
        {notes ? (
          <span className="foreman-modal__count">{typeof total === 'number' ? `${notes.covers.length} of ${total} done` : `${notes.covers.length} done`}</span>
        ) : null}
      </h3>
      {!notes ? (
        <p className="foreman-modal__empty">Nothing built yet.</p>
      ) : (
        <>
          <p className="foreman-modal__covers" data-testid="covers">
            {notes.covers.join(' · ')}
          </p>
          {notes.branch ? <p className="foreman-modal__branch">{notes.branch}</p> : null}
        </>
      )}
    </section>
  );
}
