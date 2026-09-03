/**
 * The one handler behind `foreman:call`. No Electron import: it is a function
 * of a tool table and a map of the extra things main answers, tested plain.
 */
import type { CallEnvelope } from '../shared/ipc';
import { MUTATING, type ToolTable } from './tools';

export type Extra = Record<string, (args: Record<string, unknown>) => Promise<unknown>>;

type Handler = (args: Record<string, unknown>) => Promise<unknown>;

export async function handleCall(
  tools: ToolTable,
  extra: Extra,
  name: string,
  args: Record<string, unknown> = {}
): Promise<CallEnvelope> {
  const fn: Handler | undefined =
    extra[name] ?? (tools as unknown as Record<string, Handler | undefined>)[name];
  if (!fn) return { ok: false, error: `Unknown tool: ${name}` };
  try {
    return { ok: true, value: await fn(args) };
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) };
  }
}

/** Whether a call by this name can change what the board shows. */
export function isMutating(name: string): boolean {
  return (MUTATING as ReadonlySet<string>).has(name);
}
