import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  setForemanServices, listTickets, answerQuestion, setDesignGate,
  ForemanBackendUnavailable,
} from './foremanClient';

beforeEach(() => setForemanServices(null));

describe('foremanClient', () => {
  it('throws a typed error when activate never supplied services', async () => {
    await expect(listTickets()).rejects.toBeInstanceOf(ForemanBackendUnavailable);
  });

  it('throws a typed error when the ai service is missing', async () => {
    setForemanServices({});
    await expect(listTickets()).rejects.toBeInstanceOf(ForemanBackendUnavailable);
  });

  it('namespaces tool names with foreman.', async () => {
    const callBackendTool = vi.fn(async () => ({ tickets: [] }));
    setForemanServices({ ai: { callBackendTool } });
    await listTickets();
    expect(callBackendTool).toHaveBeenCalledWith('foreman.list_tickets', {});
  });

  it('unwraps the tickets array', async () => {
    const callBackendTool = vi.fn(async () => ({ tickets: [{ ticket: { id: 'FM-001' } }] }));
    setForemanServices({ ai: { callBackendTool } });
    const out = await listTickets();
    expect(out).toHaveLength(1);
  });

  it('passes answer arguments through in the shape the tool expects', async () => {
    const callBackendTool = vi.fn(async () => ({ ok: true }));
    setForemanServices({ ai: { callBackendTool } });
    await answerQuestion('FM-003', 'Q-1', 'Markdown.');
    expect(callBackendTool).toHaveBeenCalledWith('foreman.answer_question', {
      id: 'FM-003', question_id: 'Q-1', answer: 'Markdown.',
    });
  });

  it('surfaces a backend error rather than swallowing it', async () => {
    const callBackendTool = vi.fn(async () => { throw new Error('module not running'); });
    setForemanServices({ ai: { callBackendTool } });
    await expect(setDesignGate('FM-003', 'PASS')).rejects.toThrow(/module not running/);
  });
});
