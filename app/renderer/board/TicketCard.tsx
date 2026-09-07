import { GateStamp } from './GateStamp';
import { inFlight, stalled } from '../../shared/transitions';
import { liveLine } from './words';
import type { TicketRecord } from '../../shared/ticketSchema';

/**
 * A card is the id, the title, the stamp, and one live line (Plan 10): what
 * is happening, who is on it, or what needs the person. Nothing that names a
 * file. The left rule's colour follows the line's tone.
 */
export function TicketCard({
  record,
  onOpen,
  nowMs,
}: {
  record: TicketRecord;
  onOpen: (id: string) => void;
  nowMs?: number;
}) {
  const { ticket, malformed } = record;
  const retry = ticket.retry ?? { attempt: 0, limit: 3 };
  const exhausted = retry.attempt >= retry.limit && retry.attempt > 0;
  const gate = ticket.gates?.verdict ?? ticket.gates?.design;
  const running = inFlight(record, nowMs);
  const line = liveLine(record, nowMs);

  return (
    <article
      className="foreman-ticket"
      data-testid={`ticket-${ticket.id}`}
      data-exhausted={exhausted ? 'true' : 'false'}
      data-gate-by={gate?.by ?? 'none'}
      data-malformed={malformed ? 'true' : 'false'}
      data-running={running ? 'true' : 'false'}
      data-stalled={!running && stalled(record) ? 'true' : 'false'}
      data-tone={line?.tone ?? 'quiet'}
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
          <h4 className="foreman-ticket__title">Foreman could not read this ticket</h4>
          <p className="foreman-ticket__error">{malformed.file}</p>
          <p className="foreman-ticket__error">{malformed.reason}</p>
        </>
      ) : (
        <>
          <h4 className="foreman-ticket__title">{ticket.title}</h4>
          {line ? (
            <p className="foreman-ticket__line" data-tone={line.tone} data-testid="live-line">{line.text}</p>
          ) : null}
        </>
      )}
    </article>
  );
}
