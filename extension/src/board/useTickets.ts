import { useCallback, useEffect, useState } from 'react';
import { listTickets } from './foremanClient';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../store/ticketSchema';

/**
 * Tickets come from `.foreman/` via the backend module. There is no local copy:
 * the files are the source of truth, so the board never has state the store
 * disagrees with.
 */
export function useTickets(host: ForemanHost) {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const next = await listTickets();
        if (cancelled) return;
        setTickets(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setTickets([]);
        setError((err as Error).message);
      }
    })();
    return () => { cancelled = true; };
  }, [host, nonce]);

  return { tickets, error, reload };
}
