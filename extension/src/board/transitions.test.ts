import { describe, it, expect } from 'vitest';
import { canAdvance, retryExhausted, verdictOf, inFlight, manualRun, nextRun, stalled } from './transitions';
import type { TicketRecord } from '../store/ticketSchema';
import { gateAfter, stageIndex } from './stages';
import type { Ticket } from './types';

function ticket(over: Partial<Ticket> = {}): Ticket {
  return {
    id: 'FM-001',
    title: 'Add session export',
    stage: 'ba',
    chips: [],
    updatedAt: '2026-08-29T00:00:00.000Z',
    ...over,
  };
}

describe('stage ordering', () => {
  it('orders intake before review', () => {
    expect(stageIndex('intake')).toBeLessThan(stageIndex('review'));
  });

  it('puts the design gate after BA and the verdict gate after QA', () => {
    expect(gateAfter('ba')?.id).toBe('design');
    expect(gateAfter('qa')?.id).toBe('verdict');
    expect(gateAfter('dev')).toBeUndefined();
  });
});

describe('canAdvance', () => {
  it('blocks a BA ticket with no design gate chip', () => {
    expect(canAdvance(ticket({ stage: 'ba' }))).toBe(false);
  });

  it('blocks a BA ticket whose design gate is still awaiting', () => {
    const t = ticket({
      stage: 'ba',
      chips: [{ kind: 'gate', gate: 'design', verdict: 'AWAITING' }],
    });
    expect(canAdvance(t)).toBe(false);
  });

  it('allows a BA ticket whose design gate passed', () => {
    const t = ticket({
      stage: 'ba',
      chips: [{ kind: 'gate', gate: 'design', verdict: 'PASS' }],
    });
    expect(canAdvance(t)).toBe(true);
  });

  it('allows a waived gate through', () => {
    const t = ticket({
      stage: 'qa',
      chips: [{ kind: 'gate', gate: 'verdict', verdict: 'WAIVED' }],
    });
    expect(canAdvance(t)).toBe(true);
  });

  it('blocks a failed gate', () => {
    const t = ticket({
      stage: 'qa',
      chips: [{ kind: 'gate', gate: 'verdict', verdict: 'FAIL' }],
    });
    expect(canAdvance(t)).toBe(false);
  });

  it('blocks a not-verified gate, which is never a silent pass', () => {
    const t = ticket({
      stage: 'qa',
      chips: [{ kind: 'gate', gate: 'verdict', verdict: 'NOT_VERIFIED' }],
    });
    expect(canAdvance(t)).toBe(false);
  });

  it('allows a stage with no gate after it', () => {
    expect(canAdvance(ticket({ stage: 'dev' }))).toBe(true);
  });
});

describe('retryExhausted', () => {
  it('is false with no retry chip', () => {
    expect(retryExhausted(ticket())).toBe(false);
  });

  it('is false below the limit', () => {
    const t = ticket({ chips: [{ kind: 'retry', attempt: 2, limit: 3 }] });
    expect(retryExhausted(t)).toBe(false);
  });

  it('is true at the limit', () => {
    const t = ticket({ chips: [{ kind: 'retry', attempt: 3, limit: 3 }] });
    expect(retryExhausted(t)).toBe(true);
  });
});

describe('verdictOf', () => {
  it('returns undefined when the gate has no chip', () => {
    expect(verdictOf(ticket(), 'design')).toBeUndefined();
  });

  it('returns the recorded verdict', () => {
    const t = ticket({
      chips: [{ kind: 'gate', gate: 'design', verdict: 'CONCERNS' }],
    });
    expect(verdictOf(t, 'design')).toBe('CONCERNS');
  });
});

function record(over: Partial<TicketRecord['ticket']> = {}, extra: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-001', title: 'Add export', stage: 'dev',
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

describe('manualRun', () => {
  it('follows the stage alone', () => {
    expect(manualRun(record({ stage: 'intake' }))).toBe('ba');
    expect(manualRun(record({ stage: 'ba' }))).toBe('ba');
    expect(manualRun(record({ stage: 'dev' }))).toBe('engineer');
    expect(manualRun(record({ stage: 'qa' }))).toBe('qa');
    expect(manualRun(record({ stage: 'review' }))).toBeNull();
  });
  it('offers nothing on a malformed ticket', () => {
    expect(manualRun(record({}, { malformed: { file: 'x', reason: 'y' } }))).toBeNull();
  });
});

describe('inFlight', () => {
  it('is true for a fresh run and false for none', () => {
    expect(inFlight(record({ run: { role: 'engineer', started_at: '2026-09-02T11:50:00.000Z' } }), NOW)).toBe(true);
    expect(inFlight(record(), NOW)).toBe(false);
  });
  it('treats a run older than thirty minutes as stale', () => {
    expect(inFlight(record({ run: { role: 'engineer', started_at: '2026-09-02T11:00:00.000Z' } }), NOW)).toBe(false);
  });
});

describe('stalled', () => {
  const ended = { role: 'engineer' as const, started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' };
  it('is true when the last run was this role and the ticket did not change after it ended', () => {
    expect(stalled(record({ updated: '2026-09-02T09:00:00.000Z', runs: [ended] }))).toBe(true);
  });
  it('is false when the ticket changed after the run ended — a person or another role acted', () => {
    expect(stalled(record({ updated: '2026-09-02T09:30:00.000Z', runs: [ended] }))).toBe(false);
  });
  it('is false when the last run was a different role', () => {
    expect(stalled(record({ updated: '2026-09-02T09:00:00.000Z', runs: [{ ...ended, role: 'qa' }] }))).toBe(false);
  });
  it('is false with no runs at all', () => {
    expect(stalled(record())).toBe(false);
  });
});

describe('nextRun', () => {
  it('starts BA on a new ticket', () => {
    expect(nextRun(record({ stage: 'intake', gates: {} }, { requirements: null }), NOW)).toBe('ba');
  });
  it('starts Engineer at Dev and QA at QA', () => {
    expect(nextRun(record({ stage: 'dev' }), NOW)).toBe('engineer');
    expect(nextRun(record({ stage: 'qa' }), NOW)).toBe('qa');
  });
  it('starts nothing at Review', () => {
    expect(nextRun(record({ stage: 'review' }), NOW)).toBeNull();
  });
  it('never pre-empts a person: an open question holds', () => {
    const held = record({ stage: 'ba', gates: {} }, {
      requirements: {
        completeness: 'partial', criteria: [], assumptions: [],
        questions: [{ id: 'Q-1', asked_by: 'ba', asked_at: '', text: '?', answer: null, answered_at: null }],
      },
    });
    expect(nextRun(held, NOW)).toBeNull();
  });
  it('never pre-empts a person: a blocked ticket holds', () => {
    const blocked = record({ stage: 'ba', gates: {} }, {
      requirements: { completeness: 'blocked', reason: 'no intent', criteria: [], questions: [], assumptions: [] },
    });
    expect(nextRun(blocked, NOW)).toBeNull();
  });
  it('re-runs BA on a ticket a person sent back', () => {
    const recalled = record({ stage: 'ba', gates: {}, recall_reason: 'wrong scope' }, {
      requirements: { completeness: 'partial', criteria: [], questions: [], assumptions: [] },
    });
    expect(nextRun(recalled, NOW)).toBe('ba');
  });
  it('starts nothing while a run is in flight', () => {
    expect(nextRun(record({ run: { role: 'engineer', started_at: '2026-09-02T11:55:00.000Z' } }), NOW)).toBeNull();
  });
  it('starts nothing on a stalled ticket', () => {
    const r = record({
      updated: '2026-09-02T09:00:00.000Z',
      runs: [{ role: 'engineer', started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' }],
    });
    expect(nextRun(r, NOW)).toBeNull();
  });
  it('starts nothing once retries are exhausted', () => {
    expect(nextRun(record({ stage: 'qa', retry: { attempt: 3, limit: 3 } }), NOW)).toBeNull();
  });
  it('starts nothing on a malformed ticket', () => {
    expect(nextRun(record({}, { malformed: { file: 'x', reason: 'y' } }), NOW)).toBeNull();
  });
});
