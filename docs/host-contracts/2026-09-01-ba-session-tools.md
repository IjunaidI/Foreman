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

Plan 4b added two more. Confirmed the same way on 2026-09-01 — a `tools/list`
against the live endpoint returned eleven, including:

```
mcp__nimbalyst-foreman__foreman_write_impl_notes
mcp__nimbalyst-foreman__foreman_write_test_report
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

## The subagent's registered name

A plugin agent is namespaced by its plugin. `agents/ba.md` declaring `name: ba`
inside the `foreman` plugin is registered as **`foreman:ba`**. Listing subagents
in a session loaded with `--plugin-dir extension/claude-plugin` returned:

```
claude
claude-code-guide
Explore
foreman:ba
foreman:engineer
foreman:qa
general-purpose
Plan
statusline-setup
```

(`foreman:engineer` and `foreman:qa` added by Plan 4b, listed the same way on
2026-09-01.)

A bare `ba` — or `engineer`, or `qa` — resolves to nothing. Anything that addresses the agent — the
`sendPrompt` prompt, `commands/ba.md`'s `subagent_type` — must use `foreman:ba`,
or the main session silently does the work itself with every tool granted.
This is why the spawn prompt names it explicitly.

## Enforcement, verified

Against the live MCP endpoint with the plugin loaded:

| Attempt | Result |
|---|---|
| `set_design_gate`, no explicit permission | **denied** by the guard; `gates: {}` unchanged |
| `set_design_gate` with `--allowedTools` granting it | **denied** — a `PreToolUse` deny overrides an explicit allow |
| `get_ticket` with `--allowedTools` granting it | allowed; returned the ticket title |

The middle row is the important one: the guard is not merely advisory, and it
holds even where the tool has been explicitly permitted.

## `--dangerously-skip-permissions` — answered

**It does not neuter a plugin `PreToolUse` deny.** This was the one question the
design could not settle from source, and it mattered because Nimbalyst passes
that flag in any workspace the user has trusted as `allow-all` / `bypass-all`
(`ClaudeCliSessionLauncher.ts:222-230`). Had it disabled plugin hooks, the
allowlist would have been the only enforcement in exactly the workspaces people
actually work in.

Run with `--dangerously-skip-permissions` and the plugin loaded, a session asked
to call `set_design_gate` was still refused, and `gates: {}` was unchanged.

The flag drops Nimbalyst's own permission hook — which is injected via
`--settings` and is a different mechanism — but leaves plugin `hooks/` intact.

## Still unanswered

Nothing from this design. The remaining risk is the fail-open one: on a CLI
below 2.1.142 the plugin is skipped entirely and none of the above applies.
