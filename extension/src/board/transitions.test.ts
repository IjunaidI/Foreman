import { describe, it, expect } from 'vitest';
import { canAdvance, retryExhausted, verdictOf } from './transitions';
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
