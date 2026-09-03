import { contextBridge, ipcRenderer } from 'electron';
import { CALL_CHANNEL, CHANGED_CHANNEL, unwrap } from './shared/ipc';
import type { ForemanBridge, ChangedEvent, CallEnvelope } from './shared/ipc';

/**
 * The whole surface the renderer gets: one call, one subscription. Typed by
 * app/shared/ipc.ts, which both processes compile against.
 */
const bridge: ForemanBridge = {
  call: async (name, args = {}) =>
    unwrap((await ipcRenderer.invoke(CALL_CHANNEL, name, args)) as CallEnvelope),
  onChanged: (cb) => {
    const listener = (_e: unknown, ev: ChangedEvent) => cb(ev);
    ipcRenderer.on(CHANGED_CHANNEL, listener);
    return () => { ipcRenderer.removeListener(CHANGED_CHANNEL, listener); };
  },
};

contextBridge.exposeInMainWorld('foreman', bridge);
