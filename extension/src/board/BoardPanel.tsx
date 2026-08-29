import { STAGES, gateAfter } from './stages';
import { canAdvance } from './transitions';
import { StageColumn } from './StageColumn';
import { GateThreshold } from './GateThreshold';
import { Masthead } from './Masthead';
import type { Ticket } from './types';
import type { ForemanHost } from '../host';
import '../styles/board.css';

export function BoardPanel({ host, tickets }: { host: ForemanHost; tickets: Ticket[] }) {
  return (
    <div className="foreman-root">
      <Masthead
        workspaceName={host.workspacePath.split('/').filter(Boolean).pop() ?? 'Project'}
        open={tickets.length}
        blocked={tickets.filter((t) => !canAdvance(t)).length}
      />
      <div className="foreman-board">
        {STAGES.map((stage) => {
          const inStage = tickets.filter((t) => t.stage === stage.id);
          const gate = gateAfter(stage.id);
          return (
            <div key={stage.id} style={{ display: 'contents' }}>
              <StageColumn stage={stage} tickets={inStage} />
              {gate ? (
                <GateThreshold
                  gate={gate}
                  count={inStage.filter((t) => !canAdvance(t)).length}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
