import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TicketCard } from './TicketCard';
import { criterionHash } from '../../main/store/hash';
import type { TicketRecord } from '../../shared/ticketSchema';

function rec(over: Partial<TicketRecord['ticket']> = {}, extra: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-001', title: 'Add session export', stage: 'qa',
      created: '', updated: '', gates: {}, retry: { attempt: 0, limit: 3 }, ...over,
    },
    summary: '', requirements: null, implNotes: null, testReport: null, ...extra,
  };
}

describe('TicketCard', () => {
  it('shows the ticket id and title', () => {
    render(<TicketCard record={rec()} onOpen={() => {}} />);
    expect(screen.getByText('FM-001')).toBeInTheDocument();
    expect(screen.getByText('Add session export')).toBeInTheDocument();
  });

  it('shows a requirements chip once requirements exist', () => {
    const r = rec({}, { requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    expect(screen.getByText('REQ')).toBeInTheDocument();
  });

  it('shows the effort as a chip once requirements exist', () => {
    const r = rec({}, { requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [], effort: 'small' } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    const chip = screen.getByText('SMALL');
    expect(chip).toHaveAttribute('data-kind', 'effort');
  });

  it('shows standard when the file carries no effort — the read default', () => {
    const r = rec({}, { requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    expect(screen.getByText('STANDARD')).toBeInTheDocument();
  });

  it('shows no effort chip before BA has run', () => {
    render(<TicketCard record={rec()} onOpen={() => {}} />);
    expect(screen.queryByText('SMALL')).toBeNull();
    expect(screen.queryByText('STANDARD')).toBeNull();
    expect(screen.queryByText('FULL')).toBeNull();
  });

  it('shows a retry chip as attempt over limit', () => {
    render(<TicketCard record={rec({ retry: { attempt: 2, limit: 3 } })} onOpen={() => {}} />);
    expect(screen.getByText('RETRY 2/3')).toBeInTheDocument();
  });

  it('marks an exhausted ticket so a halt is visible on the board', () => {
    render(<TicketCard record={rec({ retry: { attempt: 3, limit: 3 } })} onOpen={() => {}} />);
    expect(screen.getByTestId('ticket-FM-001')).toHaveAttribute('data-exhausted', 'true');
  });

  it('stamps the gate verdict when one is recorded', () => {
    const r = rec({ gates: { verdict: { verdict: 'PASS', at: '', by: 'qa' } } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    expect(screen.getByTestId('stamp-PASS')).toHaveTextContent('PASS');
  });

  it('renders NOT_VERIFIED as readable words, never as a silent pass', () => {
    const r = rec({ gates: { verdict: { verdict: 'NOT_VERIFIED', at: '', by: 'qa' } } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    expect(screen.getByTestId('stamp-NOT_VERIFIED')).toHaveTextContent('NOT VERIFIED');
  });

  it('flags a criterion whose text changed after it was verified', () => {
    const r = rec({}, {
      requirements: {
        completeness: 'complete',
        criteria: [{
          id: 'AC-1', text: 'rewritten since', status: 'verified',
          verified_text_hash: criterionHash('the original'),
        }],
        questions: [],
        assumptions: [],
      },
    });
    render(<TicketCard record={r} onOpen={() => {}} />);
    expect(screen.getByText('UNVERIFIED')).toBeInTheDocument();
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

describe('the chips for the back half of the pipeline', () => {
  // ChipTag has rendered NOTES and TESTS since Plan 2; nothing produced them
  // until impl-notes.md and test-report.md existed.
  it('shows a notes chip once the Engineer has written notes', () => {
    render(<TicketCard record={rec({}, { implNotes: { covers: ['AC-1'] } })} onOpen={() => {}} />);
    expect(screen.getByText('NOTES')).toBeInTheDocument();
  });

  it('shows a tests chip once QA has reported', () => {
    const r = rec({}, {
      implNotes: { covers: ['AC-1'] },
      testReport: { verdict: 'PASS', results: [] },
    });
    render(<TicketCard record={r} onOpen={() => {}} />);
    expect(screen.getByText('TESTS')).toBeInTheDocument();
  });

  it('shows neither before those files exist', () => {
    render(<TicketCard record={rec()} onOpen={() => {}} />);
    expect(screen.queryByText('NOTES')).toBeNull();
    expect(screen.queryByText('TESTS')).toBeNull();
  });
});

describe('a card with a session on it', () => {
  it('says which role is working and for how long', () => {
    const started = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const r = rec({ run: { role: 'engineer', started_at: started } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    expect(card).toHaveAttribute('data-running', 'true');
    expect(card).toHaveTextContent('Engineer working · 2m');
  });

  it('says when a role stopped without leaving a result', () => {
    const r = rec({
      stage: 'dev',
      updated: '2026-09-02T09:00:00.000Z',
      gates: { design: { verdict: 'PASS', at: '', by: 'auto' } },
      runs: [{ role: 'engineer', started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' }],
    }, { requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    expect(card).toHaveAttribute('data-stalled', 'true');
    expect(card).toHaveTextContent('Engineer stopped without a result');
  });

  it('shows neither line on a quiet ticket', () => {
    render(<TicketCard record={rec()} onOpen={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    expect(card).toHaveAttribute('data-running', 'false');
    expect(card).toHaveAttribute('data-stalled', 'false');
  });
});

describe('TicketCard and the branch (Plan 8b)', () => {
  const notes = { covers: ['AC-1'] };

  it('shows the branch the store gave the ticket, as written', () => {
    render(<TicketCard record={rec({ branch: 'foreman/FM-001', worktree: '/x/.foreman-worktrees/app/FM-001' }, { implNotes: notes })} onOpen={() => {}} />);
    const chip = screen.getByText('foreman/FM-001');
    expect(chip).toHaveAttribute('data-kind', 'branch');
    expect(screen.queryByText('NO BRANCH')).not.toBeInTheDocument();
  });

  it('says NO BRANCH once building happened without one', () => {
    render(<TicketCard record={rec({}, { implNotes: notes })} onOpen={() => {}} />);
    expect(screen.getByText('NO BRANCH')).toHaveAttribute('data-kind', 'no-branch');
  });

  it('says nothing about a branch before building', () => {
    render(<TicketCard record={rec({ stage: 'ba' })} onOpen={() => {}} />);
    expect(screen.queryByText('NO BRANCH')).not.toBeInTheDocument();
    expect(screen.queryByText(/foreman\//)).not.toBeInTheDocument();
  });
});

describe('TicketCard once shipped (Plan 9)', () => {
  const shipped = (pushed: 'pushed' | 'no-remote') => rec(
    { stage: 'shipped', shipped: { at: '', commit: 'c0ffee', onto: 'main', pushed } },
    { implNotes: { covers: ['AC-1'] } }
  );

  it('shows SHIPPED, and no branch chips', () => {
    render(<TicketCard record={shipped('pushed')} onOpen={() => {}} />);
    expect(screen.getByText('SHIPPED')).toHaveAttribute('data-kind', 'shipped');
    expect(screen.queryByText('NO BRANCH')).not.toBeInTheDocument();
  });

  it('says when it did not reach a remote', () => {
    render(<TicketCard record={shipped('no-remote')} onOpen={() => {}} />);
    expect(screen.getByText('SHIPPED · NOT PUSHED')).toBeInTheDocument();
  });

  it('says Shipping… while a ship is in flight', () => {
    render(<TicketCard record={rec({ stage: 'review', ship: { started_at: '' } })} onOpen={() => {}} />);
    expect(screen.getByText('Shipping…')).toBeInTheDocument();
  });
});
