import type { TicketRecord } from '../../shared/ticketSchema';
import type { GateVerdict, RoleId } from '../../shared/types';
import type {
  ForemanBridge, ChangedEvent, RunLog, StartRunArgs, StartRunResult, ProjectInfo, ShipResult,
} from '../../shared/ipc';

export type { RunLog, ShipResult } from '../../shared/ipc';

/** What `send_message` answers. Mirrors `SentMessage` in the store. */
export interface SentMessage {
  id: string;
  answered: string[];
  recalled: boolean;
}

/** Raised when main is not reachable, so the board can say so plainly. */
export class ForemanBackendUnavailable extends Error {
  constructor() {
    super('The Foreman store is not running.');
    this.name = 'ForemanBackendUnavailable';
  }
}

let bridge: ForemanBridge | null = null;

/** Set once from the renderer entry with `window.foreman`; tests set a fake. */
export function setForemanBridge(next: ForemanBridge | null): void {
  bridge = next;
}

/** Subscribe to main's "something changed" push. A no-op unsubscribe without a bridge. */
export function onChanged(cb: (e: ChangedEvent) => void): () => void {
  return bridge ? bridge.onChanged(cb) : () => {};
}

async function call<T>(tool: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!bridge) throw new ForemanBackendUnavailable();
  return (await bridge.call(tool, args)) as T;
}

export async function listTickets(): Promise<TicketRecord[]> {
  const res = await call<{ tickets: TicketRecord[] }>('list_tickets');
  return res?.tickets ?? [];
}

export async function getTicket(id: string): Promise<TicketRecord> {
  return await call<TicketRecord>('get_ticket', { id });
}

export async function createTicket(title: string, summary: string): Promise<string> {
  const res = await call<{ id: string }>('create_ticket', { title, summary });
  return res.id;
}

export async function answerQuestion(id: string, questionId: string, answer: string): Promise<void> {
  await call('answer_question', { id, question_id: questionId, answer });
}

export async function setDesignGate(id: string, verdict: GateVerdict, reason?: string): Promise<void> {
  await call('set_design_gate', { id, verdict, ...(reason ? { reason } : {}) });
}

export async function recallTicket(id: string, reason: string): Promise<void> {
  await call('recall_ticket', { id, reason });
}

/** Plan 12: the person writes on the chat. Main interrupts BA first; the store decides the rest. */
export async function sendMessage(id: string, text: string): Promise<SentMessage> {
  const res = await call<Partial<SentMessage>>('send_message', { id, text });
  return { id: res?.id ?? '', answered: res?.answered ?? [], recalled: Boolean(res?.recalled) };
}

export async function prepareRun(id: string, role: RoleId): Promise<{ cwd: string }> {
  const res = await call<{ cwd?: string }>('prepare_run', { id, role });
  return { cwd: typeof res?.cwd === 'string' ? res.cwd : '' };
}

export async function finishRun(id: string, sessionId?: string): Promise<void> {
  await call('finish_run', { id, ...(sessionId ? { session_id: sessionId } : {}) });
}

export async function getRunLog(id: string): Promise<RunLog> {
  const res = await call<Partial<RunLog>>('get_run_log', { id });
  return {
    role: res?.role ?? null,
    running: Boolean(res?.running),
    events: Array.isArray(res?.events) ? res!.events! : [],
  };
}

/** Ask main to start a role on a ticket. Resolves once the run is recorded, not when it ends. */
export async function startRun(args: StartRunArgs): Promise<StartRunResult> {
  const res = await call<Partial<StartRunResult>>('start_run', { ...args });
  return { started: Boolean(res?.started), ...(res?.reason ? { reason: res.reason } : {}) };
}

export async function getProject(): Promise<ProjectInfo> {
  const res = await call<Partial<ProjectInfo>>('get_project');
  return { path: res?.path ?? '', name: res?.name ?? 'Project' };
}

export async function getAutopilot(): Promise<boolean> {
  return (await call<unknown>('get_autopilot')) !== false;
}

export async function setAutopilot(on: boolean): Promise<void> {
  await call('set_autopilot', { on });
}

// Plan 9: the ship.
export async function shipTicket(id: string): Promise<ShipResult> {
  return call<ShipResult>('ship_ticket', { id });
}

export async function getAutoShip(): Promise<boolean> {
  return Boolean(await call<boolean>('get_auto_ship'));
}

export async function setAutoShip(on: boolean): Promise<void> {
  await call('set_auto_ship', { on });
}
