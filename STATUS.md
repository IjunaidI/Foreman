# Foreman — Status

**Updated:** 2026-08-31
**Branch:** `main`, working tree clean — **unpushed commits pending** (`git log --oneline origin/main..HEAD`, then `git push origin main`)
**Phase:** Plans 1 and 2 complete and merged. Next is Plan 3, the ticket modal.
**State:** 91 tests passing, both typechecks clean, all four graphify graphs built.

---

## Start here (resuming a session)

Read `CLAUDE.md` first for the hard constraints, then this file. The design of
record for the current work is
`docs/superpowers/specs/2026-08-29-foreman-store-and-design-gate-design.md`.

**First two minutes:**

1. `git push origin main` — commits are waiting (count them with `git log --oneline origin/main..HEAD`).
2. Verify the hooks actually loaded (see "Hook loading" below). Try a `Write` to
   `.foreman/x.md`; it should be denied.
3. Skim "Next: Plan 3" — that plan has not been written yet, only designed.

**Get running:**

```bash
nvm use 24                       # 24 everywhere; npm 10 on Node 22 fails to install
cd ~/Documents/GitHub/Foreman
npm test                         # 91 tests, all passing
npm run typecheck                # clean

# Build the extension (from inside the Nimbalyst checkout)
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build

# Run the host — the env -u is required, see gotchas
cd ~/Documents/GitHub/nimbalyst/packages/electron
env -u ELECTRON_RUN_AS_NODE npx electron-vite dev
```

**To orient in Foreman's own code**, query the graph before grepping:

```bash
graphify query "how does the board read tickets?" --budget 1500
graphify explain "<full-node-id>"        # most useful for code; ids come from an ambiguous match
graphify path "A" "B" --undirected       # directed by default, often finds nothing without this
```

For **Nimbalyst**, pass the right graph — the default one covers Foreman only:

```bash
SDK=~/.graphify/nimbalyst-extension-sdk/graphify-out/graph.json
graphify explain "PanelHost" --graph "$SDK"
```

Then open the file it points at. The graph gives members and line numbers, never
signatures.

**To see tickets**, create `.foreman/FM-001/ticket.md` in whatever project
Nimbalyst has open. Minimal valid ticket:

```yaml
---
id: FM-001
title: Add session export
stage: ba
created: 2026-08-31T09:00:00.000Z
updated: 2026-08-31T09:00:00.000Z
gates: {}
retry:
  attempt: 0
  limit: 3
---

Export a session as markdown.
```

**An Electron instance may still be running from the last session** with CDP on
port 9222. There is a CDP driver at
`<scratchpad>/drive.mjs` used for visual verification — it takes a JS file and
an optional PNG path. Screenshots proved genuinely valuable here: two real bugs
were caught only by looking at the running app while tests were green.

---

## What exists

| # | Plan | State |
|---|---|---|
| 1 | Shell and brand layer | **complete** |
| 2 | The store: backend module, `.foreman/`, tool contract, gate decision | **complete** |
| 3 | The gate: ticket modal, answers, recall, intake | designed, not planned |
| 4 | The three roles (BA / Engineer / QA) as native subagents | not started |
| 5 | Session spawning, worktree per ticket | not started |
| 6 | The QA loop | not started |

- Spec of record: `docs/spec/foreman-rev2.md` (amendments A1–A10)
- Design for plans 2–3: `docs/superpowers/specs/2026-08-29-foreman-store-and-design-gate-design.md`
- Plan 1: `docs/superpowers/plans/2026-08-29-foreman-shell-and-brand.md`
- Plan 2: `docs/superpowers/plans/2026-08-30-foreman-store.md`

**91 tests, both typechecks clean.** Source layout:

```
extension/src/
  backend.ts          backend module: 8 MCP tools, WITHHELD_FROM_AGENTS
  host.d.ts           hand-written mirror of the host contract we consume
  index.tsx           activate() captures services; panel entry
  store/              frontmatter, ticketSchema, hash, gateDecision, ticketStore
  board/              BoardPanel, StageColumn, TicketCard, GateStamp, Chip,
                      GateThreshold, Masthead, foremanClient, useTickets,
                      stages, transitions, types
  styles/             tokens.css, board.css — all scoped to .foreman-root
```

## Verified live, not just in tests

**Plan 1:** extension loads and appears in the gutter; `aiSupported: false` holds
so nothing intrudes on the panel; Foreman Day recolors the whole app including
the OS title bar; Zilla Slab and IBM Plex Mono render; every ticket is keyboard
reachable with a focus ring; at 900px the board scrolls inside itself while the
document does not.

**Plan 2:** the backend module starts and registers all eight tools; the board
renders tickets read from `.foreman/`, and a file written while the app was open
appears on reload — proving the board is a projection, not a copy; a ticket with
`completeness: complete` and no open questions auto-advances to Dev with a
`PASS auto` stamp visibly lighter than a human `PASS`; a ticket with no
`requirements.md` holds at BA and raises the design gate count; a malformed
ticket shows its file path and parse error and is never dropped; a downed store
shows a banner with a working Retry rather than an empty board.

---

## Next: Plan 3, the ticket modal

**Designed, not planned.** The spec's "The ticket modal" section holds the full
design and was approved; no implementation plan exists yet. Starting Plan 3 means
invoking `superpowers:writing-plans` against that spec section first, the same
way Plan 2 was produced.

Scope agreed: summary + acceptance criteria, open questions with your answers,
and gate actions (approve / send back / waive). Artefact links and worktree info
were explicitly deferred.

The seam is already in place: `BoardPanel` passes `onOpen={() => {}}` to
`StageColumn`. That no-op is what Plan 3 replaces.

Client methods already built and tested, ready for the modal to call:
`getTicket`, `answerQuestion`, `setDesignGate`, `recallTicket`, `createTicket`
in `board/foremanClient.ts`.

Design points that must survive into the plan:
- The scrim covers `.foreman-root` only, never the window — Nimbalyst's gutter
  and top bar stay usable behind it.
- `Approve design` is disabled while any answer is null, and says why.
- `Waive` requires a reason before it commits.
- `Send back to BA` maps to `recall_ticket` in **both** states — at the gate and
  after an auto-advance — because from BA's side they are the same event.

---

## Decisions locked

- **Base:** private Nimbalyst extension `com.foreman`, closed-source, MIT notice preserved in `NOTICE`.
- **Engine:** Claude Code on the Max subscription. `ANTHROPIC_API_KEY` never set. Codex secondary so QA is cross-harness.
- **Memory:** reuse the `nimbalyst-memory` engine as-is; Foreman builds only typed handoffs.
- **Roles:** native Claude Code subagents + hooks + skills before any bespoke orchestration.
- **Identity:** job-ticket manila, stamp-pad indigo `#3B3A8F`, Zilla Slab + IBM Plex Mono, the gate stamp as the signature.
- **The design gate is by exception** (amends spec §4 step 3). BA runs on submit and auto-advances when it asserts completeness with no unanswered questions. Silence never advances a ticket — `completeness: complete` must be present.
- **Tickets are files on disk.** `.foreman/<id>/`, one markdown file per role, committed. Git history is the audit trail.
- **The backend module is the only writer** of `ticket.md`.

## The one open security gap

**Nothing currently enforces the gate.** `callBackendTool` reaches only tools
registered via `registerMcpTools`, so every tool must be registered — which means
anything the panel can call, an agent can call. Registration is *not* a boundary.

`WITHHELD_FROM_AGENTS` in `backend.ts` names the four tools no agent may call:
`answer_question`, `set_design_gate`, `recall_ticket`, `advance_stage`. They are
withheld only once the roles plan delivers both:

1. Role subagents whose `tools:` allowlists omit them.
2. A `PreToolUse` hook denying those four names and `Edit`/`Write` on `.foreman/**`.

Until then any session could approve its own gate or edit `ticket.md` directly.
**This is the most important thing Plan 4 must deliver and should not slip past it.**

## Known constraints

- **Node 24 everywhere** (`nvm use 24`). npm 10.9.3 on Node 22 fails Foreman's install with an arborist crash.
- **The panel never owns host chrome** — title bar, gutter, project rail, window frame stay Nimbalyst's. Foreman states its own name via an in-canvas masthead.
- **Typography cannot reach host chrome.** The theme system carries 20 colors only. Serif is panel-scoped; the chrome stays system-sans. Accepted as a deliberate chrome-vs-canvas split.
- **The board does not watch the filesystem.** It loads on mount and on `reload()`. A ticket changed by an agent while the board is open needs a manual Retry. Worth adding once agents actually write during a session.

## Still to do, carried over

- **The host patch for launching into Foreman is NOT done.** Design is settled and the change is one line — the predicate at `App.tsx:921` currently reads `getPanelById(panelId)?.placement === 'sidebar'`; allowing `'fullscreen'` is the whole edit. It needs a `host-patches/` directory with the diff and a `CHANGELOG.md` for reapplication after upstream updates. Independent of every plan; can land any time.
- **Three agent-facing tools are declared in the design but not built**: `ask_question`, `write_impl_notes`, `write_test_report`. Nothing calls them until agents exist, so they land with Plan 4.
- **The branch is unmerged** at 15 commits. Plans 1 and 2 are both on it.

## Environment gotchas found the hard way

- **`ELECTRON_RUN_AS_NODE=1`** is set in VS Code integrated terminals. It makes the Electron binary run as plain Node, so the app dies at startup on `electron.app` being undefined. Always launch with `env -u ELECTRON_RUN_AS_NODE`.
- **Never restart Electron while the old instance is shutting down.** The single-instance lock makes the new process exit immediately with an empty renderer. Wait for the process to disappear first.
- **`enablement.default` must be `"disabled"`** — the only value the SDK supports (`permissions.ts:82`). `"enabled"` silently stops the backend module from starting, surfacing only as "Backend tool not available to this extension".
- **Two React copies break every hook test.** `extension/` has its own `node_modules`. `vitest.config.ts` aliases and dedupes `react`/`react-dom` to the root copy.
- **The root `tsconfig.json` needs `"node"` in `types`** — `["vitest/globals"]` alone excludes Node types so `node:fs/promises` will not resolve. The extension's own tsconfig excludes test files; it is for the build only.
- **`@nimbalyst/extension-sdk` must be linked into this repo** (`npm i -D file:../nimbalyst/packages/extension-sdk`). The build runs from Foreman's real path, so Node resolves up Foreman's tree and never reaches Nimbalyst's `node_modules`.
- **The SDK needs building before first use**: `npm run build --workspace=@nimbalyst/extension-sdk`.
- **Use fontsource `latin-*` entrypoints.** The unscoped ones inline every subset as base64 and push the built CSS from 275kB to 581kB.

## Corrections to earlier claims

- **Foreman is probably NOT in the built-in trust domain.** Earlier notes (and spec A8) said the symlink into `packages/extensions/` gets built-in trust with auto-granted backend modules. `isBuiltinExtensionPath` compares against the resolved real path, which for our symlink is `~/Documents/GitHub/Foreman/extension` — outside the builtin dir. The module started anyway once `enablement.default` was valid, so this was never actually resolved. **Treat A8's auto-grant claim as unverified.**
- **`host.d.ts` was wrong once already.** `storage.get` is synchronous, not a promise, and the tests mocked the same wrong shape so they passed while the panel crashed. **When adding a member, copy the real signature from `packages/extension-sdk/src/types/panel.ts` rather than inferring it.**

## Project skills and hooks (`.claude/`)

Two skills, encoding the two things that were most repetitive and most
error-prone:

- **`verifying-host-contracts`** — read the real signature from
  `packages/extension-sdk/src/types/` before calling, mocking, or typing any
  host API. Carries a table of the four contract mistakes already made and what
  each one cost.
- **`running-foreman`** — the build → launch → verify loop, the four traps
  (`ELECTRON_RUN_AS_NODE`, the single-instance lock, manifest-vs-panel changes,
  slow hydrate), and a table mapping what you see on the board to where the
  failure is. Ships `cdp.mjs`, a tested CDP driver:
  `node .claude/skills/running-foreman/cdp.mjs open-board out.png`.

**`graphify`** — vendor skill (v0.9.53, `graphifyy` on PyPI, CLI at
`~/.local/bin/graphify`). The Foreman knowledge graph is built and current:
`graphify-out/graph.json`, 420 nodes / 679 edges / 56 files, covering all of
Plan 1 and Plan 2. `graphify-out/` is gitignored; `.graphifyignore` keeps
graphify's own vendor docs out of the graph.

Verified working 2026-08-31: `query`, `explain`, and `path` all return correct
scoped results against known ground truth. Operational gotchas and the semantic
pass command are recorded in `CLAUDE.md` under "graphify".

**Nimbalyst is now indexed too — as three separate graphs, not one.** A single
monorepo graph would have been ~35k nodes across 4,826 files, and `query`
truncates badly even at Foreman's 420. Splitting by package keeps each one
useful:

| Graph | Covers | Nodes | Build time |
|---|---|---|---|
| `graphify-out/` *(default)* | Foreman | 419 | — |
| `~/.graphify/nimbalyst-extension-sdk/` | host contracts | 606 | 1.4s |
| `~/.graphify/nimbalyst-electron/` | panels, hooks, backend routing | 18,473 | 37s |
| `~/.graphify/nimbalyst-runtime/` | providers, sessions, storage | 9,599 | 17s |

All built with `--code-only` (local AST, no LLM, no API key) and `--out` so
nothing lands inside the Nimbalyst checkout — that clone stays clean for upstream
merges. Rebuilding any of them is free and takes seconds; the exact commands are
in `CLAUDE.md`.

Verified against the two questions that caused real bugs. `graphify explain
"PanelHost" --graph "$SDK"` lists nine methods and **`callBackendTool` is not
among them** — one command, versus the afternoon it actually cost. `explain
"findOwnedBackendTool" --graph "$EL"` returns the `AIService.ts:L4296` →
`findBackendTool()` chain that took several greps to trace.

**The graph locates declarations; it does not give signatures.** It reports
`ExtensionStorage.get()` at `panel.ts:L631` but not that `get` is synchronous —
the bug that shipped. `verifying-host-contracts` now says: use the graph to find
the line, then read the file. The rule did not change; the lookup got faster.

Community names on the Nimbalyst graphs are unlabeled ("Community 94") because
labeling costs LLM calls and `explain`/`path` do not use names. Foreman's labels
were refreshed 2026-08-31 (26 communities).

Five hooks total. Three are ours, pipe-tested against real stdin payloads:

| Hook | Event | Behaviour |
|---|---|---|
| `verify.sh` | Stop | If anything under `extension/` changed, run tests and typecheck; block with the failing output if either fails. Silent no-op (~0.5s) otherwise. |
| `guard-foreman-store.sh` | PreToolUse `Write\|Edit` | Deny direct edits to `.foreman/**`, pointing at the store tools instead. |
| `check-env.sh` | SessionStart | Warn loudly if `ANTHROPIC_API_KEY` is set. |

Two are graphify's, added by its installer and merged cleanly with ours:
`graphify hook-guard search` on `Bash|Grep` and `graphify hook-guard read` on
`Read|Glob`. Both inject guidance rather than blocking, and `graphify` resolves
on PATH in a hook shell via `~/.zshrc:10`.

Graphify **also installs git hooks** — `.git/hooks/post-commit` and
`post-checkout` — which rebuild the graph in the background after every commit
and checkout (log: `~/.cache/graphify-rebuild.log`). So the graph stays current
on its own; `graphify update .` is rarely needed by hand. These are git hooks,
not Claude Code hooks — do not confuse a rebuild message in Bash output for
evidence that the Claude Code hooks are loaded.

The rebuild log occasionally reports that community names drifted
("renamed N community(ies) by their hub"). Refresh them with
`graphify label . --backend=claude-cli --max-concurrency=1` — the backend flag
is required, see CLAUDE.md.

**`guard-foreman-store.sh` matches Edit and Write only.** A Bash heredoc into
`.foreman/` still gets through. It is half the enforcement; the other half is the
subagent tool allowlists in the roles plan. Do not mistake it for a complete
boundary.

**Hook loading — verify, do not assume.** All five are pipe-tested and
schema-valid, but they never loaded in the session that created them: `.claude/`
did not exist at that session's start, so the settings watcher never picked it
up. A fresh session should load them, since `.claude/` is now committed and
present from the outset.

**Confirm it in the first minute** rather than trusting it — attempt a `Write`
to `.foreman/anything.md`. It should be **denied**. If the write succeeds, the
hooks are not loaded: open `/hooks` once to reload config.

Watch out for one false positive: `[graphify hook] launching background rebuild`
appearing in Bash output proves nothing about Claude Code hooks — that message
comes from graphify's **git** `post-commit` hook. It misled me once.

## Housekeeping

- `README.md` carried an uncommitted edit predating this work ("A new beginning" vs the original "A one-stop solution for all problems"), swept into commit `ca67ac0` by a `git add -A`. Revert it out if it should stand alone.
- The app's theme was switched to Foreman Day during verification. Change it back in the theme picker if you want monokai.
- Test tickets seeded into `~/Documents/GitHub/CCAR-P/.foreman/` during verification were removed; that repo's `git status` is clean.
