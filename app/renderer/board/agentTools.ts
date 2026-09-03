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

/** Granted to Engineer. Writes source; writes impl notes; never touches requirements. */
export const ENGINEER_MCP_TOOLS = [
  `${SERVER}_list_tickets`,
  `${SERVER}_get_ticket`,
  `${SERVER}_write_impl_notes`,
] as const;

/** Engineer builds, so unlike BA it writes source and runs commands. */
export const ENGINEER_NATIVE_TOOLS = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash'] as const;

/** Granted to QA. Reads the ticket, runs the tests, reports the result. */
export const QA_MCP_TOOLS = [
  `${SERVER}_list_tickets`,
  `${SERVER}_get_ticket`,
  `${SERVER}_write_test_report`,
] as const;

/**
 * QA writes test files and runs them. `Edit` is deliberately absent: QA making
 * a surgical change to existing source until its own tests pass is the exact
 * failure that running QA on a second harness was meant to prevent, and with QA
 * on `claude-code` this is one of only two structural brakes left. The other is
 * the guard's path rule, keyed on the `agent_type` the host puts in every
 * PreToolUse payload.
 */
export const QA_NATIVE_TOOLS = ['Read', 'Grep', 'Glob', 'Write', 'Bash'] as const;
