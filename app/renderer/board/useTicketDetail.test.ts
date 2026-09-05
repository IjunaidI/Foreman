import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useTicketDetail } from './useTicketDetail';
import { setForemanBridge } from './foremanClient';
import { fakeBridge } from './testBridge';
import type { TicketRecord } from '../../shared/ticketSchema';

beforeEach(() => setForemanBridge(null));

function rec(over: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-003', title: 'Retry bounded QA loop', stage: 'ba',
      created: '', updated: '', gates: {}, retry: { attempt: 0, limit: 3 },
    },
    summary: 'Bound the QA retry loop.',
    requirements: {
      completeness: 'partial',
      criteria: [{ id: 'AC-1', text: 'Stops at three', status: 'not_verified' }],
      questions: [{ id: 'Q-1', asked_by: 'BA', asked_at: '', text: 'What limit?', answer: null, answered_at: null }],
      assumptions: [],
    },
    implNotes: null,
    testReport: null,
    ...over,
  };
}

/** Dispatches on the un-namespaced tool name so a test only stubs what it uses. */
function backend(handlers: Record<string, (args: Record<string, unknown>) => unknown>) {
  const callBackendTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    const fn = handlers[name.replace(/^foreman\./, '')];
    if (!fn) throw new Error(`unexpected tool ${name}`);
    return fn(args);
  });
  setForemanBridge(fakeBridge(callBackendTool).bridge);
  return callBackendTool;
}

describe('useTicketDetail', () => {
  it('reads the ticket when one is opened', async () => {
    backend({ get_ticket: () => rec() });
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record?.ticket.id).toBe('FM-003'));
    expect(result.current.error).toBeNull();
  });

  it('holds no ticket while nothing is open', async () => {
    const call = backend({ get_ticket: () => rec() });
    const { result } = renderHook(() => useTicketDetail(null, () => {}));
    await waitFor(() => expect(result.current.record).toBeNull());
    expect(call).not.toHaveBeenCalled();
  });

  it('reports an unreadable ticket instead of an empty modal', async () => {
    backend({ get_ticket: () => { throw new Error('ENOENT: no such file'); } });
    const { result } = renderHook(() => useTicketDetail('FM-404', () => {}));
    await waitFor(() => expect(result.current.error).toMatch(/ENOENT/));
    expect(result.current.record).toBeNull();
  });

  it('shows the answer before the disk has it, then refreshes from the store', async () => {
    let answered = false;
    backend({
      get_ticket: () => {
        const r = rec();
        if (answered) {
          r.requirements!.questions[0].answer = 'Three.';
          r.requirements!.completeness = 'complete';
        }
        return r;
      },
      answer_question: () => { answered = true; return { ok: true }; },
    });
    const onChanged = vi.fn();
    const { result } = renderHook(() => useTicketDetail('FM-003', onChanged));
    await waitFor(() => expect(result.current.record).not.toBeNull());

    await act(async () => {
      await expect(result.current.answer('Q-1', 'Three.')).resolves.toBe(true);
    });
    expect(result.current.record?.requirements?.questions[0].answer).toBe('Three.');
    expect(result.current.record?.requirements?.completeness).toBe('complete');
    expect(onChanged).toHaveBeenCalled();
  });

  it('reverts and names requirements.md when a save fails', async () => {
    backend({
      get_ticket: () => rec(),
      answer_question: () => { throw new Error('EACCES: permission denied'); },
    });
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record).not.toBeNull());

    await act(async () => {
      await expect(result.current.answer('Q-1', 'Three.')).resolves.toBe(false);
    });
    expect(result.current.record?.requirements?.questions[0].answer).toBeNull();
    expect(result.current.actionError).toBe('EACCES: permission denied — .foreman/FM-003/requirements.md');
  });

  it('names ticket.md when a gate write fails', async () => {
    backend({
      get_ticket: () => rec(),
      set_design_gate: () => { throw new Error('A waived gate needs a reason.'); },
    });
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record).not.toBeNull());

    await act(async () => {
      await expect(result.current.setGate('WAIVED')).resolves.toBe(false);
    });
    expect(result.current.actionError).toBe('A waived gate needs a reason. — .foreman/FM-003/ticket.md');
  });

  it('sends a ticket back with its reason', async () => {
    const call = backend({ get_ticket: () => rec(), recall_ticket: () => ({ ok: true }) });
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record).not.toBeNull());

    await act(async () => {
      await expect(result.current.sendBack('Criteria are too thin.')).resolves.toBe(true);
    });
    expect(call).toHaveBeenCalledWith('recall_ticket', {
      id: 'FM-003', reason: 'Criteria are too thin.',
    });
  });
});

describe('polling while in flight', () => {
  it('re-reads its ticket every three seconds while a run is recorded on it', async () => {
    vi.useFakeTimers();
    try {
      const live = rec({ ticket: { ...rec().ticket, run: { role: 'ba', started_at: new Date().toISOString() } } });
      const call = backend({ get_ticket: () => live });
      renderHook(() => useTicketDetail('FM-003', () => {}));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(call).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
      expect(call).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not poll a ticket with nothing running', async () => {
    vi.useFakeTimers();
    try {
      const call = backend({ get_ticket: () => rec() });
      renderHook(() => useTicketDetail('FM-003', () => {}));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      expect(call).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-reads the ticket when main says it changed, without a loading flicker (Plan 12)', async () => {
    let stage: 'ba' | 'dev' = 'ba';
    const call = vi.fn(async (name: string) => {
      if (name !== 'get_ticket') throw new Error(`unexpected tool ${name}`);
      return rec({ ticket: { ...rec().ticket, stage } });
    });
    const { bridge, emit } = fakeBridge(call);
    setForemanBridge(bridge);
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record?.ticket.stage).toBe('ba'));
    stage = 'dev';
    act(() => emit({ reason: 'run_started', id: 'FM-003' }));
    await waitFor(() => expect(result.current.record?.ticket.stage).toBe('dev'));
    expect(result.current.loading).toBe(false);
    // Another ticket's change is not this modal's business.
    const calls = call.mock.calls.length;
    act(() => emit({ reason: 'run_started', id: 'FM-999' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(call.mock.calls.length).toBe(calls);
  });

  it('shows a message before the disk has it, then refreshes from the store (Plan 12)', async () => {
    let sent = false;
    const call = backend({
      get_ticket: () => {
        const r = rec();
        if (sent) r.chat = { messages: [{ id: 'M-2', from: 'person', at: '', text: 'Three.', answers: ['Q-1'] }] };
        return r;
      },
      send_message: () => { sent = true; return { id: 'M-2', answered: ['Q-1'], recalled: false }; },
    });
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record).not.toBeNull());
    await act(async () => {
      await expect(result.current.send('Three.')).resolves.toBe(true);
    });
    expect(call).toHaveBeenCalledWith('send_message', { id: 'FM-003', text: 'Three.' });
    expect(result.current.record?.chat?.messages[0].id).toBe('M-2');
  });

  it('reverts and names chat.md when a message fails', async () => {
    backend({
      get_ticket: () => rec(),
      send_message: () => { throw new Error('This ticket is ready. Ask for more as a new request.'); },
    });
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record).not.toBeNull());
    await act(async () => {
      await expect(result.current.send('More.')).resolves.toBe(false);
    });
    expect(result.current.record?.chat).toBeUndefined();
    expect(result.current.actionError).toBe('This ticket is ready. Ask for more as a new request. — .foreman/FM-003/chat.md');
  });

  it('creates a new request from a message and starts BA on it', async () => {
    const call = backend({
      get_ticket: () => rec(),
      create_ticket: () => ({ id: 'FM-010' }),
      start_run: () => ({ started: true }),
    });
    const onChanged = vi.fn();
    const { result } = renderHook(() => useTicketDetail('FM-003', onChanged));
    await waitFor(() => expect(result.current.record).not.toBeNull());
    let id: string | null = null;
    await act(async () => { id = await result.current.newRequest('Export as PDF too'); });
    expect(id).toBe('FM-010');
    expect(call).toHaveBeenCalledWith('create_ticket', { title: 'Export as PDF too', summary: 'Export as PDF too' });
    await waitFor(() => expect(call).toHaveBeenCalledWith('start_run', expect.objectContaining({ role: 'ba', id: 'FM-010' })));
    expect(onChanged).toHaveBeenCalled();
  });
});
