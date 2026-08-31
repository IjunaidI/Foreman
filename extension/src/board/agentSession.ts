import { getForemanServices, ForemanBackendUnavailable } from './foremanClient';

/**
 * 'claude-code' is the Claude Code CLI running on the Max subscription.
 *
 * The host's provider enum also accepts 'claude', which is the metered
 * Anthropic API. Hard constraint 1 in CLAUDE.md: Foreman never bills per token.
 * Do not change this literal. A test asserts it.
 */
const PROVIDER = 'claude-code' as const;

/**
 * The subagent's address as the host registers it.
 *
 * Plugin agents are namespaced by plugin name: `agents/ba.md` declaring
 * `name: ba` inside the `foreman` plugin is registered as `foreman:ba`, and a
 * bare `ba` resolves to nothing. Observed 2026-09-01 — see
 * `docs/host-contracts/2026-09-01-ba-session-tools.md`.
 */
const BA_AGENT = 'foreman:ba';

/**
 * Spawn a BA session for one ticket.
 *
 * The prompt asks for the BA subagent by name because that subagent carries the
 * tool allowlist the gate depends on — work done in the main session would run
 * with every tool granted. The PreToolUse guard in the plugin is the backstop
 * for when that request is ignored.
 */
export async function runBA(ticketId: string): Promise<string> {
  const ai = getForemanServices()?.ai;
  if (!ai?.sendPrompt) throw new ForemanBackendUnavailable();

  const { sessionId } = await ai.sendPrompt({
    prompt: `Use the ${BA_AGENT} subagent to write requirements for Foreman ticket ${ticketId}.`,
    sessionName: `BA · ${ticketId}`,
    provider: PROVIDER,
  });
  return sessionId;
}

/**
 * Ticket ids with a BA session currently running.
 *
 * Module-level rather than component state on purpose: it has to hold across a
 * modal being closed and reopened, and it has to cover both spawn points —
 * intake and the modal's `Run BA` — with one rule.
 */
const inFlight = new Set<string>();

/** Whether a BA session is running for this ticket right now. */
export function isBARunning(ticketId: string): boolean {
  return inFlight.has(ticketId);
}

/**
 * Start BA without waiting for it. Returns false if a run is already in flight
 * for this ticket and nothing was started.
 *
 * `sendPrompt` resolves only when the session finishes, which for a real BA run
 * is minutes. Awaiting it in a click handler would freeze the dialog, so the UI
 * starts the run and reloads the board later. That delay is exactly why the
 * guard is needed: nothing visibly happens on the click, so a second click is
 * the natural response — and two sessions on one ticket means two agents
 * writing the same `requirements.md`, the later one silently overwriting the
 * earlier.
 *
 * The mark clears when the session ends, however it ends, so a ticket sent back
 * to BA can always be re-run.
 */
export function startBA(ticketId: string, onError: (message: string) => void): boolean {
  if (inFlight.has(ticketId)) return false;
  inFlight.add(ticketId);
  void runBA(ticketId)
    .catch((err) => onError((err as Error).message))
    .finally(() => inFlight.delete(ticketId));
  return true;
}
