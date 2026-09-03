import { createRoot } from 'react-dom/client';
import { BoardPanel } from './board/BoardPanel';
import { useTickets } from './board/useTickets';
import { useAutopilot } from './board/useAutopilot';
import { setForemanServices } from './board/foremanClient';
import type { ForemanHost } from './host';

// Task 1 stub: the moved board still speaks the host's interfaces. Task 2
// replaces this with the IPC bridge and deletes ./host.
const host = {
  workspacePath: '',
  storage: { get: () => undefined, set: async () => {} },
} as unknown as ForemanHost;
setForemanServices(null);

function App() {
  const { tickets, error, reload } = useTickets(host);
  const { auto, setAuto } = useAutopilot(host, tickets, reload);
  return (
    <BoardPanel host={host} tickets={tickets} error={error} onRetry={reload} auto={auto} onToggleAuto={setAuto} />
  );
}

createRoot(document.getElementById('root')!).render(<App />);
