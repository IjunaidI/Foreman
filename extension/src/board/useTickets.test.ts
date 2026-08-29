import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTickets } from './useTickets';
import type { ForemanHost } from '../host';
import type { Ticket } from './types';

/**
 * Mirrors the real host contract: storage.get is SYNCHRONOUS, storage.set is
 * async. An earlier version of this test mocked get as a promise, which hid a
 * crash in the running app.
 */
function hostWith(stored?: Ticket[]) {
  const set = vi.fn(async () => {});
  const host = {
    panelId: 'com.foreman.board',
    extensionId: 'com.foreman',
    theme: 'foreman-day',
    workspacePath: '/tmp/project',
    storage: { get: () => stored, set },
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
  it('starts empty when storage holds nothing', () => {
    const { host } = hostWith(undefined);
    const { result } = renderHook(() => useTickets(host));
    expect(result.current.tickets).toEqual([]);
  });

  it('hydrates on the first render, with no loading state', () => {
    const { host } = hostWith([sample]);
    const { result } = renderHook(() => useTickets(host));
    expect(result.current.tickets).toHaveLength(1);
    expect(result.current.tickets[0].id).toBe('FM-001');
  });

  it('writes tickets back to storage under a versioned key', () => {
    const { host, set } = hostWith([]);
    const { result } = renderHook(() => useTickets(host));
    act(() => {
      result.current.setTickets([sample]);
    });
    expect(set).toHaveBeenCalledWith('board.v1', [sample]);
  });

  it('never calls then on the value storage.get returns', () => {
    // Regression guard for the crash: a synchronous get returning undefined
    // was being treated as a promise.
    const { host } = hostWith(undefined);
    expect(() => renderHook(() => useTickets(host))).not.toThrow();
  });
});
