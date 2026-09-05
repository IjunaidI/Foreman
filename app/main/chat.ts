/**
 * The person's message, from main's side (Plan 12, spec A18). The store
 * decides what the message does; main's one job is the order: a BA in
 * flight is interrupted *before* the message is written, so BA can never
 * finish on a chat it did not read. Engineer and QA are never interrupted.
 */
import type { RoleId } from '../shared/types';

export interface SendMessageDeps {
  interrupt(role: RoleId, id: string): Promise<void>;
  send(id: string, text: string): Promise<unknown>;
}

export function createSendMessage(deps: SendMessageDeps) {
  return async (args: Record<string, unknown>): Promise<unknown> => {
    const { id, text } = args;
    if (typeof id !== 'string' || !id) throw new Error('id is required');
    if (typeof text !== 'string' || !text.trim()) throw new Error('text is required');
    await deps.interrupt('ba', id);
    return deps.send(id, text);
  };
}
