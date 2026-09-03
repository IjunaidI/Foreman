import { describe, it, expect } from 'vitest';
import { verdictFromResults, worseOf } from './verdictDecision';
import type { Criterion, CriterionResult } from '../../shared/ticketSchema';

const ac = (id: string, text = `does ${id}`): Criterion =>
  ({ id, text, status: 'not_verified' });

const result = (
  id: string,
  status: CriterionResult['status'],
  evidence = 'ran the suite'
): CriterionResult => ({ id, status, evidence });

describe('verdictFromResults', () => {
  it('passes when every criterion is verified with evidence', () => {
    expect(verdictFromResults(
      [ac('AC-1'), ac('AC-2')],
      [result('AC-1', 'verified'), result('AC-2', 'verified')]
    )).toBe('PASS');
  });

  it('fails on any failed criterion, whatever else passed', () => {
    expect(verdictFromResults(
      [ac('AC-1'), ac('AC-2')],
      [result('AC-1', 'verified'), result('AC-2', 'failed')]
    )).toBe('FAIL');
  });

  // Constraint 6, made real: silence about a criterion is not a pass.
  it('is NOT_VERIFIED when a criterion has no result at all', () => {
    expect(verdictFromResults(
      [ac('AC-1'), ac('AC-2')],
      [result('AC-1', 'verified')]
    )).toBe('NOT_VERIFIED');
  });

  it('is NOT_VERIFIED when a result claims verified with no evidence', () => {
    expect(verdictFromResults([ac('AC-1')], [result('AC-1', 'verified', '   ')]))
      .toBe('NOT_VERIFIED');
  });

  it('prefers FAIL over NOT_VERIFIED when both are present', () => {
    expect(verdictFromResults(
      [ac('AC-1'), ac('AC-2')],
      [result('AC-1', 'failed')]
    )).toBe('FAIL');
  });

  it('is NOT_VERIFIED when there are no criteria to test', () => {
    expect(verdictFromResults([], [])).toBe('NOT_VERIFIED');
  });

  it('ignores a result for a criterion that does not exist', () => {
    expect(verdictFromResults(
      [ac('AC-1')],
      [result('AC-1', 'verified'), result('AC-9', 'failed')]
    )).toBe('PASS');
  });
});

describe('worseOf', () => {
  it('keeps the worse of two verdicts', () => {
    expect(worseOf('PASS', 'FAIL')).toBe('FAIL');
    expect(worseOf('FAIL', 'PASS')).toBe('FAIL');
    expect(worseOf('PASS', 'NOT_VERIFIED')).toBe('NOT_VERIFIED');
    expect(worseOf('CONCERNS', 'PASS')).toBe('CONCERNS');
    expect(worseOf('NOT_VERIFIED', 'CONCERNS')).toBe('NOT_VERIFIED');
  });

  it('is stable when both are the same', () => {
    expect(worseOf('PASS', 'PASS')).toBe('PASS');
  });
});
