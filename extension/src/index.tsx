import { BoardPanel } from './board/BoardPanel';
import { useTickets } from './board/useTickets';
import { setForemanServices } from './board/foremanClient';
import type { ForemanPanelProps, ExtensionContextLike } from './host';

function ForemanBoard({ host }: ForemanPanelProps) {
  const { tickets, error, reload } = useTickets(host);
  return <BoardPanel host={host} tickets={tickets} error={error} onRetry={reload} />;
}

export async function activate(context: ExtensionContextLike) {
  // The only route from the panel to the backend module: PanelHost has no
  // callBackendTool, so capture the services object here and hand it to the client.
  setForemanServices(context?.services ?? null);
}

export async function deactivate() {
  setForemanServices(null);
}

export const panels = {
  board: { component: ForemanBoard },
};
