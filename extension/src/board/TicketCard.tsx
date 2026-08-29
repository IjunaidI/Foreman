import { ChipTag } from './Chip';
import { GateStamp } from './GateStamp';
import { retryExhausted } from './transitions';
import type { Ticket } from './types';

export function TicketCard({
  ticket,
  onOpen,
}: {
  ticket: Ticket;
  onOpen: (id: string) => void;
}) {
  const exhausted = retryExhausted(ticket);
  const gateChip = ticket.chips.find((c) => c.kind === 'gate');
  const stamped =
    gateChip && gateChip.kind === 'gate' && gateChip.verdict !== 'AWAITING'
      ? gateChip.verdict
      : undefined;

  return (
    <article
      className="foreman-ticket"
      data-testid={`ticket-${ticket.id}`}
      data-exhausted={exhausted ? 'true' : 'false'}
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
        {stamped ? <GateStamp verdict={stamped} /> : null}
      </header>
      <h4 className="foreman-ticket__title">{ticket.title}</h4>
      {ticket.chips.length > 0 ? (
        <footer className="foreman-ticket__chips">
          {ticket.chips
            .filter((c) => c.kind !== 'gate')
            .map((c, i) => (
              <ChipTag key={`${c.kind}-${i}`} chip={c} />
            ))}
        </footer>
      ) : null}
    </article>
  );
}
