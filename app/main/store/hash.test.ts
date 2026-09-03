import { describe, it, expect } from 'vitest';
import { criterionHash, effectiveStatus } from './hash';
import type { Criterion } from '../../shared/ticketSchema';

function crit(over: Partial<Criterion> = {}): Criterion {
  return { id: 'AC-1', text: 'the original text', status: 'verified', ...over };
}

describe('criterionHash', () => {
  it('is stable for the same text', () => {
    expect(criterionHash('abc')).toBe(criterionHash('abc'));
  });

  it('differs for different text', () => {
    expect(criterionHash('abc')).not.toBe(criterionHash('abd'));
  });

  it('is six hex characters', () => {
    expect(criterionHash('anything at all')).toMatch(/^[0-9a-f]{6}$/);
  });
});

describe('effectiveStatus', () => {
  it('keeps verified when the hash still matches the text', () => {
    const c = crit({ verified_text_hash: criterionHash('the original text') });
    expect(effectiveStatus(c)).toBe('verified');
  });

  it('downgrades to not_verified when the text changed after verification', () => {
    const c = crit({ text: 'rewritten text', verified_text_hash: criterionHash('the original text') });
    expect(effectiveStatus(c)).toBe('not_verified');
  });

  it('downgrades to not_verified when no hash was recorded', () => {
    expect(effectiveStatus(crit({ verified_text_hash: undefined }))).toBe('not_verified');
  });

  it('leaves a failed criterion failed when the hash matches', () => {
    const c = crit({ status: 'failed', verified_text_hash: criterionHash('the original text') });
    expect(effectiveStatus(c)).toBe('failed');
  });

  it('never upgrades not_verified', () => {
    const c = crit({ status: 'not_verified', verified_text_hash: criterionHash('the original text') });
    expect(effectiveStatus(c)).toBe('not_verified');
  });
});
