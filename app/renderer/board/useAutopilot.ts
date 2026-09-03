import { useCallback, useEffect, useRef, useState } from 'react';
import { tick, readAuto, writeAuto } from '../../shared/autopilot';
import { startRole } from './agentSession';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../../shared/ticketSchema';

/**
 * Ticks the autopilot after every load of the board, and owns the Auto toggle.
 *
 * Lives in the panel because only the panel can reach `sendPrompt`. While the
 * panel is mounted a finished session reloads the board, the reload ticks,
 * and the tick starts the next role. When the panel is not mounted the chain
 * pauses at the next role and resumes on the next mount.
 */
export function useAutopilot(
  host: ForemanHost,
  tickets: TicketRecord[],
  reload: () => void
): { auto: boolean; setAuto: (on: boolean) => void } {
  const [auto, setAutoState] = useState(() => readAuto(host.storage));

  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(() => {
    if (!auto) return;
    tick(tickets, (role, id, opts) =>
      startRole(role, id, () => reloadRef.current(), { ...opts, onSettled: () => reloadRef.current() })
    );
  }, [auto, tickets]);

  const setAuto = useCallback(
    (on: boolean) => {
      setAutoState(on);
      void writeAuto(host.storage, on);
    },
    [host]
  );

  return { auto, setAuto };
}
