import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TicketCard } from './TicketCard';
import { criterionHash } from '../../main/store/hash';
import type { TicketRecord } from '../../shared/ticketSchema';

const NOW = Date.parse('2026-09-06T12:00:00.000Z');
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();

function rec(over: Partial<TicketRecord['ticket']> = {}, extra: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-001', title: 'Add session export', stage: 'qa',
      created: '', updated: '', gates: { design: { verdict: 'PASS', at: '', by: 'auto' } }, retry: { attempt: 0, limit: 3 }, ...over,
    },
    summary: '', requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] }, implNotes: { covers: ['AC-1'] }, testReport: null, ...extra,
  };
}
const card = (r: TicketRecord) => { render(<TicketCard record={r} onOpen={() => {}} nowMs={NOW} />); return screen.getByTestId('ticket-FM-001'); };

describe('TicketCard', () => {
  it('shows the ticket id and title', () => {
    card(rec());
    expect(screen.getByText('FM-001')).toBeInTheDocument();
    expect(screen.getByText('Add session export')).toBeInTheDocument();
  });

  it('carries one live line and no chip that names a file (Plan 10)', () => {
    const c = card(rec());
    expect(screen.getByTestId('live-line')).toHaveTextContent('waiting for the checker');
    expect(c.textContent).not.toMatch(/\b(REQ|NOTES|TESTS|STANDARD|QA)\b/);
  });

  it('marks an exhausted ticket so a halt is visible on the board', () => {
    const c = card(rec({ retry: { attempt: 3, limit: 3 } }));
    expect(c).toHaveAttribute('data-exhausted', 'true');
    expect(screen.getByTestId('live-line')).toHaveTextContent('needs you · failed 3 tries');
    expect(c).toHaveAttribute('data-tone', 'needs-you');
  });

  it('stamps the verdict when one is recorded', () => {
    card(rec({ gates: { verdict: { verdict: 'PASS', at: '', by: 'qa' } } }));
    expect(screen.getByTestId('stamp-PASS')).toHaveTextContent('PASS');
  });

  it('stamps NOT CHECKED as words, never as a silent pass and never as an identifier', () => {
    card(rec({ gates: { verdict: { verdict: 'NOT_VERIFIED', at: '', by: 'qa' } } }));
    expect(screen.getByTestId('stamp-NOT_VERIFIED')).toHaveTextContent('NOT CHECKED');
    expect(document.body.textContent).not.toContain('NOT_VERIFIED');
  });

  it('says at Ready when a criterion changed after it was checked', () => {
    card(rec({ stage: 'review', gates: { design: { verdict: 'PASS', at: '', by: 'auto' }, verdict: { verdict: 'PASS', at: '', by: 'qa' } } }, {
      requirements: {
        completeness: 'complete',
        criteria: [{ id: 'AC-1', text: 'rewritten since', status: 'verified', verified_text_hash: criterionHash('the original') }],
        questions: [], assumptions: [],
      },
    }));
    expect(screen.getByTestId('live-line')).toHaveTextContent('ready · not everything was checked');
  });

  it('opens the ticket on click', async () => {
    const onOpen = vi.fn();
    render(<TicketCard record={rec()} onOpen={onOpen} />);
    await userEvent.click(screen.getByTestId('ticket-FM-001'));
    expect(onOpen).toHaveBeenCalledWith('FM-001');
  });

  it('opens the ticket from the keyboard', async () => {
    const onOpen = vi.fn();
    render(<TicketCard record={rec()} onOpen={onOpen} />);
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledWith('FM-001');
  });
});

describe('a card with a session on it', () => {
  it('says who is working and for how long', () => {
    const c = card(rec({ stage: 'dev', run: { role: 'engineer', started_at: ago(120) } }));
    expect(c).toHaveAttribute('data-running', 'true');
    expect(c).toHaveAttribute('data-tone', 'live');
    expect(screen.getByTestId('live-line')).toHaveTextContent('the builder · 2 min');
  });

  it('says a fix is under way, with the try', () => {
    card(rec({ stage: 'dev', retry: { attempt: 1, limit: 3 }, run: { role: 'engineer', started_at: ago(30) } }));
    expect(screen.getByTestId('live-line')).toHaveTextContent('fixing · try 2 of 3 · the builder · 30 s');
  });

  it('says when a role stopped without leaving a result', () => {
    const c = card(rec({
      stage: 'dev', updated: '2026-09-02T09:00:00.000Z',
      runs: [{ role: 'engineer', started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' }],
    }, { implNotes: null }));
    expect(c).toHaveAttribute('data-stalled', 'true');
    expect(screen.getByTestId('live-line')).toHaveTextContent('The builder stopped without a result');
  });

  it('says what needs you', () => {
    const q = { id: 'Q-1', asked_by: 'ba', asked_at: '', text: '?', answer: null, answered_at: null };
    const c = card(rec({ stage: 'ba', gates: {} }, { requirements: { completeness: 'partial', criteria: [], questions: [q, { ...q, id: 'Q-2' }], assumptions: [] }, implNotes: null }));
    expect(screen.getByTestId('live-line')).toHaveTextContent('needs you · 2 questions');
    expect(c).toHaveAttribute('data-tone', 'needs-you');
  });
});

describe('TicketCard and the branch (Plan 8b, quiet since Plan 10)', () => {
  it('never shows the branch on the card: the ticket says where the work is', () => {
    const c = card(rec({ branch: 'foreman/FM-001', worktree: '/x/.foreman-worktrees/app/FM-001' }));
    expect(c.textContent).not.toContain('foreman/');
    expect(c.textContent).not.toContain('NO BRANCH');
  });
});

describe('TicketCard once shipped (Plan 9)', () => {
  const shipped = (pushed: 'pushed' | 'no-remote') => rec({ stage: 'shipped', shipped: { at: '', commit: 'c0ffee1234', onto: 'main', pushed } });

  it('says shipped, with the commit', () => {
    const c = card(shipped('pushed'));
    expect(screen.getByTestId('live-line')).toHaveTextContent('shipped c0ffee1');
    expect(c).toHaveAttribute('data-tone', 'done');
  });

  it('says when it did not reach a remote', () => {
    card(shipped('no-remote'));
    expect(screen.getByTestId('live-line')).toHaveTextContent('shipped c0ffee1 · not pushed');
  });

  it('says shipping while a ship is in flight', () => {
    card(rec({ stage: 'review', ship: { started_at: '' } }));
    expect(screen.getByTestId('live-line')).toHaveTextContent('shipping');
  });
});
