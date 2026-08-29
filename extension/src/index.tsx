import { BoardPanel } from './board/BoardPanel';
import { useTickets } from './board/useTickets';
import type { ForemanPanelProps } from './host';

function ForemanBoard({ host }: ForemanPanelProps) {
  const { tickets } = useTickets(host);
  return <BoardPanel host={host} tickets={tickets} />;
}

export async function activate() {}

export async function deactivate() {}

export const panels = {
  board: { component: ForemanBoard },
};
