import { useState } from 'react';
import { TicketCard } from './TicketCard';
import type { Stage } from '../../shared/stages';
import type { TicketRecord } from '../../shared/ticketSchema';

export function StageColumn({
  stage,
  tickets,
  shipped = [],
  onOpen,
}: {
  stage: Stage;
  tickets: TicketRecord[];
  /** Plan 10: shipped tickets fold under Ready, newest first, closed by default. */
  shipped?: TicketRecord[];
  onOpen: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className="foreman-column" data-testid={`column-${stage.id}`}>
      <div className="foreman-column__head">
        <h3 className="foreman-column__name">{stage.label}</h3>
        <span className="foreman-column__count">{tickets.length}</span>
      </div>
      {tickets.length === 0 ? (
        <p className="foreman-column__empty">{stage.empty}</p>
      ) : (
        tickets.map((t) => <TicketCard key={t.ticket.id} record={t} onOpen={onOpen} />)
      )}
      {shipped.length > 0 ? (
        <div className="foreman-shipped" data-testid="shipped-fold" data-open={open ? 'true' : 'false'}>
          <button
            type="button"
            className="foreman-shipped__toggle"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            Shipped · {shipped.length}
          </button>
          {open ? shipped.map((t) => <TicketCard key={t.ticket.id} record={t} onOpen={onOpen} />) : null}
        </div>
      ) : null}
    </section>
  );
}
