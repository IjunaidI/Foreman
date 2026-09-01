import { ChipTag } from './Chip';
import { GateStamp } from './GateStamp';
import { effectiveStatus } from '../store/hash';
import type { TicketRecord } from '../store/ticketSchema';
import type { Chip } from './types';

/** Derive the card's chips from what the files actually contain. */
function chipsFor(record: TicketRecord): Chip[] {
  const chips: Chip[] = [];
  if (record.requirements) {
    chips.push({ kind: 'requirements', path: 'requirements.md' });
    // The board defaults a file with no field to standard, the same way readTicket does.
    chips.push({ kind: 'effort', effort: record.requirements.effort ?? 'standard' });
  }
  if (record.implNotes) chips.push({ kind: 'impl-notes', path: 'impl-notes.md' });
  if (record.testReport) {
    chips.push({
      kind: 'test-report',
      path: 'test-report.md',
      verdict: record.testReport.verdict,
    });
  }
  const retry = record.ticket.retry;
  if (retry && retry.attempt > 0) {
    chips.push({ kind: 'retry', attempt: retry.attempt, limit: retry.limit });
  }
  return chips;
}

export function TicketCard({
  record,
  onOpen,
}: {
  record: TicketRecord;
  onOpen: (id: string) => void;
}) {
  const { ticket, malformed } = record;
  const retry = ticket.retry ?? { attempt: 0, limit: 3 };
  const exhausted = retry.attempt >= retry.limit && retry.attempt > 0;
  const gate = ticket.gates?.verdict ?? ticket.gates?.design;
  const unverified =
    record.requirements?.criteria?.some((c) => effectiveStatus(c) === 'not_verified') ?? false;

  return (
    <article
      className="foreman-ticket"
      data-testid={`ticket-${ticket.id}`}
      data-exhausted={exhausted ? 'true' : 'false'}
      data-gate-by={gate?.by ?? 'none'}
      data-malformed={malformed ? 'true' : 'false'}
      tabIndex={0}
      role="button"
      onClick={() => onOpen(ticket.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(ticket.id);
        }
      }}
    >
      <header className="foreman-ticket__head">
        <span className="foreman-ticket__id">{ticket.id}</span>
        {gate && !malformed ? <GateStamp verdict={gate.verdict} /> : null}
      </header>

      {malformed ? (
        <>
          <h4 className="foreman-ticket__title">Could not read this ticket</h4>
          <p className="foreman-ticket__error">{malformed.file}</p>
          <p className="foreman-ticket__error">{malformed.reason}</p>
        </>
      ) : (
        <>
          <h4 className="foreman-ticket__title">{ticket.title}</h4>
          <footer className="foreman-ticket__chips">
            {chipsFor(record).map((c, i) => (
              <ChipTag key={`${c.kind}-${i}`} chip={c} />
            ))}
            {unverified ? <span className="foreman-chip" data-kind="unverified">UNVERIFIED</span> : null}
          </footer>
        </>
      )}
    </article>
  );
}
