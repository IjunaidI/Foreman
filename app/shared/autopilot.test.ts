import { describe, it, expect, vi } from 'vitest';
import { tick, replyDue } from './autopilot';
import type { TicketRecord } from './ticketSchema';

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
  it('starts the next role on every eligible ticket, once each', async () => {
    const start = vi.fn(() => true);
    const intake = (id: string) => record(id, { stage: 'intake', gates: {} }, { requirements: null });
    const started = await tick([intake('FM-001'), intake('FM-002')], start, NOW);
    expect(started).toEqual([{ id: 'FM-001', role: 'ba' }, { id: 'FM-002', role: 'ba' }]);
    expect(start).toHaveBeenCalledTimes(2);
  });

  // Until worktrees (Plan 8b) every role works in the workspace, so two
  // Engineers at once would edit the same files. One ticket builds at a time;
  // BA is read-only and is not held back.
  it('lets only one ticket be in Building or Checking at a time', async () => {
    const start = vi.fn(() => true);
    const started = await tick([record('FM-001'), record('FM-002', { stage: 'qa' }), record('FM-003', { stage: 'intake', gates: {} }, { requirements: null })], start, NOW);
    expect(started).toEqual([{ id: 'FM-001', role: 'engineer' }, { id: 'FM-003', role: 'ba' }]);
  });

  it('starts no Engineer or QA while another ticket is already building', async () => {
    const start = vi.fn(() => true);
    const building = record('FM-001', { run: { role: 'qa', started_at: '2026-09-02T11:59:00.000Z' } });
    expect(await tick([building, record('FM-002')], start, NOW)).toEqual([]);
  });

  // Plan 8b: a git project gives every ticket its own worktree, so the
  // one-at-a-time rule is off and every eligible builder starts.
  it('starts every eligible Engineer and QA at once when tickets are isolated', async () => {
    const start = vi.fn(() => true);
    const building = record('FM-001', { run: { role: 'qa', started_at: '2026-09-02T11:59:00.000Z' } });
    const started = await tick([building, record('FM-002'), record('FM-003', { stage: 'qa' })], start, NOW, { isolated: true });
    expect(started).toEqual([{ id: 'FM-002', role: 'engineer' }, { id: 'FM-003', role: 'qa' }]);
  });

  it('keeps the one-at-a-time rule when they are not', async () => {
    const start = vi.fn(() => true);
    const started = await tick([record('FM-001'), record('FM-002')], start, NOW, { isolated: false });
    expect(started).toEqual([{ id: 'FM-001', role: 'engineer' }]);
  });

  it('passes the retry count so a re-run names the failure', async () => {
    const start = vi.fn((_r: unknown, _id: string, _opts: unknown) => true);
    await tick([record('FM-003', { retry: { attempt: 1, limit: 3 } })], start, NOW);
    expect(start.mock.calls[0][2]).toMatchObject({ attempt: 1, limit: 3 });
  });

  it('starts nothing on a ticket waiting on a person', async () => {
    const start = vi.fn(() => true);
    const held = record('FM-004', { stage: 'ba', gates: {} }, {
      requirements: {
        completeness: 'partial', criteria: [], assumptions: [],
        questions: [{ id: 'Q-1', asked_by: 'ba', asked_at: '', text: '?', answer: null, answered_at: null }],
      },
    });
    expect(await tick([held], start, NOW)).toEqual([]);
    expect(start).not.toHaveBeenCalled();
  });

  it('starts nothing on a ticket in flight or stalled', async () => {
    const start = vi.fn(() => true);
    const running = record('FM-005', { run: { role: 'engineer', started_at: '2026-09-02T11:59:00.000Z' } });
    const stalledOne = record('FM-006', {
      runs: [{ role: 'engineer', started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' }],
    });
    expect(await tick([running, stalledOne], start, NOW)).toEqual([]);
  });

  it('reports only what actually started — a refused start is not a start', async () => {
    const start = vi.fn((_r: unknown, id: string) => id !== 'FM-001');
    expect(await tick([record('FM-001'), record('FM-002')], start, NOW)).toEqual([{ id: 'FM-002', role: 'engineer' }]);
  });
});

describe('tick and a sync conflict (Plan 9)', () => {
  it('starts Engineer at Review to resolve, naming the files', async () => {
    const start = vi.fn((_r: unknown, _id: string, _opts: unknown) => true);
    const conflicted = record('FM-007', {
      stage: 'review',
      gates: {
        design: { verdict: 'PASS', at: '2026-09-02T09:00:00.000Z', by: 'auto' },
        verdict: { verdict: 'PASS', at: '2026-09-02T10:00:00.000Z', by: 'qa' },
      },
      sync: { files: ['index.html', 'src/app.js'], main: 'abc', at: '' },
    });
    expect(await tick([conflicted], start, NOW, { isolated: true })).toEqual([{ id: 'FM-007', role: 'engineer' }]);
    expect(start.mock.calls[0][2]).toEqual({ attempt: 0, limit: 3, task: 'resolve', files: ['index.html', 'src/app.js'] });
  });
});

describe('the reply task (Plan 12)', () => {
  const msg = (from: 'person' | 'ba', id: string) => ({ id, from, at: '2026-09-05T10:00:00.000Z', text: 'x' });
  const atBA = (extra: Partial<TicketRecord>) =>
    record('FM-001', { stage: 'ba', gates: {} }, { requirements: { completeness: 'partial', criteria: [], questions: [], assumptions: [] }, ...extra });

  it('is due when the last message is the person\'s and BA has written before', () => {
    expect(replyDue(atBA({ chat: { messages: [msg('person', 'M-1'), msg('ba', 'M-2'), msg('person', 'M-3')] } }))).toBe(true);
  });

  it('is not due on a first run, when BA spoke last, or with no chat', () => {
    expect(replyDue(record('FM-001', { stage: 'intake', gates: {} }, { requirements: null, chat: { messages: [msg('person', 'M-1')] } }))).toBe(false);
    expect(replyDue(atBA({ chat: { messages: [msg('person', 'M-1'), msg('ba', 'M-2')] } }))).toBe(false);
    expect(replyDue(atBA({ chat: null }))).toBe(false);
    expect(replyDue(atBA({}))).toBe(false);
  });

  it('starts BA with the reply task when it is due', async () => {
    const start = vi.fn((_r: unknown, _id: string, _opts: unknown) => true);
    const rec = atBA({ chat: { messages: [msg('person', 'M-1'), msg('ba', 'M-2'), msg('person', 'M-3')] } });
    expect(await tick([rec], start, NOW)).toEqual([{ id: 'FM-001', role: 'ba' }]);
    expect(start.mock.calls[0][2]).toEqual({ attempt: 0, limit: 3, task: 'reply' });
  });

  it('starts BA plainly on a first run', async () => {
    const start = vi.fn((_r: unknown, _id: string, _opts: unknown) => true);
    const rec = record('FM-001', { stage: 'intake', gates: {} }, { requirements: null, chat: { messages: [msg('person', 'M-1')] } });
    await tick([rec], start, NOW);
    expect(start.mock.calls[0][2]).toEqual({ attempt: 0, limit: 3 });
  });
});
