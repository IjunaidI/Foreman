import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutopilot, useAutoShip } from './useAutopilot';
import { setForemanBridge } from './foremanClient';
import { fakeBridge } from './testBridge';

beforeEach(() => setForemanBridge(null));

describe('useAutopilot', () => {
  it('reads the toggle from main', async () => {
    setForemanBridge(fakeBridge((name) => (name === 'get_autopilot' ? false : {})).bridge);
    const { result } = renderHook(() => useAutopilot());
    await vi.waitFor(() => expect(result.current.auto).toBe(false));
  });

  it('writes the toggle through main and reflects it at once', async () => {
    const call = vi.fn((name: string) => (name === 'get_autopilot' ? true : {}));
    setForemanBridge(fakeBridge(call).bridge);
    const { result } = renderHook(() => useAutopilot());
    await vi.waitFor(() => expect(result.current.auto).toBe(true));
    await act(async () => { result.current.setAuto(false); });
    expect(result.current.auto).toBe(false);
    expect(call).toHaveBeenCalledWith('set_autopilot', { on: false });
  });

  it('re-reads when main says the setting changed', async () => {
    let on = true;
    const { bridge, emit } = fakeBridge((name) => (name === 'get_autopilot' ? on : {}));
    setForemanBridge(bridge);
    const { result } = renderHook(() => useAutopilot());
    await vi.waitFor(() => expect(result.current.auto).toBe(true));
    on = false;
    act(() => emit({ reason: 'autopilot' }));
    await vi.waitFor(() => expect(result.current.auto).toBe(false));
  });
});

describe('useAutoShip (Plan 9)', () => {
  it('reads and writes the per-project toggle through main', async () => {
    const call = vi.fn((name: string) => (name === 'get_auto_ship' ? false : {}));
    setForemanBridge(fakeBridge(call).bridge);
    const { result } = renderHook(() => useAutoShip());
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith('get_auto_ship', {}));
    expect(result.current.autoShip).toBe(false);
    await act(async () => { result.current.setAutoShip(true); });
    expect(result.current.autoShip).toBe(true);
    expect(call).toHaveBeenCalledWith('set_auto_ship', { on: true });
  });
});
