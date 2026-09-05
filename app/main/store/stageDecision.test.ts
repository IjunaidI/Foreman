import { describe, it, expect } from 'vitest';
import { deriveStage } from './stageDecision';
import type { GateRecord } from '../../shared/ticketSchema';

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

  it('sends CONCERNS to Review — everything passed; a person reads the concern there', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: true, verdict: gate('CONCERNS', 'qa') }))
      .toBe('review');
  });

  it('sends a failed verdict back to Dev while attempts remain', () => {
    for (const v of ['FAIL', 'NOT_VERIFIED'] as const) {
      expect(deriveStage({
        design: gate('PASS'), implemented: true, verdict: gate(v, 'qa'),
        retry: { attempt: 1, limit: 3 },
      })).toBe('dev');
    }
  });

  it('treats a missing retry record as attempts remaining', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: true, verdict: gate('FAIL', 'qa') }))
      .toBe('dev');
  });

  it('holds at QA once attempts are exhausted', () => {
    expect(deriveStage({
      design: gate('PASS'), implemented: true, verdict: gate('FAIL', 'qa'),
      retry: { attempt: 3, limit: 3 },
    })).toBe('qa');
  });

  // Engineer re-worked after the failure: the notes are newer than the verdict,
  // so it is QA's turn again, regardless of attempts.
  it('sends a ticket re-worked after a failure back to QA', () => {
    const verdict = { ...gate('FAIL', 'qa'), at: '2026-09-02T10:00:00.000Z' };
    expect(deriveStage({
      design: gate('PASS'), implemented: true, implementedAt: '2026-09-02T10:05:00.000Z',
      verdict, retry: { attempt: 1, limit: 3 },
    })).toBe('qa');
  });

  it('does not count notes older than the verdict as re-work', () => {
    const verdict = { ...gate('FAIL', 'qa'), at: '2026-09-02T10:00:00.000Z' };
    expect(deriveStage({
      design: gate('PASS'), implemented: true, implementedAt: '2026-09-02T09:55:00.000Z',
      verdict, retry: { attempt: 1, limit: 3 },
    })).toBe('dev');
  });

  // The reason this module exists. Losing evidence must walk the ticket back to
  // the stage that produces it, never leave it parked downstream.
  it('walks a ticket back when its evidence disappears', () => {
    expect(deriveStage({ implemented: true, verdict: gate('PASS', 'qa') })).toBe('ba');
    expect(deriveStage({ design: gate('PASS'), implemented: false, verdict: gate('PASS', 'qa') }))
      .toBe('dev');
  });
});

describe('deriveStage after a ship (Plan 9)', () => {
  it('is shipped, and stays shipped whatever the files say', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: true, verdict: gate('PASS', 'qa'), shipped: true })).toBe('shipped');
    expect(deriveStage({ implemented: false, shipped: true })).toBe('shipped');
    expect(deriveStage({ design: gate('PASS'), implemented: true, verdict: gate('FAIL', 'qa'), shipped: true })).toBe('shipped');
  });
});

describe('deriveStage when notes are newer than a passing verdict (Plan 9)', () => {
  // A merge resolved at Review is Engineer working after QA judged; the old
  // PASS judged an older tree.
  it('sends the ticket back to QA', () => {
    const verdict = { verdict: 'PASS' as const, by: 'qa' as const, at: '2026-09-05T10:00:00.000Z' };
    expect(deriveStage({ design: gate('PASS'), implemented: true, implementedAt: '2026-09-05T11:00:00.000Z', verdict })).toBe('qa');
    expect(deriveStage({ design: gate('PASS'), implemented: true, implementedAt: '2026-09-05T09:00:00.000Z', verdict })).toBe('review');
  });
});

