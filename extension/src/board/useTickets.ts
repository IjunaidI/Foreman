import { useCallback, useState } from 'react';
import type { ForemanHost } from '../host';
import type { Ticket } from './types';

const KEY = 'board.v1';

export function useTickets(host: ForemanHost) {
  // The host's storage.get is synchronous, so the board can hydrate on the
  // first render with no loading state and no write-back race.
  const [tickets, setTicketsState] = useState<Ticket[]>(
    () => host.storage.get<Ticket[]>(KEY) ?? []
  );

  const setTickets = useCallback(
    (next: Ticket[]) => {
      setTicketsState(next);
      void host.storage.set(KEY, next);
    },
    [host]
  );

  return { tickets, setTickets };
}
