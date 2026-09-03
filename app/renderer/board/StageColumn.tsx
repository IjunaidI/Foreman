import { TicketCard } from './TicketCard';
import type { Stage } from '../../shared/stages';
import type { TicketRecord } from '../../shared/ticketSchema';

export function StageColumn({
  stage,
  tickets,
  onOpen,
}: {
  stage: Stage;
  tickets: TicketRecord[];
  onOpen: (id: string) => void;
}) {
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
    </section>
  );
}
