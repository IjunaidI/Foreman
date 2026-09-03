import { describe, it, expect, vi } from 'vitest';
import { tick, readAuto, writeAuto, AUTO_KEY } from './autopilot';
import type { TicketRecord } from './ticketSchema';
import type { ForemanStorage } from '../renderer/host';

function record(id: string, over: Partial<TicketRecord['ticket']> = {}, extra: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id, title: id, stage: 'dev',
      created: '2026-09-02T09:00:00.000Z', updated: '2026-09-02T09:00:00.000Z',
      gates: { design: { verdict: 'PASS', at: '2026-09-02T09:00:00.000Z', by: 'auto' } },
      retry: { attempt: 0, limit: 3 }, ...over,
    },
    summary: '', implNotes: null, testReport: null,
    requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] },
    ...extra,
  };
}
const NOW = Date.parse('2026-09-02T12:00:00.000Z');

describe('tick', () => {
  it('starts the next role on every eligible ticket, once each', () => {
    const start = vi.fn(() => true);
    const intake = (id: string) => record(id, { stage: 'intake', gates: {} }, { requirements: null });
    const started = tick([intake('FM-001'), intake('FM-002')], start, NOW);
    expect(started).toEqual([{ id: 'FM-001', role: 'ba' }, { id: 'FM-002', role: 'ba' }]);
    expect(start).toHaveBeenCalledTimes(2);
  });

  // Until worktrees (Plan 8b) every role works in the workspace, so two
  // Engineers at once would edit the same files. One ticket builds at a time;
  // BA is read-only and is not held back.
  it('lets only one ticket be in Building or Checking at a time', () => {
    const start = vi.fn(() => true);
    const started = tick([record('FM-001'), record('FM-002', { stage: 'qa' }), record('FM-003', { stage: 'intake', gates: {} }, { requirements: null })], start, NOW);
    expect(started).toEqual([{ id: 'FM-001', role: 'engineer' }, { id: 'FM-003', role: 'ba' }]);
  });

  it('starts no Engineer or QA while another ticket is already building', () => {
    const start = vi.fn(() => true);
    const building = record('FM-001', { run: { role: 'qa', started_at: '2026-09-02T11:59:00.000Z' } });
    expect(tick([building, record('FM-002')], start, NOW)).toEqual([]);
  });

  it('passes the retry count so a re-run names the failure', () => {
    const start = vi.fn((_r: unknown, _id: string, _opts: unknown) => true);
    tick([record('FM-003', { retry: { attempt: 1, limit: 3 } })], start, NOW);
    expect(start.mock.calls[0][2]).toMatchObject({ attempt: 1, limit: 3 });
  });

  it('starts nothing on a ticket waiting on a person', () => {
    const start = vi.fn(() => true);
    const held = record('FM-004', { stage: 'ba', gates: {} }, {
      requirements: {
        completeness: 'partial', criteria: [], assumptions: [],
        questions: [{ id: 'Q-1', asked_by: 'ba', asked_at: '', text: '?', answer: null, answered_at: null }],
      },
    });
    expect(tick([held], start, NOW)).toEqual([]);
    expect(start).not.toHaveBeenCalled();
  });

  it('starts nothing on a ticket in flight or stalled', () => {
    const start = vi.fn(() => true);
    const running = record('FM-005', { run: { role: 'engineer', started_at: '2026-09-02T11:59:00.000Z' } });
    const stalledOne = record('FM-006', {
      runs: [{ role: 'engineer', started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' }],
    });
    expect(tick([running, stalledOne], start, NOW)).toEqual([]);
  });

  it('reports only what actually started — a refused start is not a start', () => {
    const start = vi.fn((_r: unknown, id: string) => id !== 'FM-001');
    expect(tick([record('FM-001'), record('FM-002')], start, NOW)).toEqual([{ id: 'FM-002', role: 'engineer' }]);
  });
});

describe('the Auto setting', () => {
  function storage(initial: Record<string, unknown> = {}): ForemanStorage & { data: Record<string, unknown> } {
    const data = { ...initial };
    return {
      data,
      get: <T,>(key: string) => data[key] as T | undefined,
      set: async <T,>(key: string, value: T) => { data[key] = value; },
    };
  }

  it('defaults to on — the default is unattended', () => {
    expect(readAuto(storage())).toBe(true);
  });

  it('reads an explicit off', () => {
    expect(readAuto(storage({ [AUTO_KEY]: false }))).toBe(false);
  });

  it('writes the choice under its key', async () => {
    const s = storage();
    await writeAuto(s, false);
    expect(s.data[AUTO_KEY]).toBe(false);
  });
});
