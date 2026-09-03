import { useCallback, useEffect, useState } from 'react';
import { listTickets, onChanged } from './foremanClient';
import { inFlight } from '../../shared/transitions';
import type { TicketRecord } from '../../shared/ticketSchema';

export const BUSY_MS = 3000;
export const IDLE_MS = 15000;

/** Fast while the store says anything is running, slow otherwise. */
export function pollInterval(records: TicketRecord[], nowMs: number = Date.now()): number {
  return records.some((r) => inFlight(r, nowMs)) ? BUSY_MS : IDLE_MS;
}

/**
 * Tickets come from `.foreman/` through main. There is no local copy: the
 * files are the source of truth, so the board never has state the store
 * disagrees with. Main pushes a change the moment it writes or a run settles;
 * the timer — fast while anything is running — and focus are the backstop.
 */
export function useTickets() {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => onChanged(() => reload()), [reload]);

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
  }, [nonce]);

  return { tickets, error, reload };
}
