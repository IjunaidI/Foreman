import { TicketCard } from './TicketCard';
import type { Stage } from './stages';
import type { Ticket } from './types';

export function StageColumn({ stage, tickets }: { stage: Stage; tickets: Ticket[] }) {
  return (
    <section className="foreman-column" data-testid={`column-${stage.id}`}>
      <div className="foreman-column__head">
        <h3 className="foreman-column__name">{stage.label}</h3>
        <span className="foreman-column__count">{tickets.length}</span>
      </div>
      {tickets.length === 0 ? (
        <p className="foreman-column__empty">{stage.empty}</p>
      ) : (
        tickets.map((t) => (
          <TicketCard key={t.id} ticket={t} onOpen={() => {}} />
        ))
      )}
    </section>
  );
}
