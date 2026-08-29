import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TicketCard } from './TicketCard';
import type { Ticket } from './types';

function ticket(over: Partial<Ticket> = {}): Ticket {
  return {
    id: 'FM-001',
    title: 'Add session export',
    stage: 'qa',
    chips: [],
    updatedAt: '2026-08-29T00:00:00.000Z',
    ...over,
  };
}

describe('TicketCard', () => {
  it('shows the ticket id and title', () => {
    render(<TicketCard ticket={ticket()} onOpen={() => {}} />);
    expect(screen.getByText('FM-001')).toBeInTheDocument();
    expect(screen.getByText('Add session export')).toBeInTheDocument();
  });

  it('labels a requirements chip', () => {
    const t = ticket({ chips: [{ kind: 'requirements', path: 'req.md' }] });
    render(<TicketCard ticket={t} onOpen={() => {}} />);
    expect(screen.getByText('REQ')).toBeInTheDocument();
  });

  it('shows a retry chip as attempt over limit', () => {
    const t = ticket({ chips: [{ kind: 'retry', attempt: 2, limit: 3 }] });
    render(<TicketCard ticket={t} onOpen={() => {}} />);
    expect(screen.getByText('RETRY 2/3')).toBeInTheDocument();
  });

  it('marks an exhausted ticket so a halt is visible on the board', () => {
    const t = ticket({ chips: [{ kind: 'retry', attempt: 3, limit: 3 }] });
    render(<TicketCard ticket={t} onOpen={() => {}} />);
    expect(screen.getByTestId('ticket-FM-001')).toHaveAttribute('data-exhausted', 'true');
  });

  it('stamps the gate verdict when one is recorded', () => {
    const t = ticket({
      chips: [{ kind: 'gate', gate: 'verdict', verdict: 'PASS' }],
    });
    render(<TicketCard ticket={t} onOpen={() => {}} />);
    const stamp = screen.getByTestId('stamp-PASS');
    expect(stamp).toHaveTextContent('PASS');
  });

  it('renders NOT_VERIFIED as readable words, never as a silent pass', () => {
    const t = ticket({
      chips: [{ kind: 'gate', gate: 'verdict', verdict: 'NOT_VERIFIED' }],
    });
    render(<TicketCard ticket={t} onOpen={() => {}} />);
    expect(screen.getByTestId('stamp-NOT_VERIFIED')).toHaveTextContent('NOT VERIFIED');
  });

  it('opens the ticket on click', async () => {
    const onOpen = vi.fn();
    render(<TicketCard ticket={ticket()} onOpen={onOpen} />);
    await userEvent.click(screen.getByTestId('ticket-FM-001'));
    expect(onOpen).toHaveBeenCalledWith('FM-001');
  });

  it('opens the ticket from the keyboard', async () => {
    const onOpen = vi.fn();
    render(<TicketCard ticket={ticket()} onOpen={onOpen} />);
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(onOpen).toHaveBeenCalledWith('FM-001');
  });
});
