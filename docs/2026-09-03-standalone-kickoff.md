# Foreman goes standalone — kickoff for the next session

**Date:** 2026-09-03. **Decision made, not open for debate:** Foreman leaves the
Nimbalyst extension host and becomes its own desktop app. Desktop only. Foreman
owns the whole window, every surface, and every word on it.

Read `CLAUDE.md` and `STATUS.md` first, then this file. Where they disagree with
this file, this file wins — updating them is part of the work below.

## Why (so nobody re-litigates it)

- Foreman consumes six host things: `sendPrompt`, `callBackendTool`,
  `registerMcpTools`, `workspacePath`, storage, theme, plus the `claudePlugin`
  contribution. `extension/src/host.d.ts` is the entire contract, 60 lines.
- Every workaround in the 8b design exists because of a host limit: `sendPrompt`
  has no cwd and resolves only when the session ends; the backend cannot start
  sessions so autopilot lives in the panel; tools are withheld by allowlist
  because the host cannot tell callers apart; the feed tails `~/.claude` by
  escaping paths. Upstream main on 2026-09-03 still has no cwd on `sendPrompt`.
- Upstream moved 149 commits in two weeks and we were 82 behind. The host
  already broke us once (`ExtensionStorage.get` is synchronous). The
  `docs/host-contracts/` folder and the `verifying-host-contracts` skill are
  the cost of staying, written down.
- Plan 10 (the face) and A14 (plain language on every surface) cannot be done
  inside chrome we do not own.
- What we would keep by staying — collab, remote, mobile — is a client for
  Nimbalyst's hosted Cloudflare relay (separate AGPL repo). Not ours in either
  case. A read-only remote board over `.foreman/` is a later, small feature.

## What is reused (all of it) and what is discarded

| Keep, moved with `git mv` | Lines |
|---|---|
| `extension/src/store/` | 2,821 |
| `extension/src/board/` (five files swap a host call for IPC) | 3,954 |
| `extension/src/styles/` | 795 |
| `extension/claude-plugin/` (agents, hooks, guard) | 543 |
| `extension/src/backend.ts` → a main-process module | 238 |
| all tests, all specs, all plans, `~/foreman-demo`, graphify graphs | |

Discard: `extension/src/index.tsx`, `extension/src/host.d.ts`,
`extension/manifest.json`, the symlink at
`~/Documents/GitHub/nimbalyst/packages/extensions/foreman`.

## The one boundary that matters when copying from Nimbalyst

Nimbalyst is MIT. Copy files, record them in `NOTICE`, own them from then on.

**Copy** `packages/runtime/src/ai/server/providers/claudeCode/` — the helper
folder, ~3,700 lines, shallow imports. It holds the knowledge we would
otherwise lose days rediscovering:

- strip `ANTHROPIC_API_KEY` (and `OPENAI_API_KEY`) from process env, login-shell
  env, and settings env before spawning
- set `CLAUDE_CODE_ENTRYPOINT=cli`; without it the SDK is classed third-party
  and Max users hit rate limits
- resolve `pathToClaudeCodeExecutable` explicitly (asar cannot find the
  per-platform native binary)
- load the login shell's PATH (a macOS GUI app starts without it; agents then
  cannot find git or npm)
- disable the 300 s MCP idle watchdog for in-process servers
- `subagentDrain.ts` — our roles are subagents; read it before writing the feed
- `abnormalExit`, `spawnCrashDiagnostics`, `streamStallWatchdog`,
  `streamClosedRecovery` — copy as-is
- the 2026-09 fix that keeps background shell commands alive past five minutes
- `claudeKeychain` — only matters if `CLAUDE_CONFIG_DIR` is set; backend.ts reads it

Leave behind in that folder: `askUserQuestion`, `immediateToolDecision`,
`taskListReconstruct`, `enterpriseMcpConfig`, `ClaudeCodeTranscriptAdapter`,
`turnPrologue/Epilogue/State` (chat-only).

**Do not copy** `ClaudeCodeProvider.ts` (4,200 lines welded to SessionManager,
SQLite repositories, three permission services, HistoryManager). Do not copy
the runtime, the electron package, collab-*, ios, android. That is the fork by
another door, and "strip it later" has no green state.

**Read as reference only:** `packages/electron/package.json` `build` block
(asarUnpack and extraResources for the SDK binary, entitlements),
`packages/electron/src/main/services/GitWorktreeService.ts` for 8b,
`sdkOptionsBuilder.ts` for how `query()` is called.

Copy from an up-to-date checkout without moving the one the extension still
builds against:

```bash
cd ~/Documents/GitHub/nimbalyst && git fetch origin
git worktree add ../nimbalyst-latest origin/main
```

`~/Documents/GitHub/nimbalyst` stays pinned until cutover.

## Order of work — four plans, each merged to main before the next

Working style, unchanged: inline, no subagents, merge after each plan, friction
is a defect. Plans are written docs in the shape of
`docs/superpowers/plans/2026-09-02-foreman-autopilot.md` (numbered steps, each
with the test first, the exact command to run, and what its output must say).
Superpowers is uninstalled; that shape is now described here, not by a skill.

**Before anything: push.** Nothing has ever reached the remote.
`git log --oneline origin/main..HEAD` then push `main` and this branch.

### S1 — Spike (time box: one day; a branch; no Electron)

Prove the only risky part with a script, before any shell code exists.

- `app/spike/run-ba.ts`, run with `tsx`. Calls `query()` from
  `@anthropic-ai/claude-agent-sdk` (pin the exact version Nimbalyst pins;
  check `nimbalyst-latest/packages/runtime/package.json`).
- `cwd` = a fresh git worktree of `~/foreman-demo`.
- `plugins` → `extension/claude-plugin` (the BA agent and the PreToolUse guard).
- `mcpServers` → one in-process server from `createSdkMcpServer` wrapping
  `list_tickets`, `create_ticket`, `write_requirements` from `store/` directly.
  `allowedTools` grants exactly those.
- env built the copied way: keys stripped, entrypoint `cli`, shell PATH loaded,
  executable path resolved.
- stream every SDK message to stdout as it arrives.
- **Pass:** BA writes a ticket file with a `completeness` field into the
  worktree's `.foreman/`, on the Max login, with no API key anywhere.
- **Fail:** write what happened to `STATUS.md`, delete the branch, stop. The
  extension still works; a day was spent.

Wire `graphify update .` after it lands so the graph sees `app/`.

**Result (2026-09-03): passed.** Four runs; the findings that change S2 are in
`STATUS.md` under "Verified live for S1". The two that matter most: the role
runs as the session's main-thread agent (`agent: 'foreman:ba'`), not as a
subagent behind the Agent tool, because an in-process MCP server is only
serviced while the query's turn is alive; and `strictMcpConfig: true` is what
keeps the person's own MCP servers out of a role's session.

### S2 — Shell to parity

Write the plan doc first, then execute it. Contents:

- `app/main/` — Electron main: one `BrowserWindow`, `app/main/store/` (moved
  `backend.ts` tools as plain functions), `app/main/session/` (the copied
  helper folder plus a Foreman runner of a few hundred lines: cwd, plugins,
  hooks, per-role MCP server built from the role's tool list — this replaces
  `WITHHELD_FROM_AGENTS` allowlists with construction; keep the PreToolUse
  guard as defense in depth).
- `app/renderer/` — the moved `board/` and `styles/`. `foremanClient.ts` calls
  IPC instead of `callBackendTool`; `agentSession.ts` asks main to start a run
  and subscribes to a message stream instead of `sendPrompt`; the feed reads
  the stream, not transcripts. `useAutopilot` moves to main so it survives the
  window.
- `app/preload.ts` — the IPC surface, typed, small.
- electron-vite + electron-builder config lifted from Nimbalyst's `build`
  block, trimmed to one app. Dev run first; packaging is its own step.
- Parity check on `~/foreman-demo`: create a ticket, watch it reach Review
  unattended, force a QA FAIL and watch it loop. 388 tests still green.

### S3 — Cutover and reference cleanup (the drift-removal plan)

One plan whose job is that nothing in the repo points at Nimbalyst except
`NOTICE`. Concretely:

- delete `extension/` and the symlink in the Nimbalyst checkout; the pinned
  checkout can then be pulled forward or removed.
- `CLAUDE.md`: rewrite. Constraints 2, 3, 4, 7 go (they exist only inside host
  chrome). Keep 1, 5, 6, 8, 9. Add: SDK version pinned exactly, bumped
  deliberately, diffing `nimbalyst-latest`'s helper folder when we do; the env
  rules above; per-role MCP servers are the tool boundary. Remove the Nimbalyst
  dev loop, the four-graphs section for the Nimbalyst graphs, the reuse
  section. Repo layout reflects `app/`.
- `STATUS.md`: new "Start here", new phase table, host gotchas moved to a
  "History" section or dropped.
- `.claude/skills/running-foreman/SKILL.md`: rewrite for `npm run dev` in this
  repo. `.claude/skills/verifying-host-contracts/`: delete; its lesson (find
  the line, then read it) moves into `CLAUDE.md` as one sentence about the SDK.
- `docs/host-contracts/` → `docs/archive/host-contracts/` with a one-line
  README saying they described the extension era.
- `docs/superpowers/{plans,specs}` → `docs/plans`, `docs/specs` with `git mv`;
  fix every link that names the old path.
- `~/.graphify/nimbalyst-*` graphs: leave on disk, drop from `CLAUDE.md`.
- memory: update `ba-subagent-needs-mcp-permission-grants` (still true, now
  phrased for the runner); remove anything about extension linking.
- `NOTICE`: list the copied helper files under Nimbalyst's MIT.
- spec: add amendment A16 recording this decision in the same voice as A11–A15,
  and mark A3 (reuse nimbalyst-memory) superseded.
- `package.json`, `vite.config.ts`, `tsconfig.json`: no `@nimbalyst/*`.
- Final check that must be in the plan: `grep -ri nimbalyst` across the repo
  returns only `NOTICE`, `docs/archive/`, and the spec's history.

### Then Plan 8b — worktrees, on the new shell

Take the uncommitted `docs/superpowers/plans/2026-09-03-foreman-worktrees.md`
(commit it now so it is not lost). Its store and board sections survive. Its
session section shrinks to "pass the worktree as `cwd`". Its guard section
shrinks to defense in depth. Read Nimbalyst's `GitWorktreeService.ts` before
writing the store side.

## Hard rules that carry over unchanged

1. Never set `ANTHROPIC_API_KEY`. Anywhere. Now also: strip it from every env
   we spawn with.
2. Pipeline logic stays out of components (`board/types`, `stages`,
   `transitions` stay pure).
3. `NOT_VERIFIED` is a first-class verdict.
4. Silence never advances a ticket.
5. Friction is a defect; every human step needs a written reason.

## Mode for the session that reads this

Start in **normal mode**. S1 is a spike that must run, and plan mode is
read-only. After S1 passes, plan mode is fine for writing S2: it saves its
document under `~/.claude/plans/`, so copy the result into the repo's plans
directory and commit it before executing, so the plan survives the session
and the merge. Then execute it inline.
