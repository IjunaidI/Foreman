# BA session host contracts — observed 2026-09-01

Every value below was **observed from a running system**, not inferred. Re-verify
after any Nimbalyst or Claude CLI upgrade. The one prediction is flagged as such.

## Claude CLI version

```
2.1.228 (Claude Code)
```

Above the 2.1.142 floor, so `--plugin-dir` is supported and extension plugins
load. Below that floor Nimbalyst skips them with only a console warning
(`ClaudeCliSessionLauncher.ts:107-113`) and BA would run with no allowlist and no
hook, with the board looking entirely normal.

Note the shell: `claude` in an interactive shell is a **function** wrapping
`claude-auto-retry`. The real binary is `~/.local/bin/claude`. `claude --version`
from a non-interactive shell fails with `command not found: node`.

## The MCP endpoint

Nimbalyst serves each extension's backend tools on its own endpoint and names the
server `nimbalyst-<extensionShortName>` (`mcpWorkspaceResolver.ts:486`).
`extensionShortNameFromId('com.foreman')` returns `foreman`, so:

- endpoint: `http://127.0.0.1:<port>/mcp/ext/foreman?workspacePath=<encoded>`
- server name: `nimbalyst-foreman`
- port + bearer token: `<userData>/mcp-endpoint.json`, written for the `nim` CLI

A direct `tools/list` against that endpoint returned the eight registered tools
as `foreman_<tool>` — the dot in `foreman.get_ticket` replaced with an
underscore by `sanitizeToolName` (`httpServer.ts:355`).

## Foreman MCP tool names, verbatim

Printed by a real `claude -p` session pointed at that endpoint:

```
mcp__nimbalyst-foreman__foreman_advance_stage
mcp__nimbalyst-foreman__foreman_answer_question
mcp__nimbalyst-foreman__foreman_create_ticket
mcp__nimbalyst-foreman__foreman_get_ticket
mcp__nimbalyst-foreman__foreman_list_tickets
mcp__nimbalyst-foreman__foreman_recall_ticket
mcp__nimbalyst-foreman__foreman_set_design_gate
mcp__nimbalyst-foreman__foreman_write_requirements
```

The hyphen in the server name is preserved in the tool name.

### `ask_question`, confirmed after it was built

`ask_question` did not exist at the first probe. After Task 3 added it, the
endpoint was re-queried and returned `foreman_ask_question`, making the full
name `mcp__nimbalyst-foreman__foreman_ask_question` — as the rule predicted.
Every name in this document is now observed.

## `${CLAUDE_PLUGIN_ROOT}`

**Resolves.** Verified with a throwaway plugin loaded via `--plugin-dir` whose
`hooks/hooks.json` referenced `${CLAUDE_PLUGIN_ROOT}/hooks/probe.sh`:

```
HOOK_FIRED=yes
CLAUDE_PLUGIN_ROOT=<the plugin directory, absolute>
```

Three things this settles at once, all of which Task 4's enforcement depends on:

1. A plugin loaded via `--plugin-dir` **does** get its `hooks/` loaded.
2. `${CLAUDE_PLUGIN_ROOT}` expands to the plugin's absolute directory.
3. A `permissionDecision: "deny"` from a plugin hook **is honoured** — the probe
   denied a `Write` and the tool call was blocked.

## Still unanswered

Whether `--dangerously-skip-permissions`, which Nimbalyst passes in a workspace
trusted as `allow-all` / `bypass-all`, neuters a plugin `PreToolUse` deny. The
probe above ran without that flag. Task 8 answers it.
