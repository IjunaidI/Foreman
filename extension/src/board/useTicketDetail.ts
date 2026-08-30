import { useCallback, useEffect, useRef, useState } from 'react';
import { getTicket, answerQuestion, setDesignGate, recallTicket } from './foremanClient';
import type { TicketRecord } from '../store/ticketSchema';
import type { GateVerdict } from './types';

const requirementsPath = (id: string) => `.foreman/${id}/requirements.md`;
const ticketPath = (id: string) => `.foreman/${id}/ticket.md`;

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
    setLoading(true);
    void (async () => {
      try {
        const next = await getTicket(id);
        if (cancelled) return;
        setRecord(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setRecord(null);
        setError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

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

  return { record, loading, error, actionError, busy, answer, setGate, sendBack };
}
