import type { ForemanServices } from '../host';
import type { TicketRecord } from '../../shared/ticketSchema';
import type { RunEvent } from '../../main/store/runLog';
import type { GateVerdict, RoleId } from '../../shared/types';

/** Raised when the backend module is not reachable, so the board can say so plainly. */
export class ForemanBackendUnavailable extends Error {
  constructor() {
    super('The Foreman store is not running.');
    this.name = 'ForemanBackendUnavailable';
  }
}

let services: ForemanServices | null = null;

/** Called once from activate(). The panel has no other route to callBackendTool. */
export function setForemanServices(next: ForemanServices | null): void {
  services = next;
}

/** The single handle on the host, shared with agentSession so there is one source. */
export function getForemanServices(): ForemanServices | null {
  return services;
}

async function call<T>(tool: string, args: Record<string, unknown> = {}): Promise<T> {
  const ai = services?.ai;
  if (!ai?.callBackendTool) throw new ForemanBackendUnavailable();
  return (await ai.callBackendTool(`foreman.${tool}`, args)) as T;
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

export async function answerQuestion(
  id: string,
  questionId: string,
  answer: string
): Promise<void> {
  await call('answer_question', { id, question_id: questionId, answer });
}

export async function setDesignGate(
  id: string,
  verdict: GateVerdict,
  reason?: string
): Promise<void> {
  await call('set_design_gate', { id, verdict, ...(reason ? { reason } : {}) });
}

export async function recallTicket(id: string, reason: string): Promise<void> {
  await call('recall_ticket', { id, reason });
}

export async function prepareRun(id: string, role: RoleId): Promise<{ cwd: string }> {
  const res = await call<{ cwd?: string }>('prepare_run', { id, role });
  return { cwd: typeof res?.cwd === 'string' ? res.cwd : '' };
}

export async function finishRun(id: string, sessionId?: string): Promise<void> {
  await call('finish_run', { id, ...(sessionId ? { session_id: sessionId } : {}) });
}

export interface RunLog {
  role: RoleId | null;
  running: boolean;
  events: RunEvent[];
}

export async function getRunLog(id: string): Promise<RunLog> {
  const res = await call<Partial<RunLog>>('get_run_log', { id });
  return {
    role: res?.role ?? null,
    running: Boolean(res?.running),
    events: Array.isArray(res?.events) ? res!.events! : [],
  };
}
