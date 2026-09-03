import type { ForemanBridge, ChangedEvent } from '../../shared/ipc';

/**
 * A fake bridge for tests: `call` is whatever the test supplies, and `emit`
 * fires main's push into every subscriber, the way `foreman:changed` would.
 */
export function fakeBridge(call: (name: string, args: Record<string, unknown>) => unknown) {
  const listeners = new Set<(e: ChangedEvent) => void>();
  const bridge: ForemanBridge = {
    call: async (name, args = {}) => call(name, args),
    onChanged: (cb) => {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
  };
  const emit = (e: ChangedEvent) => { for (const cb of listeners) cb(e); };
  return { bridge, emit };
}
