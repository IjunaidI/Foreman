/**
 * The MCP tool names a spawned session actually sees for Foreman's store.
 *
 * OBSERVED on 2026-09-01 from a real `claude -p` session pointed at Nimbalyst's
 * live MCP endpoint — see `docs/host-contracts/2026-09-01-ba-session-tools.md`.
 * Not inferred. The host mangles names twice on the way out: `sanitizeToolName`
 * turns `foreman.get_ticket` into `foreman_get_ticket`, and the per-extension
 * server `nimbalyst-foreman` prefixes it. Guessing either half produces an agent
 * that silently has no store access. Re-verify after a host or CLI upgrade.
 */
const SERVER = 'mcp__nimbalyst-foreman__foreman';

/** Granted to BA. Read the board, read a ticket, write requirements, ask a question. */
export const BA_MCP_TOOLS = [
  `${SERVER}_list_tickets`,
  `${SERVER}_get_ticket`,
  `${SERVER}_write_requirements`,
  `${SERVER}_ask_question`,
] as const;

/** Non-MCP tools BA is granted. Read-only on source, per spec section 4. */
export const BA_NATIVE_TOOLS = ['Read', 'Grep', 'Glob'] as const;
