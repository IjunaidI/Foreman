import { describe, it, expect } from 'vitest';
import { deriveStage } from './stageDecision';
import type { GateRecord } from './ticketSchema';

const gate = (verdict: GateRecord['verdict'], by: GateRecord['by'] = 'auto'): GateRecord =>
  ({ verdict, by, at: '2026-09-01T00:00:00.000Z' });

describe('deriveStage', () => {
  it('holds at BA while the design gate is unset', () => {
    expect(deriveStage({ implemented: false })).toBe('ba');
  });

  it('holds at BA on a design gate that did not pass', () => {
    expect(deriveStage({ design: gate('FAIL'), implemented: false })).toBe('ba');
    expect(deriveStage({ design: gate('CONCERNS'), implemented: false })).toBe('ba');
    expect(deriveStage({ design: gate('NOT_VERIFIED'), implemented: false })).toBe('ba');
  });

  it('sends a passed design gate to Dev', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: false })).toBe('dev');
    expect(deriveStage({ design: gate('WAIVED', 'human'), implemented: false })).toBe('dev');
  });

  it('sends an implemented ticket to QA', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: true })).toBe('qa');
  });

  it('sends a passed verdict gate to Review', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: true, verdict: gate('PASS', 'qa') }))
      .toBe('review');
  });

  it('holds at QA on every verdict that is not a pass', () => {
    for (const v of ['FAIL', 'CONCERNS', 'NOT_VERIFIED'] as const) {
      expect(deriveStage({ design: gate('PASS'), implemented: true, verdict: gate(v, 'qa') }))
        .toBe('qa');
    }
  });

  // The reason this module exists. Losing evidence must walk the ticket back to
  // the stage that produces it, never leave it parked downstream.
  it('walks a ticket back when its evidence disappears', () => {
    expect(deriveStage({ implemented: true, verdict: gate('PASS', 'qa') })).toBe('ba');
    expect(deriveStage({ design: gate('PASS'), implemented: false, verdict: gate('PASS', 'qa') }))
      .toBe('dev');
  });
});
