import { getForemanServices, ForemanBackendUnavailable, prepareRun, finishRun } from './foremanClient';
import type { RoleId } from './types';

/**
 * 'claude-code' is the Claude Code CLI running on the Max subscription.
 *
 * The host's provider enum also accepts 'claude', which is the metered
 * Anthropic API. Hard constraint 1 in CLAUDE.md: Foreman never bills per token.
 * Do not change this literal. A test asserts it.
 */
const PROVIDER = 'claude-code' as const;

export type { RoleId };

export interface RunOptions {
  /** Set when Engineer is re-run after a failed verdict; names the failure in the prompt. */
  attempt?: number;
  limit?: number;
  /** Fires after the run ends however it ends. How a finished session reloads the board. */
  onSettled?: () => void;
}

/**
 * Each role's subagent address and the sentence that summons it.
 *
 * Plugin agents are namespaced by plugin name: `agents/qa.md` declaring
 * `name: qa` inside the `foreman` plugin registers as `foreman:qa`, and a bare
 * `qa` resolves to nothing. That failure is silent — the main session simply
 * does the work itself with every tool granted, and the board looks normal.
 * Observed 2026-09-01, see docs/host-contracts/2026-09-01-ba-session-tools.md.
 */
const ROLES: Record<RoleId, { agent: string; verb: string; label: string }> = {
  ba: { agent: 'foreman:ba', verb: 'write requirements for', label: 'BA' },
  engineer: { agent: 'foreman:engineer', verb: 'implement', label: 'Engineer' },
  qa: { agent: 'foreman:qa', verb: 'test', label: 'QA' },
};

/**
 * Spawn one role's session for one ticket. Resolves only when it finishes.
 *
 * The prompt asks for the subagent by name because that subagent carries the
 * tool allowlist the pipeline depends on — work done in the main session would
 * run with every tool granted. The PreToolUse guard in the plugin is the
 * backstop for when that request is ignored.
 */
/** The sentence that summons a role. The re-run form names the failure so Engineer reads the report first. */
function promptFor(role: RoleId, ticketId: string, opts: RunOptions): string {
  const { agent, verb } = ROLES[role];
  if (role === 'engineer' && opts.attempt && opts.attempt > 0) {
    const limit = opts.limit ?? 3;
    return `QA failed Foreman ticket ${ticketId} on attempt ${opts.attempt} of ${limit}. Use the ${agent} subagent to fix it.`;
  }
  return `Use the ${agent} subagent to ${verb} Foreman ticket ${ticketId}.`;
}

export async function runRole(role: RoleId, ticketId: string, opts: RunOptions = {}): Promise<string> {
  const ai = getForemanServices()?.ai;
  if (!ai?.sendPrompt) throw new ForemanBackendUnavailable();

  // The store's record of the run in flight. If this throws the store is down
  // and the session could not work either, so the throw is the right outcome.
  await prepareRun(ticketId, role);

  let sessionId: string | undefined;
  try {
    ({ sessionId } = await ai.sendPrompt({
      prompt: promptFor(role, ticketId, opts),
      sessionName: `${ROLES[role].label} · ${ticketId}`,
      provider: PROVIDER,
    }));
    return sessionId;
  } finally {
    // Closing the record must not mask the session's own failure.
    await finishRun(ticketId, sessionId).catch(() => undefined);
  }
}

/**
 * Role-and-ticket pairs with a session running right now.
 *
 * Module-level rather than component state on purpose: it has to hold across a
 * modal being closed and reopened, and it has to cover every spawn point with
 * one rule. Keyed by role and ticket together, because Engineer running on one
 * ticket says nothing about whether QA may start on another.
 */
const inFlight = new Set<string>();
const key = (role: RoleId, ticketId: string) => `${role}:${ticketId}`;

/** Whether this role has a session running for this ticket right now. */
export function isRoleRunning(role: RoleId, ticketId: string): boolean {
  return inFlight.has(key(role, ticketId));
}

/**
 * Start a role without waiting for it. Returns false if a run is already in
 * flight for this role and ticket and nothing was started.
 *
 * `sendPrompt` resolves only when the session finishes, which for a real run is
 * minutes. Awaiting it in a click handler would freeze the dialog, so the UI
 * starts the run and reloads the board later. That delay is exactly why the
 * guard is needed: nothing visibly happens on the click, so a second click is
 * the natural response — and two sessions on one ticket means two agents
 * writing the same file, the later one silently overwriting the earlier.
 *
 * The mark clears when the session ends, however it ends, so a ticket sent back
 * can always be re-run.
 */
export function startRole(
  role: RoleId,
  ticketId: string,
  onError: (message: string) => void,
  opts: RunOptions = {}
): boolean {
  const k = key(role, ticketId);
  if (inFlight.has(k)) return false;
  inFlight.add(k);
  void runRole(role, ticketId, opts)
    .catch((err) => onError((err as Error).message))
    .finally(() => {
      inFlight.delete(k);
      opts.onSettled?.();
    });
  return true;
}

/** Whether any role is running on any ticket. The board polls faster while this is true. */
export function anyRoleRunning(): boolean {
  return inFlight.size > 0;
}

/** The role running on this ticket, if one is. */
export function roleRunningFor(ticketId: string): RoleId | null {
  for (const k of inFlight) {
    const [role, id] = k.split(':') as [RoleId, string];
    if (id === ticketId) return role;
  }
  return null;
}

/** Kept so the intake path and its tests do not have to change. */
export const runBA = (ticketId: string) => runRole('ba', ticketId);
export const isBARunning = (ticketId: string) => isRoleRunning('ba', ticketId);
export const startBA = (ticketId: string, onError: (message: string) => void, opts?: RunOptions) =>
  startRole('ba', ticketId, onError, opts);
