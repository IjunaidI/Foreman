import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import { BoardPanel } from './board/BoardPanel';
import { useTickets } from './board/useTickets';
import { useAutopilot, useAutoShip } from './board/useAutopilot';
import { setForemanBridge, getProject } from './board/foremanClient';

setForemanBridge(window.foreman ?? null);

function useProjectName(): string {
  const [name, setName] = useState('');
  useEffect(() => {
    getProject().then((p) => setName(p.name)).catch(() => undefined);
  }, []);
  return name;
}

function App() {
  const projectName = useProjectName();
  const { tickets, error, reload } = useTickets();
  const { auto, setAuto } = useAutopilot();
  const { autoShip, setAutoShip } = useAutoShip();
  return (
    <BoardPanel
      projectName={projectName}
      tickets={tickets}
      error={error}
      onRetry={reload}
      auto={auto}
      onToggleAuto={setAuto}
      autoShip={autoShip}
      onToggleAutoShip={setAutoShip}
    />
  );
}

createRoot(document.getElementById('root')!).render(<App />);
