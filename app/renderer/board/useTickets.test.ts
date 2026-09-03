import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useTickets, pollInterval, BUSY_MS, IDLE_MS } from './useTickets';
import { setForemanBridge } from './foremanClient';
import { fakeBridge } from './testBridge';

function withBackend(impl: () => Promise<unknown>) {
  const callBackendTool = vi.fn(impl);
  const { bridge, emit } = fakeBridge(callBackendTool);
  setForemanBridge(bridge);
  Object.assign(callBackendTool, { emit });
  return callBackendTool as typeof callBackendTool & { emit: typeof emit };
}

beforeEach(() => setForemanBridge(null));

const rec = (id: string) => ({
  ticket: { id, title: id, stage: 'ba', created: '', updated: '', gates: {}, retry: { attempt: 0, limit: 3 } },
  summary: '', requirements: null,
});

describe('useTickets', () => {
  it('loads tickets from the store', async () => {
    withBackend(async () => ({ tickets: [rec('FM-001')] }));
    const { result } = renderHook(() => useTickets());
    await waitFor(() => expect(result.current.tickets).toHaveLength(1));
    expect(result.current.error).toBeNull();
  });

  it('reports the store being unavailable instead of showing an empty board', async () => {
    const { result } = renderHook(() => useTickets());
    await waitFor(() => expect(result.current.error).toMatch(/not running/i));
    expect(result.current.tickets).toEqual([]);
  });

  it('reports a backend error message', async () => {
    withBackend(async () => { throw new Error('permission denied'); });
    const { result } = renderHook(() => useTickets());
    await waitFor(() => expect(result.current.error).toMatch(/permission denied/));
  });

  it('reloads on demand and clears a previous error', async () => {
    let fail = true;
    withBackend(async () => {
      if (fail) throw new Error('permission denied');
      return { tickets: [rec('FM-001')] };
    });
    const { result } = renderHook(() => useTickets());
    await waitFor(() => expect(result.current.error).toBeTruthy());

    fail = false;
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.error).toBeNull());
    expect(result.current.tickets).toHaveLength(1);
  });
});

const running = (id: string) => ({
  ...rec(id),
  ticket: { ...rec(id).ticket, run: { role: 'engineer', started_at: new Date().toISOString() } },
});

describe('polling', () => {
  it('polls fast while a ticket is in flight and slowly otherwise', () => {
    expect(pollInterval([rec('FM-001') as never])).toBe(IDLE_MS);
    expect(pollInterval([running('FM-001') as never])).toBe(BUSY_MS);
  });

  it('re-reads the store on its own', async () => {
    vi.useFakeTimers();
    try {
      const call = withBackend(async () => ({ tickets: [running('FM-001')] }));
      renderHook(() => useTickets());
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(call).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(BUSY_MS); });
      expect(call).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-reads when the window regains focus', async () => {
    const call = withBackend(async () => ({ tickets: [] }));
    renderHook(() => useTickets());
    await waitFor(() => expect(call).toHaveBeenCalledTimes(1));
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(call).toHaveBeenCalledTimes(2));
  });

  it('reloads the moment main says something changed', async () => {
    const call = withBackend(async () => ({ tickets: [] }));
    renderHook(() => useTickets());
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(1));
    act(() => call.emit({ reason: 'store', id: 'FM-001' }));
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(2));
  });
});
