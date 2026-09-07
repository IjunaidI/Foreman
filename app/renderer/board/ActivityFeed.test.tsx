import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ActivityFeed, ago } from './ActivityFeed';

const NOW = Date.parse('2026-09-02T12:00:00.000Z');

describe('ago', () => {
  it('reads as seconds, minutes, hours', () => {
    expect(ago('2026-09-02T11:59:56.000Z', NOW)).toBe('4s');
    expect(ago('2026-09-02T11:58:00.000Z', NOW)).toBe('2m');
    expect(ago('2026-09-02T10:30:00.000Z', NOW)).toBe('1h');
    expect(ago('', NOW)).toBe('');
  });
});

describe('ActivityFeed', () => {
  const events = [
    { at: '2026-09-02T11:58:00.000Z', kind: 'tool' as const, summary: 'Reading the ticket' },
    { at: '2026-09-02T11:59:00.000Z', kind: 'tool' as const, summary: 'Editing README.md' },
    { at: '2026-09-02T11:59:30.000Z', kind: 'text' as const, summary: 'Done. Recording notes.' },
    { at: '2026-09-02T11:59:50.000Z', kind: 'tool' as const, summary: 'Recording what was built' },
  ];

  it('names the role and shows every event while running, newest last', () => {
    render(<ActivityFeed log={{ role: 'engineer', running: true, events }} nowMs={NOW} />);
    expect(screen.getByTestId('activity')).toHaveTextContent('The builder is working');
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toContain('Reading the ticket');
    expect(rows[3]).toContain('Recording what was built');
    expect(rows[3]).toContain('10s');
  });

  it('shows only the last three once the run is over', () => {
    render(<ActivityFeed log={{ role: 'engineer', running: false, events }} nowMs={NOW} />);
    expect(screen.getByTestId('activity')).toHaveTextContent('The builder finished');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('says so when a run has produced nothing yet', () => {
    render(<ActivityFeed log={{ role: 'ba', running: true, events: [] }} nowMs={NOW} />);
    expect(screen.getByTestId('activity')).toHaveTextContent('The planner is starting');
  });
});
