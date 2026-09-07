import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BoardPanel } from './BoardPanel';
import { setForemanBridge } from './foremanClient';
import { fakeBridge } from './testBridge';
import type { TicketRecord } from '../../shared/ticketSchema';


function rec(over: Partial<TicketRecord['ticket']> = {}, extra: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-001', title: 'Add session export', stage: 'dev',
      created: '', updated: '', gates: {}, retry: { attempt: 0, limit: 3 }, ...over,
    },
    summary: '', requirements: null, implNotes: null, testReport: null, ...extra,
  };
}

describe('BoardPanel', () => {
  it('renders the five columns in pipeline order, in plain words (Plan 10)', () => {
    render(<BoardPanel projectName="project" tickets={[rec()]} error={null} onRetry={() => {}} />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent))
      .toEqual(['Requests', 'Planning', 'Building', 'Checking', 'Ready']);
  });

  it('places a ticket in its own stage column', () => {
    render(<BoardPanel projectName="project" tickets={[rec()]} error={null} onRetry={() => {}} />);
    expect(screen.getByTestId('column-dev')).toHaveTextContent('Add session export');
  });

  it('marks an auto-advanced gate so it is not mistaken for one you approved', () => {
    const t = rec({ gates: { design: { verdict: 'PASS', at: '', by: 'auto' } } });
    render(<BoardPanel projectName="project" tickets={[t]} error={null} onRetry={() => {}} />);
    expect(screen.getByTestId('ticket-FM-001')).toHaveAttribute('data-gate-by', 'auto');
  });

  it('shows a malformed ticket with its file and reason rather than dropping it', () => {
    const t = rec({}, { malformed: { file: '.foreman/FM-001/ticket.md', reason: 'Invalid YAML: bad indent' } });
    render(<BoardPanel projectName="project" tickets={[t]} error={null} onRetry={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    expect(card).toHaveTextContent('.foreman/FM-001/ticket.md');
    expect(card).toHaveTextContent('Invalid YAML: bad indent');
  });

  it('shows a store banner with a working retry instead of an empty board', async () => {
    const onRetry = vi.fn();
    render(<BoardPanel projectName="project" tickets={[]} error="The Foreman store is not running." onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The Foreman store is not running.');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('scopes everything under foreman-root so no host chrome is touched', () => {
    const { container } = render(<BoardPanel projectName="project" tickets={[]} error={null} onRetry={() => {}} />);
    expect(container.firstElementChild).toHaveClass('foreman-root');
  });

  it('opens the clicked ticket in a modal', async () => {
    setForemanBridge(fakeBridge(async () => rec({ title: 'Add session export' })).bridge);
    render(<BoardPanel projectName="project" tickets={[rec()]} error={null} onRetry={() => {}} />);
    await userEvent.click(screen.getByTestId('ticket-FM-001'));
    expect(await screen.findByRole('dialog')).toHaveAccessibleName('Add session export');
    setForemanBridge(null);
  });

  it('shows no modal until a ticket is clicked', () => {
    render(<BoardPanel projectName="project" tickets={[rec()]} error={null} onRetry={() => {}} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the modal and returns focus to the card', async () => {
    setForemanBridge(fakeBridge(async () => rec()).bridge);
    render(<BoardPanel projectName="project" tickets={[rec()]} error={null} onRetry={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    await userEvent.click(card);
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(card).toHaveFocus();
    setForemanBridge(null);
  });
});

describe('the masthead tally after a ship (Plan 9)', () => {
  it('does not count a shipped ticket as open', () => {
    const shipped = rec();
    shipped.ticket = { ...shipped.ticket, id: 'FM-009', stage: 'shipped', shipped: { at: '', commit: 'c', onto: 'main', pushed: 'pushed' } };
    render(<BoardPanel projectName="project" tickets={[rec(), shipped]} error={null} onRetry={() => {}} />);
    expect(screen.getByText(/1 in progress/)).toBeInTheDocument();
  });
});
