import { STAGES, gateAfter } from './stages';
import { StageColumn } from './StageColumn';
import { GateThreshold } from './GateThreshold';
import { Masthead } from './Masthead';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../store/ticketSchema';
import '../styles/board.css';

/** A ticket is held when it sits at a stage with a gate that has not passed. */
function isHeld(record: TicketRecord): boolean {
  const gate = gateAfter(record.ticket.stage);
  if (!gate) return false;
  const recorded = record.ticket.gates?.[gate.id];
  if (!recorded) return true;
  return recorded.verdict !== 'PASS' && recorded.verdict !== 'WAIVED';
}

export function BoardPanel({
  host,
  tickets,
  error,
  onRetry,
}: {
  host: ForemanHost;
  tickets: TicketRecord[];
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <div className="foreman-root">
      <Masthead
        workspaceName={host.workspacePath.split('/').filter(Boolean).pop() ?? 'Project'}
        open={tickets.length}
        blocked={tickets.filter(isHeld).length}
      />

      {error ? (
        <div className="foreman-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="foreman-banner__action" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : null}

      <div className="foreman-board">
        {STAGES.map((stage) => {
          const inStage = tickets.filter((t) => t.ticket.stage === stage.id);
          const gate = gateAfter(stage.id);
          return (
            <div key={stage.id} style={{ display: 'contents' }}>
              <StageColumn stage={stage} tickets={inStage} onOpen={() => {}} />
              {gate ? (
                <GateThreshold gate={gate} count={inStage.filter(isHeld).length} />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
