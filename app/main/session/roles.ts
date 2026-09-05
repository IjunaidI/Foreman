/**
 * What each role is, in one table: its agent, its model, the native tools it
 * holds, and the store tools its MCP server is built from.
 *
 * Construction is the boundary. A role's session sees exactly the store tools
 * listed here, because that is all its server exposes; WITHHELD_FROM_AGENTS
 * is the assertion that no role ever lists one. The plugin's PreToolUse guard
 * denies the same names by suffix as defence in depth.
 */
import type { RoleId } from '../../shared/types';
import { WITHHELD_FROM_AGENTS, type ToolName } from '../tools';

export type StoreToolName = Extract<
  ToolName,
  'list_tickets' | 'get_ticket' | 'write_requirements' | 'ask_question' | 'write_impl_notes' | 'write_test_report'
>;

/** The MCP server key. The CLI names a tool `mcp__<server>__<tool>`. */
export const MCP_SERVER = 'foreman';

export const mcpToolName = (t: StoreToolName): `mcp__foreman__${StoreToolName}` => `mcp__${MCP_SERVER}__${t}`;

/**
 * Sessions never read the person's own CLI settings, so the model is set here.
 * One value for every role today — what the person's CLI runs. Changing a
 * role's model is one line in ROLES.
 */
export const DEFAULT_MODEL = 'claude-fable-5-1[1m]';

export interface RoleSpec {
  id: RoleId;
  /** The plugin's agent, namespaced by plugin name. Runs as the session's main thread. */
  agent: `foreman:${RoleId}`;
  label: string;
  model: string;
  natives: readonly string[];
  storeTools: readonly StoreToolName[];
  maxTurns: number;
}

export const ROLES: Record<RoleId, RoleSpec> = {
  ba: {
    id: 'ba', agent: 'foreman:ba', label: 'BA', model: DEFAULT_MODEL,
    // Read-only on source, per spec section 4.
    natives: ['Read', 'Grep', 'Glob'],
    storeTools: ['list_tickets', 'get_ticket', 'write_requirements', 'ask_question'],
    maxTurns: 60,
  },
  engineer: {
    id: 'engineer', agent: 'foreman:engineer', label: 'Engineer', model: DEFAULT_MODEL,
    natives: ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash'],
    storeTools: ['list_tickets', 'get_ticket', 'write_impl_notes'],
    maxTurns: 200,
  },
  qa: {
    id: 'qa', agent: 'foreman:qa', label: 'QA', model: DEFAULT_MODEL,
    // `Edit` is deliberately absent: QA making a surgical change to existing
    // source until its own tests pass is the failure this pipeline prevents.
    natives: ['Read', 'Grep', 'Glob', 'Write', 'Bash'],
    storeTools: ['list_tickets', 'get_ticket', 'write_test_report'],
    maxTurns: 150,
  },
};

/** Exactly what the SDK is told to auto-approve for a role. Anything else is refused. */
export function allowedTools(role: RoleId): string[] {
  const spec = ROLES[role];
  return [...spec.natives, ...spec.storeTools.map(mcpToolName)];
}

/**
 * The sentence that starts a role. The role is the session, so there is no
 * subagent to summon; the re-run form names the QA failure so Engineer reads
 * the report first, and the reply form (Plan 12) tells BA the chat is why. When the store gave the role a worktree (Plan 8b) the
 * prompt says so — the session's cwd already is the worktree and the guard
 * enforces it; the sentence is the first of three ways the role learns where
 * it works, not the only one.
 */
export function promptFor(
  role: RoleId,
  ticketId: string,
  o: { attempt?: number; limit?: number; worktree?: string; task?: 'resolve' | 'reply'; files?: string[] } = {}
): string {
  let prompt: string;
  if (role === 'ba' && o.task === 'reply') {
    prompt = `The person wrote on Foreman ticket ${ticketId}. Read the chat, revise the requirements, and answer them in the reply field of write_requirements.`;
  } else if (role === 'engineer' && o.task === 'resolve') {
    const files = o.files?.length ? ` in ${o.files.join(', ')}` : '';
    prompt = `Main moved under Foreman ticket ${ticketId} and merging it into the ticket's branch left conflicts${files}. Resolve them so every acceptance criterion still holds, run the project's checks, then write your notes.`;
  } else if (role === 'engineer' && o.attempt && o.attempt > 0) {
    prompt = `QA failed Foreman ticket ${ticketId} on attempt ${o.attempt} of ${o.limit ?? 3}. Fix it.`;
  } else {
    switch (role) {
      case 'ba': prompt = `Write requirements for Foreman ticket ${ticketId}.`; break;
      case 'engineer': prompt = `Implement Foreman ticket ${ticketId}.`; break;
      case 'qa': prompt = `Test Foreman ticket ${ticketId}.`; break;
    }
  }
  if (o.worktree && role !== 'ba') {
    prompt += ` Your working directory is the ticket's worktree at ${o.worktree}. Work only inside it.`;
  }
  return prompt;
}

/** Throws if any role lists a tool no agent may call. Runs at module load so the app cannot start wrong. */
export function assertWithheldNeverGranted(): void {
  const withheld = new Set<string>(WITHHELD_FROM_AGENTS);
  for (const spec of Object.values(ROLES)) {
    for (const t of spec.storeTools) {
      if (withheld.has(t)) throw new Error(`Role ${spec.id} lists withheld tool ${t}`);
    }
  }
}

assertWithheldNeverGranted();
