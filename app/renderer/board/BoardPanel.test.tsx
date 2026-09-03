import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BoardPanel } from './BoardPanel';
import { setForemanServices } from './foremanClient';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../../shared/ticketSchema';

const host = { workspacePath: '/tmp/project' } as unknown as ForemanHost;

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
  it('renders all five stage columns in pipeline order', () => {
    render(<BoardPanel host={host} tickets={[rec()]} error={null} onRetry={() => {}} />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent))
      .toEqual(['Intake', 'BA', 'Dev', 'QA', 'Review']);
  });

  it('places a ticket in its own stage column', () => {
    render(<BoardPanel host={host} tickets={[rec()]} error={null} onRetry={() => {}} />);
    expect(screen.getByTestId('column-dev')).toHaveTextContent('Add session export');
  });

  it('marks an auto-advanced gate so it is not mistaken for one you approved', () => {
    const t = rec({ gates: { design: { verdict: 'PASS', at: '', by: 'auto' } } });
    render(<BoardPanel host={host} tickets={[t]} error={null} onRetry={() => {}} />);
    expect(screen.getByTestId('ticket-FM-001')).toHaveAttribute('data-gate-by', 'auto');
  });

  it('shows a malformed ticket with its file and reason rather than dropping it', () => {
    const t = rec({}, { malformed: { file: '.foreman/FM-001/ticket.md', reason: 'Invalid YAML: bad indent' } });
    render(<BoardPanel host={host} tickets={[t]} error={null} onRetry={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    expect(card).toHaveTextContent('.foreman/FM-001/ticket.md');
    expect(card).toHaveTextContent('Invalid YAML: bad indent');
  });

  it('shows a store banner with a working retry instead of an empty board', async () => {
    const onRetry = vi.fn();
    render(<BoardPanel host={host} tickets={[]} error="The Foreman store is not running." onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The Foreman store is not running.');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('scopes everything under foreman-root so no host chrome is touched', () => {
    const { container } = render(<BoardPanel host={host} tickets={[]} error={null} onRetry={() => {}} />);
    expect(container.firstElementChild).toHaveClass('foreman-root');
  });

  it('opens the clicked ticket in a modal', async () => {
    setForemanServices({
      ai: { callBackendTool: async () => rec({ title: 'Add session export' }) },
    });
    render(<BoardPanel host={host} tickets={[rec()]} error={null} onRetry={() => {}} />);
    await userEvent.click(screen.getByTestId('ticket-FM-001'));
    expect(await screen.findByRole('dialog')).toHaveAccessibleName('Add session export');
    setForemanServices(null);
  });

  it('shows no modal until a ticket is clicked', () => {
    render(<BoardPanel host={host} tickets={[rec()]} error={null} onRetry={() => {}} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the modal and returns focus to the card', async () => {
    setForemanServices({ ai: { callBackendTool: async () => rec() } });
    render(<BoardPanel host={host} tickets={[rec()]} error={null} onRetry={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    await userEvent.click(card);
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(card).toHaveFocus();
    setForemanServices(null);
  });
});
