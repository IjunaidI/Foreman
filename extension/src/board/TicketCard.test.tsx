import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TicketCard } from './TicketCard';
import { criterionHash } from '../store/hash';
import type { TicketRecord } from '../store/ticketSchema';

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
