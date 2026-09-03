import { useCallback, useEffect, useState } from 'react';
import { listTickets } from './foremanClient';
import { inFlight } from '../../shared/transitions';
import { anyRoleRunning } from './agentSession';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../../shared/ticketSchema';

export const BUSY_MS = 3000;
export const IDLE_MS = 15000;

/** Fast while anything is running — by the store's record or this panel's — slow otherwise. */
export function pollInterval(records: TicketRecord[], nowMs: number = Date.now()): number {
  return anyRoleRunning() || records.some((r) => inFlight(r, nowMs)) ? BUSY_MS : IDLE_MS;
}

/**
 * Tickets come from `.foreman/` via the backend module. There is no local copy:
 * the files are the source of truth, so the board never has state the store
 * disagrees with. Agents write those files from outside the panel, so the
 * board re-reads on a timer — fast while anything is running — and on focus.
 */
export function useTickets(host: ForemanHost) {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (ms: number) => {
      timer = setTimeout(() => { void load(); }, ms);
    };
    const load = async () => {
      try {
        const next = await listTickets();
        if (cancelled) return;
        setTickets(next);
        setError(null);
        schedule(pollInterval(next));
      } catch (err) {
        if (cancelled) return;
        setTickets([]);
        setError((err as Error).message);
        schedule(IDLE_MS);
      }
    };
    const onFocus = () => {
      if (timer) clearTimeout(timer);
      void load();
    };

    void load();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [host, nonce]);

  return { tickets, error, reload };
}
