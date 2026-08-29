import { useCallback, useEffect, useRef, useState } from 'react';
import type { ForemanHost } from '../host';
import type { Ticket } from './types';

const KEY = 'board.v1';

export function useTickets(host: ForemanHost) {
  const [tickets, setTicketsState] = useState<Ticket[]>([]);
  const loaded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void host.storage.get<Ticket[]>(KEY).then((stored) => {
      if (cancelled) return;
      setTicketsState(stored ?? []);
      loaded.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [host]);

  const setTickets = useCallback(
    (next: Ticket[]) => {
      setTicketsState(next);
      // Guarded so the initial load cannot immediately write an empty board
      // back over stored tickets.
      if (loaded.current) void host.storage.set(KEY, next);
    },
    [host]
  );

  return { tickets, setTickets };
}
