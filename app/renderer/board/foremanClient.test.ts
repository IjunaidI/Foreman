import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  setForemanBridge, listTickets, answerQuestion, startRun, ForemanBackendUnavailable,
} from './foremanClient';
import { fakeBridge } from './testBridge';

beforeEach(() => setForemanBridge(null));

describe('foremanClient', () => {
  it('says the store is unreachable when there is no bridge', async () => {
    await expect(listTickets()).rejects.toBeInstanceOf(ForemanBackendUnavailable);
    await expect(listTickets()).rejects.toThrow('The Foreman store is not running.');
  });

  it('calls tools by their bare store names', async () => {
    const call = vi.fn(async () => ({ tickets: [] }));
    setForemanBridge(fakeBridge(call).bridge);
    await listTickets();
    expect(call).toHaveBeenCalledWith('list_tickets', {});
  });

  it('unwraps the ticket list', async () => {
    const call = vi.fn(async () => ({ tickets: [{ ticket: { id: 'FM-001' } }] }));
    setForemanBridge(fakeBridge(call).bridge);
    const tickets = await listTickets();
    expect(tickets).toHaveLength(1);
  });

  it('renames camelCase arguments to the store spelling', async () => {
    const call = vi.fn(async () => ({ ok: true }));
    setForemanBridge(fakeBridge(call).bridge);
    await answerQuestion('FM-001', 'Q-1', 'Markdown.');
    expect(call).toHaveBeenCalledWith('answer_question', { id: 'FM-001', question_id: 'Q-1', answer: 'Markdown.' });
  });

  it('passes a store error through with its message', async () => {
    const call = vi.fn(async () => { throw new Error('module not running'); });
    setForemanBridge(fakeBridge(call).bridge);
    await expect(listTickets()).rejects.toThrow('module not running');
  });

  it('asks main to start a run and returns its answer', async () => {
    const call = vi.fn(async () => ({ started: false, reason: 'BA is already running on FM-001.' }));
    setForemanBridge(fakeBridge(call).bridge);
    const r = await startRun({ role: 'ba', id: 'FM-001' });
    expect(call).toHaveBeenCalledWith('start_run', { role: 'ba', id: 'FM-001' });
    expect(r).toEqual({ started: false, reason: 'BA is already running on FM-001.' });
  });
});
