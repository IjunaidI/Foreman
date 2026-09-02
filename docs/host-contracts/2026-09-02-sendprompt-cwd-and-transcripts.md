# `sendPrompt`, working directories, and where the CLI transcript lives — observed 2026-09-02

Read from the Nimbalyst source (copied out through Terminal.app, because the
checkout is TCC-blocked from the agent shell) and from transcripts on disk.
Every value below was read, not inferred. Re-verify after a Nimbalyst upgrade.

## `sendPrompt` cannot set a working directory

`ExtensionAIService.sendPrompt` in `packages/extension-sdk/src/types/extension.ts`
takes exactly `{ prompt, sessionName?, provider?, model? }` and resolves with
`{ sessionId, response }` when the session finishes. There is no `cwd`, no
`additionalDirectories`, no callback.

The launcher underneath has both. `LaunchClaudeCliSessionInput` in
`packages/electron/src/main/services/ai/ClaudeCliSessionLauncher.ts:125-165`
accepts `cwd?: string` ("Defaults to `workspacePath`") and
`additionalDirectories?: string[]` (forwarded as `--add-dir`). Neither is
reachable from an extension.

**Consequence for A13:** an agent session always starts in the workspace. A
role that must work in a worktree is told the path in its prompt and enforced
by the guard, not by the process's cwd. Exposing `cwd` through `sendPrompt`
would be a one-field host patch; it is not required and is not planned.

## The Nimbalyst session id is the CLI session id

The launcher passes Nimbalyst's `sessionId` to the CLI as `--session-id`
(`ClaudeCliSessionLauncher.ts:181-200`), and `claudeCliJsonlPath.ts:36` says so
in the type: *"The CLI session id (equals the Nimbalyst session id when it's a
UUID)."* The `sessionId` that `sendPrompt` resolves with is therefore the name
of the transcript file. It is only known **after** the run, which is why the
live feed matches on prompt text during a run and on session id afterwards.

## Where the transcript is

`resolveClaudeCliJsonlPath` (`claudeCliJsonlPath.ts:41-49`):

```
<configDir>/projects/<encodeClaudeProjectDirName(cwd)>/<sessionId>.jsonl
```

- `configDir` is the CLI's own resolution: `CLAUDE_CONFIG_DIR` if set, else
  `~/.claude`.
- `encodeClaudeProjectDirName(cwd)` is `cwd.replace(/[^a-zA-Z0-9]/g, '-')`
  (`claudeCliJsonlPath.ts:27-29`). `/Users/x/Documents/GitHub/CCAR-P` becomes
  `-Users-x-Documents-GitHub-CCAR-P`.
- `cwd` is the workspace path for every session Foreman starts (see above).

Observed on disk for the Engineer session Nimbalyst launched on 2026-09-01
(`~/.claude/projects/-Users-mohammadjunaid-Documents-GitHub-CCAR-P/f7e26e3d-….jsonl`):

- Line 1 is `{"type":"queue-operation","operation":"enqueue",…,"content":"Use the foreman:engineer subagent to implement Foreman ticket FM-001."}` — **the exact prompt Foreman sent**, so a transcript can be matched to a ticket and role by reading its first line.
- The main file holds only the delegating session: 10 assistant lines, 8 user lines.
- **The subagent's work is in a sibling directory:**
  `<sessionId>/subagents/agent-<id>.jsonl`, with `agent-<id>.meta.json` beside it
  carrying `{"agentType":"foreman:engineer","description":"Implement FM-001",…}`.
  That file had 113 assistant lines including every `Read`, `Bash`, `Edit` and
  MCP tool call. A feed that reads only the main file shows nothing useful.
- Assistant lines are `{"type":"assistant","timestamp":…,"sessionId":…,"agentId":…,"message":{"role":"assistant","content":[{"type":"text",…}|{"type":"tool_use","name":…,"input":…}]}}`.

## Providers and keys

`extensionPromptRequiresConfiguredApiKey` (`aiServiceUtils.ts:243-245`) returns
`false` only for `claude-code` and `openai-codex`. Every other provider on the
`sendPrompt` bridge requires a host-configured API key. Foreman passes
`claude-code` and a test asserts it; this is the host-side confirmation that
constraint 1 holds on that path.

## `getTaskStatus` is not a progress API

It reports the status of the session the **voice agent** is driving, and
returns `null` otherwise (`extension.ts:1192-1202`). Not usable for a Foreman
run.
