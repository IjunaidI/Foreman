import { describe, it, expect } from 'vitest';
import { gateDecision, HOLD_MESSAGES } from './gateDecision';
import type { RequirementsFile, Question, Criterion } from './ticketSchema';

function req(over: Partial<RequirementsFile> = {}): RequirementsFile {
  return {
    completeness: 'complete',
    criteria: [{ id: 'AC-1', text: 'it works', status: 'not_verified' }] as Criterion[],
    questions: [],
    ...over,
  };
}

function question(over: Partial<Question> = {}): Question {
  return {
    id: 'Q-1',
    asked_by: 'ba',
    asked_at: '2026-08-30T09:00:00.000Z',
    text: 'which one?',
    answer: 'this one',
    answered_at: '2026-08-30T09:05:00.000Z',
    ...over,
  };
}

describe('gateDecision', () => {
  it('advances when BA asserted completeness with criteria and no open questions', () => {
    expect(gateDecision(req())).toEqual({ kind: 'advance' });
  });

  it('advances when every question has been answered', () => {
    expect(gateDecision(req({ questions: [question(), question({ id: 'Q-2' })] })))
      .toEqual({ kind: 'advance' });
  });

  it('holds when requirements do not exist yet', () => {
    expect(gateDecision(null)).toEqual({ kind: 'hold', reason: 'no_requirements' });
  });

  it('holds when requirements could not be parsed', () => {
    expect(gateDecision('unparseable')).toEqual({ kind: 'hold', reason: 'unparseable' });
  });

  it('holds when there are no criteria', () => {
    expect(gateDecision(req({ criteria: [] }))).toEqual({ kind: 'hold', reason: 'no_criteria' });
  });

  it('holds when BA did not assert completeness', () => {
    expect(gateDecision(req({ completeness: 'needs_input' })))
      .toEqual({ kind: 'hold', reason: 'not_complete' });
  });

  it('holds when any question is unanswered', () => {
    const questions = [question(), question({ id: 'Q-2', answer: null, answered_at: null })];
    expect(gateDecision(req({ questions })))
      .toEqual({ kind: 'hold', reason: 'unanswered_questions' });
  });

  it('holds on a missing completeness field — silence never advances a ticket', () => {
    const bare = { criteria: req().criteria, questions: [] } as unknown as RequirementsFile;
    expect(gateDecision(bare)).toEqual({ kind: 'hold', reason: 'not_complete' });
  });

  it('holds when criteria is missing entirely rather than empty', () => {
    const bare = { completeness: 'complete', questions: [] } as unknown as RequirementsFile;
    expect(gateDecision(bare)).toEqual({ kind: 'hold', reason: 'no_criteria' });
  });

  it('has a human-readable message for every hold reason', () => {
    const reasons = [
      'no_requirements', 'unparseable', 'no_criteria', 'not_complete', 'unanswered_questions',
    ] as const;
    for (const r of reasons) {
      expect(HOLD_MESSAGES[r]).toBeTruthy();
    }
  });
});
