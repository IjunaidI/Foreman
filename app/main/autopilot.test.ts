// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createAutopilot, type AutopilotDeps } from './autopilot';
import type { TicketRecord } from '../shared/ticketSchema';

function dev(id: string, over: Partial<TicketRecord['ticket']> = {}): TicketRecord {
  return {
    ticket: {
      id, title: id, stage: 'dev', created: '', updated: '2026-09-02T09:00:00.000Z',
      gates: { design: { verdict: 'PASS', at: '', by: 'auto' } }, retry: { attempt: 0, limit: 3 }, ...over,
    },
    summary: '', implNotes: null, testReport: null,
    requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] },
  };
}

function harness(records: TicketRecord[], over: Partial<AutopilotDeps> = {}) {
  let on = true;
  const start = vi.fn(async () => true);
  const notify = vi.fn();
  const log = vi.fn();
  const deps: AutopilotDeps = {
    list: async () => records,
    start,
    read: () => on,
    write: (v) => { on = v; },
    notify,
    log,
    intervalMs: 1000,
    debounceMs: 50,
    ...over,
  };
  return { ap: createAutopilot(deps), start, notify, log, isOn: () => on };
}

afterEach(() => vi.useRealTimers());

describe('autopilot', () => {
  it('starts the next role for a ticket at Dev', async () => {
    const h = harness([dev('FM-101')]);
    expect(await h.ap.tick()).toEqual([{ id: 'FM-101', role: 'engineer' }]);
    expect(h.start).toHaveBeenCalledWith('engineer', 'FM-101', { attempt: 0, limit: 3 });
  });

  it('starts nothing when off, and ticks at once when turned on', async () => {
    const h = harness([dev('FM-102')]);
    h.ap.setOn(false);
    expect(await h.ap.tick()).toEqual([]);
    expect(h.start).not.toHaveBeenCalled();
    h.ap.setOn(true);
    await vi.waitFor(() => expect(h.start).toHaveBeenCalledTimes(1));
    expect(h.notify).toHaveBeenCalledWith({ reason: 'autopilot' });
    expect(h.isOn()).toBe(true);
  });

  it('asks whether the project isolates tickets, and stops serialising when it does (Plan 8b)', async () => {
    const running = dev('FM-103', { run: { role: 'engineer', started_at: new Date().toISOString() } });
    const isolated = vi.fn(async () => true);
    const h = harness([running, dev('FM-104')], { isolated });
    expect(await h.ap.tick()).toEqual([{ id: 'FM-104', role: 'engineer' }]);
    expect(isolated).toHaveBeenCalledTimes(1);
  });

  it('serialises, and says so in the log, when the isolation check itself fails', async () => {
    const running = dev('FM-103', { run: { role: 'engineer', started_at: new Date().toISOString() } });
    const h = harness([running, dev('FM-104')], { isolated: async () => { throw new Error('git missing'); } });
    expect(await h.ap.tick()).toEqual([]);
    expect(h.log).toHaveBeenCalledWith(expect.stringContaining('git missing'));
  });

  it('serialises engineer and qa: a run in flight blocks a second builder', async () => {
    const running = dev('FM-103', { run: { role: 'engineer', started_at: new Date().toISOString() } });
    const h = harness([running, dev('FM-104')]);
    expect(await h.ap.tick()).toEqual([]);
  });

  it('collapses several schedule() calls inside the debounce into one tick', async () => {
    vi.useFakeTimers();
    const h = harness([dev('FM-105')]);
    h.ap.schedule(); h.ap.schedule(); h.ap.schedule();
    await vi.advanceTimersByTimeAsync(60);
    expect(h.start).toHaveBeenCalledTimes(1);
  });

  it('ticks on the backstop interval once armed, and stops when told', async () => {
    vi.useFakeTimers();
    const records: TicketRecord[] = [];
    const h = harness(records);
    h.ap.arm();
    await vi.advanceTimersByTimeAsync(10);
    records.push(dev('FM-106'));
    await vi.advanceTimersByTimeAsync(1100);
    expect(h.start).toHaveBeenCalledTimes(1);
    h.ap.stop();
    records.push(dev('FM-107'));
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.start).toHaveBeenCalledTimes(1);
  });

  it('runs one tick at a time and queues exactly one more', async () => {
    let release!: () => void;
    const gate = new Promise<TicketRecord[]>((r) => { release = () => r([dev('FM-108')]); });
    let calls = 0;
    const h = harness([], { list: () => { calls++; return calls === 1 ? gate : Promise.resolve([]); } });
    const first = h.ap.tick();
    const second = h.ap.tick();
    const third = h.ap.tick();
    expect(second).toBe(first);
    expect(third).toBe(first);
    release();
    await first;
    await vi.waitFor(() => expect(calls).toBe(2));
    expect(h.start).toHaveBeenCalledTimes(1);
  });

  it('logs a start that rejects and keeps going', async () => {
    const h = harness([dev('FM-109'), dev('FM-110', { stage: 'ba', gates: {} })], {
      start: vi.fn(async () => { throw new Error('boom'); }),
    });
    expect(await h.ap.tick()).toEqual([]);
    expect(h.log).toHaveBeenCalledWith(expect.stringContaining('boom'));
  });
});

describe('autopilot and auto-ship (Plan 9)', () => {
  const ready = (id: string) => dev(id, {
    stage: 'review',
    gates: {
      design: { verdict: 'PASS', at: '', by: 'auto' },
      verdict: { verdict: 'PASS', at: '', by: 'qa' },
    },
    branch: `foreman/${id}`,
  });

  it('ships a fresh PASS when auto-ship is on, one per tick, and ticks again when it ends', async () => {
    const ship = vi.fn(async () => ({ shipped: true }));
    const h = harness([ready('FM-201'), ready('FM-202')], { autoShip: () => true, ship });
    await h.ap.tick();
    expect(ship).toHaveBeenCalledTimes(1);
    expect(ship).toHaveBeenCalledWith('FM-201');
    expect(h.log).toHaveBeenCalledWith('autopilot: shipping FM-201');
  });

  it('ships nothing when auto-ship is off, or the verdict is not a fresh PASS', async () => {
    const ship = vi.fn(async () => ({ shipped: true }));
    const off = harness([ready('FM-201')], { autoShip: () => false, ship });
    await off.ap.tick();
    expect(ship).not.toHaveBeenCalled();
    const concerns = ready('FM-203');
    concerns.ticket.gates.verdict = { verdict: 'CONCERNS', at: '', by: 'qa' };
    const on = harness([concerns], { autoShip: () => true, ship });
    await on.ap.tick();
    expect(ship).not.toHaveBeenCalled();
  });

  it('logs a ship that throws rather than dying', async () => {
    const ship = vi.fn(async () => { throw new Error('git missing'); });
    const h = harness([ready('FM-201')], { autoShip: () => true, ship });
    await h.ap.tick();
    await vi.waitFor(() => expect(h.log).toHaveBeenCalledWith(expect.stringContaining('git missing')));
  });
});
