import { describe, it, expect } from 'vitest';
import { liveLine, statusLine, needsYou, count, since, STAMP_WORD } from './words';
import type { TicketRecord } from '../../shared/ticketSchema';

const NOW = Date.parse('2026-09-06T12:00:00.000Z');
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();

function rec(over: Partial<TicketRecord['ticket']> = {}, extra: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-001', title: 'Add a footer', stage: 'intake',
      created: ago(600), updated: ago(600), gates: {}, retry: { attempt: 0, limit: 3 }, ...over,
    },
    summary: 'Add a footer.', requirements: null, implNotes: null, testReport: null, ...extra,
  };
}
const req = (over: Partial<NonNullable<TicketRecord['requirements']>> = {}) => ({
  completeness: 'complete' as const, criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' as const }], questions: [], assumptions: [], effort: 'small' as const, ...over,
});
const passed = { design: { verdict: 'PASS' as const, at: ago(300), by: 'auto' as const } };

describe('liveLine (Plan 10)', () => {
  it('names who is working and for how long', () => {
    expect(liveLine(rec({ stage: 'dev', gates: passed, run: { role: 'engineer', started_at: ago(180) } }), NOW))
      .toEqual({ text: 'the builder · 3 min', tone: 'live' });
    expect(liveLine(rec({ run: { role: 'ba', started_at: ago(4) } }), NOW)).toEqual({ text: 'the planner · 4 s', tone: 'live' });
  });

  it('says a fix is under way with the try', () => {
    expect(liveLine(rec({ stage: 'dev', gates: passed, retry: { attempt: 1, limit: 3 }, run: { role: 'engineer', started_at: ago(60) } }), NOW)?.text)
      .toBe('fixing · try 2 of 3 · the builder · 1 min');
  });

  it('says what needs you', () => {
    const q = { id: 'Q-1', asked_by: 'ba', asked_at: '', text: '?', answer: null, answered_at: null };
    expect(liveLine(rec({ stage: 'ba' }, { requirements: req({ completeness: 'partial', questions: [q, { ...q, id: 'Q-2' }] }) }), NOW))
      .toEqual({ text: 'needs you · 2 questions', tone: 'needs-you' });
    expect(liveLine(rec({ stage: 'ba' }, { requirements: req({ completeness: 'blocked', reason: 'No idea.' }) }), NOW)?.text)
      .toBe('needs you · say what this is for');
    expect(liveLine(rec({ stage: 'qa', gates: passed, retry: { attempt: 3, limit: 3 } }, { requirements: req(), implNotes: { covers: ['AC-1'] } }), NOW)?.text)
      .toBe('needs you · failed 3 tries');
  });

  it('says a role stopped without a result', () => {
    const r = rec({ stage: 'ba', updated: ago(100), runs: [{ role: 'ba', started_at: ago(200), ended_at: ago(50) }] });
    expect(liveLine(r, NOW)).toEqual({ text: 'The planner stopped without a result', tone: 'stalled' });
  });

  it('says ready, shipped, and shipping', () => {
    const review = rec({ stage: 'review', gates: { ...passed, verdict: { verdict: 'PASS', at: ago(10), by: 'qa' } } }, { requirements: req({ criteria: [] }) });
    expect(liveLine(review, NOW)).toEqual({ text: 'ready', tone: 'quiet' });
    expect(liveLine(rec({ stage: 'review', gates: passed }, { requirements: req() }), NOW)?.text).toBe('ready · not everything was checked');
    expect(liveLine(rec({ stage: 'shipped', shipped: { at: ago(1), commit: 'abcdef1234', onto: 'main', pushed: 'pushed' } }), NOW)).toEqual({ text: 'shipped abcdef1', tone: 'done' });
    expect(liveLine(rec({ stage: 'shipped', shipped: { at: ago(1), commit: 'abcdef1234', onto: 'main', pushed: 'no-remote' } }), NOW)?.text).toBe('shipped abcdef1 · not pushed');
    expect(liveLine(rec({ stage: 'review', ship: { started_at: ago(1) } }), NOW)).toEqual({ text: 'shipping', tone: 'live' });
  });

  it('says who is next while nothing runs', () => {
    expect(liveLine(rec(), NOW)?.text).toBe('waiting for the planner');
    expect(liveLine(rec({ stage: 'dev', gates: passed }, { requirements: req() }), NOW)?.text).toBe('waiting for the builder');
    expect(liveLine(rec({ stage: 'qa', gates: passed }, { requirements: req(), implNotes: { covers: ['AC-1'] } }), NOW)?.text).toBe('waiting for the checker');
  });

  it('never names a file, a role id, or a stage id', () => {
    const q = { id: 'Q-1', asked_by: 'ba', asked_at: '', text: '?', answer: null, answered_at: null };
    const all = [
      rec(), rec({ run: { role: 'ba', started_at: ago(4) } }),
      rec({ stage: 'ba' }, { requirements: req({ completeness: 'partial', questions: [q] }) }),
      rec({ stage: 'dev', gates: passed, run: { role: 'engineer', started_at: ago(180) } }),
      rec({ stage: 'qa', gates: passed, run: { role: 'qa', started_at: ago(180) } }),
      rec({ stage: 'shipped', shipped: { at: ago(1), commit: 'abc', onto: 'main', pushed: 'pushed' } }),
    ];
    for (const r of all) {
      const text = liveLine(r, NOW)?.text ?? '';
      expect(text).not.toMatch(/\b(BA|QA|Dev|Engineer|REQ|NOTES|\.md)\b/);
    }
  });
});

describe('statusLine (Plan 10)', () => {
  it('reads as one sentence: the stage, the line, the size of the job', () => {
    expect(statusLine(rec({ stage: 'dev', gates: passed, run: { role: 'engineer', started_at: ago(180) } }, { requirements: req({ effort: 'standard' }) }), NOW))
      .toEqual({ text: 'Building · the builder · 3 min · a standard job', tone: 'live' });
    expect(statusLine(rec({ stage: 'ba' }, { requirements: req({ completeness: 'partial', effort: 'full', effort_declared: 'standard' }) }), NOW).text)
      .toBe('Planning · needs you · the plan is incomplete · a big job (the planner said a standard job)');
  });

  it('does not say ready twice', () => {
    const review = rec({ stage: 'review', gates: { ...passed, verdict: { verdict: 'PASS', at: ago(10), by: 'qa' } } }, { requirements: req({ criteria: [] }) });
    expect(statusLine(review, NOW).text).toBe('Ready · a small job');
    expect(statusLine(rec({ stage: 'review', gates: passed }, { requirements: req() }), NOW).text).toBe('Ready · not everything was checked · a small job');
  });

  it('says where a shipped ticket went', () => {
    expect(statusLine(rec({ stage: 'shipped', shipped: { at: ago(1), commit: 'abcdef1234', onto: 'master', pushed: 'pushed' } }), NOW))
      .toEqual({ text: 'Shipped as abcdef1 onto master · pushed', tone: 'done' });
  });
});

describe('needsYou, count, since, the stamp words', () => {
  it('is null while a role works, and ship at Ready', () => {
    expect(needsYou(rec({ run: { role: 'ba', started_at: ago(4) } }))).toBeNull();
    expect(needsYou(rec({ stage: 'review', gates: { ...passed, verdict: { verdict: 'PASS', at: ago(10), by: 'qa' } } }, { requirements: req() }))).toEqual({ kind: 'ship' });
    expect(needsYou(rec({ stage: 'review', gates: { ...passed, verdict: { verdict: 'CONCERNS', at: ago(10), by: 'qa' } } }, { requirements: req() }))).toEqual({ kind: 'concerns' });
  });

  it('phrases counts and ages', () => {
    expect(count(1, 'question')).toBe('1 question');
    expect(count(2, 'try', 'tries')).toBe('2 tries');
    expect(since(ago(59), NOW)).toBe('59 s');
    expect(since(ago(3600), NOW)).toBe('1 h');
    expect(since('', NOW)).toBe('');
  });

  it('stamps NOT CHECKED, never NOT_VERIFIED', () => {
    expect(STAMP_WORD.NOT_VERIFIED).toBe('NOT CHECKED');
    for (const w of Object.values(STAMP_WORD)) expect(w).not.toContain('_');
  });
});
