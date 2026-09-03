import type { ForemanBridge } from '../shared/ipc';

declare global {
  interface Window {
    foreman?: ForemanBridge;
  }
}

export {};
