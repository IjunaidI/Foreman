# Codex and subagent identity — observed 2026-09-01

Two questions Plan 4b could not answer from the spec. Both were settled against a
running system, not inferred. Re-verify after any Nimbalyst or Claude CLI upgrade.

---

## 1. Codex has none of Foreman's enforcement

Spec §4 step 5 says QA runs on Codex "so Claude does not grade its own work".
That is overridden in Plan 4b. Four findings, in the order they matter.

### `--plugin-dir` is Claude-only

The `claudePlugin` contribution is what loads `agents/*.md` (the tool
allowlists) and `hooks/guard-store.sh` (the withheld-tool deny). It reaches the
CLI as `--plugin-dir`, and only two files in Nimbalyst ever pass it:

```
packages/electron/src/main/services/ai/claudeCliSpawnConfig.ts:150,317,319,322
packages/electron/src/main/services/ai/ClaudeCliSessionLauncher.ts:296,301,307,333
```

Both are the Claude CLI path. **There is no Codex equivalent.** A Codex session
loads no Foreman plugin, so it has no allowlist and no guard.

### But Codex does get the MCP tools

`OpenAICodexProvider` loads MCP servers like any other provider —
`mcpConfigService.getMcpServersConfig({ workspacePath })` at
`OpenAICodexProvider.ts:1081`, fed into `buildCodexConfigOverrides(mcpServers)`
at `:1150`, which writes them to `configOverrides.mcp_servers`. Per-extension
servers are keyed provider-agnostically as `nimbalyst-<shortName>`
(`mcpTopology.ts:307`), so `nimbalyst-foreman` is offered to Codex the same as
to Claude.

**Net effect: a QA agent on Codex would see all eight Foreman tools — including
`set_design_gate` and `advance_stage` — with nothing withholding them.** QA
stamping its own gate is the exact failure the pipeline exists to prevent, so
routing QA through Codex would have opened a strictly larger hole than the one
cross-harness independence was meant to close.

### Codex's own hook facility is not reachable by an extension

Codex does support `PreToolUse` hooks, but only via
`configOverrides.hooks`, which is:

- gated on `this.transport === 'sdk'` — the legacy transport; the default is
  `app-server` (`OpenAICodexProvider.ts:2060`)
- built by Nimbalyst from `preEditHookScriptPathResolver`, hardcoded to a single
  `^apply_patch$` matcher for pre-edit snapshots

There is no contribution point for an extension to add one.

### Codex is not signed in on this machine

```
$ ls -1 ~/.codex
goals_1.sqlite  installation_id  logs_2.sqlite  memories_1.sqlite
queue_1.sqlite  skills  state_5.sqlite  tmp
```

No `auth.json`. The provider runs a pre-flight auth gate before spawning
(`OpenAICodexProvider.ts:1158-1178`) and yields
`Sign in to OpenAI Codex to continue.` rather than a session.

No API key is *required* — `extensionPromptRequiresConfiguredApiKey` returns
false for Codex as well as Claude Code, verbatim:

```ts
export function extensionPromptRequiresConfiguredApiKey(provider: AIProviderType): boolean {
  return provider !== 'claude-code' && provider !== 'openai-codex';
}
```

Both authenticate through their own signed-in CLI/app session. Codex simply has
not been signed into.

**Conclusion: QA runs on `claude-code`.** Revisit if and only if Codex sign-in
happens *and* a Codex-side enforcement path appears.

---

## 2. A `PreToolUse` payload names the calling subagent

This is the good news, and it changes what the guard can do.

Captured from a real session with a throwaway plugin whose hook wrote its stdin
to disk. **Complete top-level key list, verbatim:**

```
agent_id          ab8eab21a964fdf3e
agent_type        probe:scribe
cwd               /Users/mohammadjunaid/Documents/GitHub/Foreman
effort            {"level": "xhigh"}
hook_event_name   PreToolUse
permission_mode   default
prompt_id         3d82fc24-1421-476a-942d-83a27ba0b9dd
session_id        13b06e01-2820-4aa0-b794-e06af3526208
tool_input        {"file_path": "/tmp/probe-target.txt", "content": "probe\n"}
tool_name         Write
tool_use_id       toolu_0143vqiRt6Vqjj8Mp4wMyJbg
transcript_path   /Users/mohammadjunaid/.claude/projects/…/13b06e01-….jsonl
```

`agent_type` carries the **namespaced** agent name — `probe:scribe`, the same
`<plugin>:<name>` form the Task tool uses. For Foreman that means `foreman:ba`,
`foreman:engineer`, `foreman:qa`.

### And it is absent for the main session

The same probe, re-run asking the main session to do the write itself rather
than delegating:

```
agent_type present: False
agent_type value  : None
tool_name         : Write
```

**The key is absent, not empty.** So the two cases are cleanly distinguishable:

| Caller | `agent_type` |
|---|---|
| A plugin subagent | `"<plugin>:<name>"` |
| The main session | key absent |

### What this means for QA

A guard rule keyed on `agent_type` is precise in both directions: it fires for
exactly one role and leaves the main session — and every other agent —
untouched. So **QA's writes can be scoped to test paths**, which is what makes
"QA does not edit the code it is tested against" a structural rule rather than
a line in a prompt.

Plan 4b Task 7 takes this branch: `guard-store.sh` denies a `Write` from
`foreman:qa` whose target does not look like a test file.

Two limits worth stating plainly:

- **The path patterns are a convention, not a proof.** A repo that keeps tests
  somewhere unusual will see QA denied a legitimate write. That failure is loud
  and safe — QA reports the deny and marks the criterion `not_verified` — which
  is the correct direction to fail. A false *allow* would be silent.
- **This is not a sandbox.** QA still holds `Bash`, and a determined agent could
  write through a shell. The Bash rule added in the same task covers `.foreman/`
  but does not attempt to police every write a shell can make; parsing shell
  reliably in a hook is not something worth attempting.

## Method

Both findings used the same throwaway-plugin technique as Plan 4's Task 1: a
plugin directory outside the repo, loaded with `--plugin-dir`, whose hook writes
its stdin to a file and returns a `deny`. `claude` in an interactive shell is a
function wrapping `claude-auto-retry`; the real binary is `~/.local/bin/claude`.
The working directory must be the Foreman repo — CCAR-P and the Nimbalyst
Tutorial directory are TCC-restricted and die with `EPERM`.
