import { useState } from 'react';
import { STAGES, gateAfter } from '../../shared/stages';
import { StageColumn } from './StageColumn';
import { GateThreshold } from './GateThreshold';
import { Masthead } from './Masthead';
import { TicketModal } from './TicketModal';
import { IntakeDialog } from './IntakeDialog';
import type { TicketRecord } from '../../shared/ticketSchema';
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
  projectName,
  tickets,
  error,
  onRetry,
  auto = true,
  onToggleAuto = () => {},
  autoShip = false,
  onToggleAutoShip = () => {},
}: {
  projectName: string;
  tickets: TicketRecord[];
  error: string | null;
  onRetry: () => void;
  auto?: boolean;
  onToggleAuto?: (on: boolean) => void;
  autoShip?: boolean;
  onToggleAutoShip?: (on: boolean) => void;
}) {
  // The board holds only which ticket is open. The ticket's own contents are
  // read from the store by the modal, so there is still no local copy anywhere.
  const [openId, setOpenId] = useState<string | null>(null);
  const [intakeOpen, setIntakeOpen] = useState(false);

  return (
    <div className="foreman-root">
      <Masthead
        workspaceName={projectName || 'Project'}
        open={tickets.filter((t) => t.ticket.stage !== 'shipped').length}
        blocked={tickets.filter(isHeld).length}
        auto={auto}
        onToggleAuto={onToggleAuto}
        autoShip={autoShip}
        onToggleAutoShip={onToggleAutoShip}
        onNewTicket={() => setIntakeOpen(true)}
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
        {STAGES.filter((s) => s.id !== 'shipped').map((stage) => {
          const inStage = tickets.filter((t) => t.ticket.stage === stage.id);
          const gate = gateAfter(stage.id);
          // Shipped is not a column (Plan 10): it folds under Ready, newest first.
          const shipped = stage.id === 'review'
            ? tickets.filter((t) => t.ticket.stage === 'shipped').sort((a, b) => (b.ticket.shipped?.at ?? '').localeCompare(a.ticket.shipped?.at ?? ''))
            : [];
          return (
            <div key={stage.id} style={{ display: 'contents' }}>
              <StageColumn stage={stage} tickets={inStage} shipped={shipped} onOpen={setOpenId} />
              {gate ? (
                <GateThreshold gate={gate} count={inStage.filter(isHeld).length} />
              ) : null}
            </div>
          );
        })}
      </div>

      {openId ? (
        <TicketModal
          id={openId}
          onClose={() => setOpenId(null)}
          /* onRetry is the board's reload; a gate decision has to be visible on
             the card as soon as it is recorded. */
          onChanged={onRetry}
        />
      ) : null}

      {intakeOpen ? (
        <IntakeDialog onClose={() => setIntakeOpen(false)} onCreated={onRetry} />
      ) : null}
    </div>
  );
}
