import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutopilot } from './useAutopilot';
import { setForemanServices } from './foremanClient';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../../shared/ticketSchema';

beforeEach(() => setForemanServices(null));

function host(initial: Record<string, unknown> = {}): ForemanHost {
  const data = { ...initial };
  return {
    workspacePath: '/tmp/project',
    storage: {
      get: <T,>(key: string) => data[key] as T | undefined,
      set: async <T,>(key: string, value: T) => { data[key] = value; },
    },
  } as unknown as ForemanHost;
}

function dev(id: string): TicketRecord {
  return {
    ticket: {
      id, title: id, stage: 'dev', created: '', updated: '2026-09-02T09:00:00.000Z',
      gates: { design: { verdict: 'PASS', at: '', by: 'auto' } }, retry: { attempt: 0, limit: 3 },
    },
    summary: '', implNotes: null, testReport: null,
    requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] },
  };
}

function withAI() {
  const sendPrompt = vi.fn(async (_o: { prompt: string }) => ({ sessionId: 's', response: '' }));
  setForemanServices({ ai: { callBackendTool: async () => ({}), sendPrompt } });
  return sendPrompt;
}

describe('useAutopilot', () => {
  it('starts the next role when tickets load', async () => {
    const sendPrompt = withAI();
    renderHook(() => useAutopilot(host(), [dev('FM-101')], () => {}));
    await vi.waitFor(() => expect(sendPrompt).toHaveBeenCalledTimes(1));
    expect(sendPrompt.mock.calls[0][0].prompt).toContain('foreman:engineer');
  });

  it('starts nothing when Auto is off', async () => {
    const sendPrompt = withAI();
    renderHook(() => useAutopilot(host({ 'foreman.autopilot': false }), [dev('FM-102')], () => {}));
    await new Promise((r) => setTimeout(r, 20));
    expect(sendPrompt).not.toHaveBeenCalled();
  });

  it('reloads the board when a run settles', async () => {
    withAI();
    const reload = vi.fn();
    renderHook(() => useAutopilot(host(), [dev('FM-103')], reload));
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('exposes and persists the toggle', async () => {
    withAI();
    const h = host();
    const { result } = renderHook(() => useAutopilot(h, [], () => {}));
    expect(result.current.auto).toBe(true);
    await act(async () => { result.current.setAuto(false); });
    expect(result.current.auto).toBe(false);
    expect(h.storage.get<boolean>('foreman.autopilot')).toBe(false);
  });
});
