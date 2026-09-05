// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { createSendMessage } from './chat';

describe('send_message from main (Plan 12)', () => {
  it('interrupts BA before the store writes, and only BA', async () => {
    const order: string[] = [];
    const interrupt = vi.fn(async (role: string, id: string) => { order.push(`interrupt ${role} ${id}`); });
    const send = vi.fn(async (id: string, text: string) => { order.push(`send ${id} ${text}`); return { id: 'M-3' }; });
    const handler = createSendMessage({ interrupt, send });
    expect(await handler({ id: 'FM-001', text: 'Make it blue.' })).toEqual({ id: 'M-3' });
    expect(order).toEqual(['interrupt ba FM-001', 'send FM-001 Make it blue.']);
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('refuses a blank message without touching a run', async () => {
    const interrupt = vi.fn(async () => {});
    const handler = createSendMessage({ interrupt, send: vi.fn() });
    await expect(handler({ id: 'FM-001', text: '  ' })).rejects.toThrow(/text/);
    await expect(handler({ text: 'x' })).rejects.toThrow(/id/);
    expect(interrupt).not.toHaveBeenCalled();
  });
});
