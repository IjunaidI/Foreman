import { getForemanServices, ForemanBackendUnavailable } from './foremanClient';

/**
 * 'claude-code' is the Claude Code CLI running on the Max subscription.
 *
 * The host's provider enum also accepts 'claude', which is the metered
 * Anthropic API. Hard constraint 1 in CLAUDE.md: Foreman never bills per token.
 * Do not change this literal. A test asserts it.
 */
const PROVIDER = 'claude-code' as const;

export type RoleId = 'ba' | 'engineer' | 'qa';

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
export async function runRole(role: RoleId, ticketId: string): Promise<string> {
  const ai = getForemanServices()?.ai;
  if (!ai?.sendPrompt) throw new ForemanBackendUnavailable();

  const { agent, verb, label } = ROLES[role];
  const { sessionId } = await ai.sendPrompt({
    prompt: `Use the ${agent} subagent to ${verb} Foreman ticket ${ticketId}.`,
    sessionName: `${label} · ${ticketId}`,
    provider: PROVIDER,
  });
  return sessionId;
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
  onError: (message: string) => void
): boolean {
  const k = key(role, ticketId);
  if (inFlight.has(k)) return false;
  inFlight.add(k);
  void runRole(role, ticketId)
    .catch((err) => onError((err as Error).message))
    .finally(() => inFlight.delete(k));
  return true;
}

/** Kept so the intake path and its tests do not have to change. */
export const runBA = (ticketId: string) => runRole('ba', ticketId);
export const isBARunning = (ticketId: string) => isRoleRunning('ba', ticketId);
export const startBA = (ticketId: string, onError: (message: string) => void) =>
  startRole('ba', ticketId, onError);
