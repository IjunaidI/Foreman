import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useTickets } from './useTickets';
import type { ForemanHost } from '../host';
import type { Ticket } from './types';

function hostWith(stored?: Ticket[]) {
  const set = vi.fn(async () => {});
  const host = {
    panelId: 'com.foreman.board',
    extensionId: 'com.foreman',
    theme: 'foreman-day',
    workspacePath: '/tmp/project',
    storage: { get: async () => stored, set },
    onThemeChanged: () => () => {},
    openFile: () => {},
    close: () => {},
  } as unknown as ForemanHost;
  return { host, set };
}

const sample: Ticket = {
  id: 'FM-001',
  title: 'Add session export',
  stage: 'ba',
  chips: [],
  updatedAt: '2026-08-29T00:00:00.000Z',
};

describe('useTickets', () => {
  it('starts empty when storage holds nothing', async () => {
    const { host } = hostWith(undefined);
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.tickets).toEqual([]));
  });

  it('restores tickets written by an earlier session', async () => {
    const { host } = hostWith([sample]);
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.tickets).toHaveLength(1));
    expect(result.current.tickets[0].id).toBe('FM-001');
  });

  it('writes tickets back to storage under a versioned key', async () => {
    const { host, set } = hostWith([]);
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.tickets).toEqual([]));
    await act(async () => {
      result.current.setTickets([sample]);
    });
    await waitFor(() => expect(set).toHaveBeenCalledWith('board.v1', [sample]));
  });
});
