import { useCallback, useEffect, useRef, useState } from 'react';
import { getTicket, answerQuestion, setDesignGate, recallTicket, shipTicket, sendMessage, createTicket, onChanged as onStoreChanged, type ShipResult } from './foremanClient';
import { startBA } from './agentSession';
import { titleFrom } from './requestTitle';
import { inFlight } from '../../shared/transitions';
import type { TicketRecord } from '../../shared/ticketSchema';
import type { GateVerdict } from '../../shared/types';

const DETAIL_POLL_MS = 3000;

const requirementsPath = (id: string) => `.foreman/${id}/requirements.md`;
const ticketPath = (id: string) => `.foreman/${id}/ticket.md`;
const chatPath = (id: string) => `.foreman/${id}/chat.md`;

export interface TicketDetail {
  record: TicketRecord | null;
  loading: boolean;
  /** The ticket could not be read at all. */
  error: string | null;
  /** A write failed. Names the file, per the copy rule. */
  actionError: string | null;
  busy: boolean;
  answer: (questionId: string, text: string) => Promise<boolean>;
  setGate: (verdict: GateVerdict, reason?: string) => Promise<boolean>;
  sendBack: (reason: string) => Promise<boolean>;
  /** Plan 9. A refusal is a result, not an error: the reason is for the person to read. */
  ship: () => Promise<ShipResult | null>;
  /** Plan 12. The person writes on the chat; what it does is the store's call. */
  send: (text: string) => Promise<boolean>;
  /** Plan 12. At Review or Shipped a message is a new ticket. Resolves to its id, or null when it failed. */
  newRequest: (text: string) => Promise<string | null>;
}

/** Show the message in the chat before the disk has it. */
function withMessage(record: TicketRecord, text: string): TicketRecord {
  const messages = record.chat?.messages ?? [];
  return {
    ...record,
    chat: { ...(record.chat ?? {}), messages: [...messages, { id: 'pending', from: 'person', at: new Date().toISOString(), text }] },
  };
}

/** Apply an answer locally so the row updates before the disk does. */
function withAnswer(record: TicketRecord, questionId: string, text: string): TicketRecord {
  if (!record.requirements) return record;
  return {
    ...record,
    requirements: {
      ...record.requirements,
      questions: (record.requirements.questions ?? []).map((q) =>
        q.id === questionId ? { ...q, answer: text, answered_at: new Date().toISOString() } : q
      ),
    },
  };
}

/**
 * One ticket, read through the backend module and written the same way. There is
 * no local copy that outlives a write: every successful write re-reads the
 * ticket, so what the modal shows is what is on disk.
 */
export function useTicketDetail(id: string | null, onChanged: () => void): TicketDetail {
  const [record, setRecord] = useState<TicketRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Bumped when main says this ticket changed, so the modal re-reads. Seen
  // live (Plan 12): a message sent from the chat re-read the ticket before
  // the autopilot's debounce started BA, and the modal then showed "Run BA"
  // and "BA finished" over a card that said "BA working".
  const [generation, setGeneration] = useState(0);
  useEffect(() => onStoreChanged((e) => {
    if (id && (e.id === undefined || e.id === id)) setGeneration((g) => g + 1);
  }), [id]);

  // Held in a ref so a caller passing an inline arrow does not refetch on every render.
  const changed = useRef(onChanged);
  changed.current = onChanged;

  useEffect(() => {
    setActionError(null);
    if (!id) {
      setRecord(null);
      setError(null);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A re-read on a push keeps what is shown; only the first read shows a loading state.
    if (generation === 0) setLoading(true);
    const load = async () => {
      try {
        const next = await getTicket(id);
        if (cancelled) return;
        setRecord(next);
        setError(null);
        // While a session is on this ticket, what the modal shows goes stale
        // in seconds. Re-read quietly — no loading state, no flicker.
        if (inFlight(next)) {
          timer = setTimeout(() => { void load(); }, DETAIL_POLL_MS);
        }
      } catch (err) {
        if (cancelled) return;
        setRecord(null);
        setError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id, generation]);

  const run = useCallback(
    async (
      ticketId: string,
      write: () => Promise<void>,
      file: string,
      optimistic?: (r: TicketRecord) => TicketRecord
    ): Promise<boolean> => {
      const previous = record;
      if (previous && optimistic) setRecord(optimistic(previous));
      setActionError(null);
      setBusy(true);

      try {
        await write();
      } catch (err) {
        setRecord(previous);
        setActionError(`${(err as Error).message} — ${file}`);
        setBusy(false);
        return false;
      }

      // The write landed. A refresh that fails afterwards must not be reported
      // as a failed write — keep the optimistic view rather than lying about it.
      try {
        setRecord(await getTicket(ticketId));
      } catch {
        /* intentionally ignored */
      }
      changed.current();
      setBusy(false);
      return true;
    },
    [record]
  );

  const answer = useCallback(
    async (questionId: string, text: string) => {
      if (!id) return false;
      return run(
        id,
        () => answerQuestion(id, questionId, text),
        requirementsPath(id),
        (r) => withAnswer(r, questionId, text)
      );
    },
    [id, run]
  );

  const setGate = useCallback(
    async (verdict: GateVerdict, reason?: string) => {
      if (!id) return false;
      return run(id, () => setDesignGate(id, verdict, reason), ticketPath(id));
    },
    [id, run]
  );

  const sendBack = useCallback(
    async (reason: string) => {
      if (!id) return false;
      return run(id, () => recallTicket(id, reason), ticketPath(id));
    },
    [id, run]
  );

  const ship = useCallback(async (): Promise<ShipResult | null> => {
    if (!id) return null;
    setActionError(null);
    setBusy(true);
    let result: ShipResult | null = null;
    try {
      result = await shipTicket(id);
    } catch (err) {
      setActionError(`${(err as Error).message} — ${ticketPath(id)}`);
    }
    try {
      setRecord(await getTicket(id));
    } catch {
      /* intentionally ignored */
    }
    changed.current();
    setBusy(false);
    return result;
  }, [id]);

  const send = useCallback(
    async (text: string) => {
      if (!id) return false;
      return run(id, () => sendMessage(id, text).then(() => undefined), chatPath(id), (r) => withMessage(r, text));
    },
    [id, run]
  );

  const newRequest = useCallback(async (text: string): Promise<string | null> => {
    setActionError(null);
    setBusy(true);
    try {
      const newId = await createTicket(titleFrom(text), text.trim());
      // As the intake box does: BA runs on it, and that ticket's own view says how it went.
      void startBA(newId).catch(() => undefined);
      changed.current();
      return newId;
    } catch (err) {
      setActionError(`${(err as Error).message} — .foreman/`);
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  return { record, loading, error, actionError, busy, answer, setGate, sendBack, ship, send, newRequest };
}
