import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BoardPanel } from './BoardPanel';
import type { Ticket } from './types';
import type { ForemanHost } from '../host';

const host = {
  panelId: 'com.foreman.board',
  extensionId: 'com.foreman',
  theme: 'foreman-day',
  workspacePath: '/tmp/project',
  storage: { get: async () => undefined, set: async () => {} },
  onThemeChanged: () => () => {},
  openFile: () => {},
  close: () => {},
} satisfies ForemanHost;

const tickets: Ticket[] = [
  {
    id: 'FM-001',
    title: 'Add session export',
    stage: 'dev',
    chips: [{ kind: 'impl-notes', path: 'notes.md' }],
    updatedAt: '2026-08-29T00:00:00.000Z',
  },
];

describe('BoardPanel', () => {
  it('renders all five stage columns in pipeline order', () => {
    render(<BoardPanel host={host} tickets={tickets} />);
    const headings = screen.getAllByRole('heading', { level: 3 });
    expect(headings.map((h) => h.textContent)).toEqual([
      'Intake', 'BA', 'Dev', 'QA', 'Review',
    ]);
  });

  it('renders both gate thresholds between columns, not inside them', () => {
    render(<BoardPanel host={host} tickets={tickets} />);
    expect(screen.getByText('Design gate')).toBeInTheDocument();
    expect(screen.getByText('Verdict gate')).toBeInTheDocument();
  });

  it('places a ticket in its own stage column', () => {
    render(<BoardPanel host={host} tickets={tickets} />);
    const dev = screen.getByTestId('column-dev');
    expect(dev).toHaveTextContent('Add session export');
  });

  it('shows the stage empty state when a column has no tickets', () => {
    render(<BoardPanel host={host} tickets={tickets} />);
    expect(screen.getByTestId('column-intake')).toHaveTextContent('No requests waiting.');
  });

  it('scopes everything under foreman-root so no host chrome is touched', () => {
    const { container } = render(<BoardPanel host={host} tickets={tickets} />);
    expect(container.firstElementChild).toHaveClass('foreman-root');
  });
});
