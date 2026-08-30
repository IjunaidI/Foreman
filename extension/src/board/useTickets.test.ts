import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useTickets } from './useTickets';
import { setForemanServices } from './foremanClient';
import type { ForemanHost } from '../host';

const host = { workspacePath: '/tmp/project' } as unknown as ForemanHost;

function withBackend(impl: () => Promise<unknown>) {
  const callBackendTool = vi.fn(impl);
  setForemanServices({ ai: { callBackendTool } });
  return callBackendTool;
}

beforeEach(() => setForemanServices(null));

const rec = (id: string) => ({
  ticket: { id, title: id, stage: 'ba', created: '', updated: '', gates: {}, retry: { attempt: 0, limit: 3 } },
  summary: '', requirements: null,
});

describe('useTickets', () => {
  it('loads tickets from the store', async () => {
    withBackend(async () => ({ tickets: [rec('FM-001')] }));
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.tickets).toHaveLength(1));
    expect(result.current.error).toBeNull();
  });

  it('reports the store being unavailable instead of showing an empty board', async () => {
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.error).toMatch(/not running/i));
    expect(result.current.tickets).toEqual([]);
  });

  it('reports a backend error message', async () => {
    withBackend(async () => { throw new Error('permission denied'); });
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.error).toMatch(/permission denied/));
  });

  it('reloads on demand and clears a previous error', async () => {
    let fail = true;
    withBackend(async () => {
      if (fail) throw new Error('permission denied');
      return { tickets: [rec('FM-001')] };
    });
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.error).toBeTruthy());

    fail = false;
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.error).toBeNull());
    expect(result.current.tickets).toHaveLength(1);
  });
});
