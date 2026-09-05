/**
 * The contract between the renderer and main. Both processes compile against
 * this file and nothing else crosses the boundary.
 *
 * One invoke channel carries every store tool by the name the backend module
 * used to register, plus the few things only main can answer (start a run,
 * the project, the autopilot toggle). One push channel tells the board that
 * something changed so it reloads without waiting for its poll.
 */
import type { RoleId } from './types';

export const CALL_CHANNEL = 'foreman:call';
export const CHANGED_CHANNEL = 'foreman:changed';

/**
 * A rejection inside `ipcMain.handle` reaches the renderer wrapped as
 * "Error invoking remote method 'foreman:call': Error: …". The board shows
 * store messages verbatim, so errors travel as values and are rethrown here.
 */
export type CallEnvelope = { ok: true; value: unknown } | { ok: false; error: string };

export type ChangedReason = 'store' | 'run_started' | 'run_settled' | 'autopilot' | 'ship';
export interface ChangedEvent {
  reason: ChangedReason;
  id?: string;
}

export interface ForemanBridge {
  call(name: string, args?: Record<string, unknown>): Promise<unknown>;
  onChanged(cb: (e: ChangedEvent) => void): () => void;
}

export interface RunEvent {
  at: string;
  kind: 'text' | 'tool';
  summary: string;
}

export interface RunLog {
  role: RoleId | null;
  running: boolean;
  events: RunEvent[];
}

export interface StartRunArgs {
  role: RoleId;
  id: string;
  attempt?: number;
  limit?: number;
  /** Engineer started to resolve a sync conflict (Plan 9), with the conflicted paths; BA started to read the chat (Plan 12). */
  task?: 'resolve' | 'reply';
  files?: string[];
}

export type ShipResult =
  | { shipped: true; commit: string | null; pushed: 'pushed' | 'no-remote' | 'no-git' | 'failed' }
  | { shipped: false; reason: string };

export interface StartRunResult {
  started: boolean;
  reason?: string;
}

export interface ProjectInfo {
  path: string;
  name: string;
}

export function unwrap(env: CallEnvelope): unknown {
  if (env.ok) return env.value;
  throw new Error(env.error);
}
