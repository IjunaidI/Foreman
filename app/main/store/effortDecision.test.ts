import { describe, it, expect } from 'vitest';
import { EFFORT_CAPS, EFFORTS, fitsEffort, isEffort, resolveEffort } from './effortDecision';

const counts = (criteria: number, assumptions = 0, questions = 0) => ({ criteria, assumptions, questions });

describe('EFFORT_CAPS', () => {
  // The numbers are the spec's. A change here is a product decision, not a refactor.
  it('caps small at 3 criteria, 2 assumptions, no open question', () => {
    expect(EFFORT_CAPS.small).toEqual({ criteria: 3, assumptions: 2, questions: 0 });
  });
  it('caps standard at 8 criteria and 5 assumptions', () => {
    expect(EFFORT_CAPS.standard.criteria).toBe(8);
    expect(EFFORT_CAPS.standard.assumptions).toBe(5);
    expect(EFFORT_CAPS.standard.questions).toBe(Infinity);
  });
  it('leaves full uncapped', () => {
    expect(EFFORT_CAPS.full).toEqual({ criteria: Infinity, assumptions: Infinity, questions: Infinity });
  });
  it('orders the efforts from smallest to largest', () => {
    expect(EFFORTS).toEqual(['small', 'standard', 'full']);
  });
});

describe('isEffort', () => {
  it('accepts exactly the three values', () => {
    expect(isEffort('small')).toBe(true);
    expect(isEffort('standard')).toBe(true);
    expect(isEffort('full')).toBe(true);
    expect(isEffort('medium')).toBe(false);
    expect(isEffort('')).toBe(false);
    expect(isEffort(undefined)).toBe(false);
    expect(isEffort(3)).toBe(false);
  });
});

describe('fitsEffort', () => {
  it('fits small at the caps exactly', () => {
    expect(fitsEffort('small', counts(3, 2, 0))).toBe(true);
  });
  it('does not fit small one over any cap', () => {
    expect(fitsEffort('small', counts(4, 2, 0))).toBe(false);
    expect(fitsEffort('small', counts(3, 3, 0))).toBe(false);
    expect(fitsEffort('small', counts(3, 2, 1))).toBe(false);
  });
  it('fits full with anything', () => {
    expect(fitsEffort('full', counts(200, 200, 200))).toBe(true);
  });
});

describe('resolveEffort', () => {
  it('reads an absent declaration as standard', () => {
    expect(resolveEffort(undefined, counts(1))).toEqual({ effort: 'standard' });
  });

  it('reads an unrecognised declaration as standard', () => {
    expect(resolveEffort('medium', counts(1))).toEqual({ effort: 'standard' });
  });

  it('keeps small when the counts fit', () => {
    expect(resolveEffort('small', counts(3, 2, 0))).toEqual({ effort: 'small' });
  });

  it('raises small to standard when the criteria do not fit, and says so', () => {
    expect(resolveEffort('small', counts(4))).toEqual({ effort: 'standard', declared: 'small' });
  });

  it('raises small to standard on a single open question', () => {
    // A question means the intent was not readable, and that is never a small job.
    expect(resolveEffort('small', counts(1, 0, 1))).toEqual({ effort: 'standard', declared: 'small' });
  });

  it('raises standard to full past its cap', () => {
    expect(resolveEffort('standard', counts(9))).toEqual({ effort: 'full', declared: 'standard' });
    expect(resolveEffort('standard', counts(2, 6))).toEqual({ effort: 'full', declared: 'standard' });
  });

  it('raises small straight to full when standard does not fit either', () => {
    expect(resolveEffort('small', counts(12))).toEqual({ effort: 'full', declared: 'small' });
  });

  it('never lowers: full with one criterion stays full', () => {
    // Over-declaring is a judgement; under-declaring is a mismatch.
    expect(resolveEffort('full', counts(1))).toEqual({ effort: 'full' });
  });

  it('never lowers an unrecognised declaration below standard', () => {
    expect(resolveEffort('tiny', counts(0))).toEqual({ effort: 'standard' });
  });
});
