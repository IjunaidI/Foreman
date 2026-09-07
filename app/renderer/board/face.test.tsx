import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BoardPanel } from './BoardPanel';
import { TicketModal } from './TicketModal';
import { setForemanBridge } from './foremanClient';
import { fakeBridge } from './testBridge';
import type { TicketRecord } from '../../shared/ticketSchema';

beforeEach(() => setForemanBridge(null));

/** Words from before Plan 10 that must never render (spec A14). */
const OLD = /\b(BA|QA|Dev|Intake|Review|REQ|NOTES|TESTS|GATE|NOT_VERIFIED|Engineer|Verdict|Design gate|Auto-ship|Send back to BA)\b|foreman\//;

const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
const passed = { design: { verdict: 'PASS' as const, at: ago(300), by: 'auto' as const } };
const req = { completeness: 'complete' as const, criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' as const }], questions: [], assumptions: [], effort: 'small' as const };

function rec(id: string, over: Partial<TicketRecord['ticket']>, extra: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: { id, title: `Ticket ${id}`, created: ago(600), updated: ago(600), gates: {}, retry: { attempt: 0, limit: 3 }, stage: 'intake', ...over },
    summary: '', requirements: null, implNotes: null, testReport: null, ...extra,
  };
}

const EVERY_STAGE: TicketRecord[] = [
  rec('FM-001', { stage: 'intake' }),
  rec('FM-002', { stage: 'ba', run: { role: 'ba', started_at: ago(4) } }, { requirements: { ...req, completeness: 'partial', questions: [{ id: 'Q-1', asked_by: 'ba', asked_at: '', text: '?', answer: null, answered_at: null }] } }),
  rec('FM-003', { stage: 'dev', gates: passed, run: { role: 'engineer', started_at: ago(100) }, branch: 'foreman/FM-003' }, { requirements: req }),
  rec('FM-004', { stage: 'qa', gates: passed, retry: { attempt: 1, limit: 3 }, branch: 'foreman/FM-004' }, { requirements: req, implNotes: { covers: ['AC-1'] } }),
  rec('FM-005', { stage: 'review', gates: { ...passed, verdict: { verdict: 'NOT_VERIFIED', at: ago(10), by: 'qa' } }, branch: 'foreman/FM-005' }, { requirements: req, implNotes: { covers: ['AC-1'] }, testReport: { verdict: 'NOT_VERIFIED', results: [] } }),
  rec('FM-006', { stage: 'shipped', shipped: { at: ago(1), commit: 'abcdef1234', onto: 'main', pushed: 'no-remote' } }, { requirements: req }),
];

describe('the face (Plan 10, spec A14)', () => {
  it('renders no word from before the face on a board with a ticket at every stage', () => {
    render(<BoardPanel projectName="notesboard" tickets={EVERY_STAGE} error={null} onRetry={() => {}} />);
    expect(document.body.textContent).not.toMatch(OLD);
  });

  it('names the five columns and folds Shipped under Ready', async () => {
    const { container } = render(<BoardPanel projectName="notesboard" tickets={EVERY_STAGE} error={null} onRetry={() => {}} />);
    const names = [...container.querySelectorAll('.foreman-column__name')].map((n) => n.textContent);
    expect(names).toEqual(['Requests', 'Planning', 'Building', 'Checking', 'Ready']);
    expect(screen.queryByTestId('column-shipped')).toBeNull();
    const fold = screen.getByTestId('shipped-fold');
    expect(fold).toHaveTextContent('Shipped · 1');
    expect(screen.queryByTestId('ticket-FM-006')).toBeNull();
    fold.querySelector('button')!.click();
    expect(await screen.findByTestId('ticket-FM-006')).toHaveTextContent('shipped abcdef1 · not pushed');
  });

  it('shows the checks with their count and the one word that matters', () => {
    render(<BoardPanel projectName="notesboard" tickets={EVERY_STAGE} error={null} onRetry={() => {}} />);
    expect(screen.getByTestId('gate-design')).toHaveTextContent('Plan check1Needs you');
    expect(screen.getByTestId('gate-verdict')).toHaveTextContent('Test check1Being checked');
  });

  it('tallies in words', () => {
    render(<BoardPanel projectName="notesboard" tickets={EVERY_STAGE} error={null} onRetry={() => {}} />);
    expect(screen.getByText(/5 in progress · 2 need you/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New request' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Running on its own' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'You ship' })).toBeInTheDocument();
  });

  it('renders no old word on the work order at every stage', async () => {
    for (const r of EVERY_STAGE) {
      const { bridge } = fakeBridge(async (name) => {
        if (name === 'get_ticket') return r;
        if (name === 'get_run_log') return { role: r.ticket.run?.role ?? null, running: Boolean(r.ticket.run), events: [] };
        throw new Error(`unexpected ${name}`);
      });
      setForemanBridge(bridge);
      const { unmount } = render(<TicketModal id={r.ticket.id} onClose={() => {}} onChanged={() => {}} />);
      const order = await screen.findByTestId('ticket-modal');
      await screen.findByTestId('status-line');
      // The branch line names foreman/<id> on purpose: it is the one place a
      // person is told where the files are, in the data face.
      const text = (order.textContent ?? '').replace(/On branch foreman\/FM-\d+/g, '');
      expect(text, r.ticket.id).not.toMatch(OLD);
      unmount();
    }
  });
});
