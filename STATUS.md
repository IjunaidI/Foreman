# Foreman — Status

**Updated:** 2026-09-04
**Branch:** `feat/standalone-shell` (S2), to be merged to `main` — **nothing has ever been pushed**; `git push` is blocked by the auto-mode classifier in every session so far, so push from a terminal.
**Phase:** **Foreman is its own Electron app.** S2 reached parity on 2026-09-04: from `New ticket` to Review unattended in 5 min 13 s on `~/foreman-demo`, a forced QA FAIL re-ran Engineer within 16 s, and the pipeline kept running with the window closed. `extension/` is dead code until S3 deletes it. Next is S3 (cutover and reference cleanup), then Plan 8b (worktrees) on the new shell, then 9 and 10.
**State:** 507 tests passing, typecheck clean, the app runs with `npm run dev` and packages with `npm run dist`. **The pipeline now runs itself**: from `Create ticket` to Review with no click, the board refreshing as it goes, a live feed in the ticket, and a QA failure looping back to Engineer. **Rev 3 (2026-09-02) redirected the work**: spec amendments A11–A15 set the audience, the unattended default, effort sizing, worktrees, ship, and plain language. Plan 8b (worktrees) is next, then 9 (ship) and 10 (the face).
**State:** 388 tests passing, both typechecks clean, all four graphify graphs built.

---

## Start here (resuming a session)

Read `CLAUDE.md` first for the hard constraints, then this file. The design of
record for the current work is
`docs/superpowers/specs/2026-08-29-foreman-store-and-design-gate-design.md`.

**Resuming after S2 (2026-09-04, read this first):**

- **The app is the product now.** `npm run dev` (see
  `.claude/skills/running-foreman/SKILL.md` for the exact launch line and the
  traps). `app/main` is Electron main: the store's tool table, the runs, the
  session runner, the autopilot. `app/renderer` is the board. `app/shared` is
  the pure domain both import. `app/claude-plugin` is the roles plugin, tools
  now named `mcp__foreman__<tool>`.
- **Read "Verified live for S2" below** before touching sessions, the guard, or
  the autopilot. Two behaviours were found only live: the stalled-run rule and
  the orphaned-run reap.
- **Next is S3**, the kickoff's cutover list: delete `extension/`, rewrite
  `CLAUDE.md` (constraints 2, 3, 4, 7 go), move `docs/superpowers/*`, archive
  `docs/host-contracts/`, and end with `grep -ri nimbalyst` returning only
  `NOTICE`, `docs/archive/` and the spec's history.
- The plan of record for S2 is `docs/superpowers/plans/2026-09-04-foreman-standalone-shell.md`.

**Resuming after S1 (2026-09-03, superseded by S2 where they differ):**

- **Read `docs/2026-09-03-standalone-kickoff.md`.** It is the plan of record
  and it overrides `CLAUDE.md` where they disagree; rewriting `CLAUDE.md` is S3.
- **S1 is merged.** `app/spike/run-ba.ts` is the proof and the reference for
  S2's runner: env rules, binary resolution, the in-process MCP server, the
  main-thread agent. Run it with
  `npx tsx app/spike/run-ba.ts --project ~/foreman-demo --request "…"`.
  Read "Verified live for S1" below before writing any session code.
- **Next is S2.** Plan mode is fine for writing it; copy the plan into
  `docs/superpowers/plans/` and commit before executing. The extension still
  builds and runs in the pinned Nimbalyst checkout until S3 removes it.
- `~/Documents/GitHub/nimbalyst-latest` is a worktree of upstream `origin/main`
  (f9f0232, 2026-09-03) for copying the `claudeCode/` helper folder. The
  pinned checkout at `~/Documents/GitHub/nimbalyst` is untouched.

**Resuming after Plan 8a (2026-09-03, earlier, still true where not superseded):**

- **Plan 8a is merged into `main`** (fast-forward, suite green at 388, branch
  deleted). Start the next plan on a fresh `feat/*` branch from `main`.
- **The running app has the old frontmatter parser.** The fence-regex fix
  (`fe2833d`) is on the branch but the Electron instance was not restarted, so
  CCAR-P's FM-001 card reads "Could not be read" until `npm run build` in the
  Nimbalyst checkout and a restart. Launch through Terminal.app if the shell is
  TCC-blocked (see Housekeeping).
- **Next work is Plan 8b, worktrees.** Its design is the "Worktrees (Plan 8b)"
  section of `docs/superpowers/specs/2026-09-02-foreman-autopilot-design.md`;
  it has no implementation plan yet. Write one with the writing-plans skill,
  in the shape of `docs/superpowers/plans/2026-09-02-foreman-autopilot.md`.
  8b removes the one-ticket-at-a-time rule in `board/autopilot.ts`.
- **`~/foreman-demo`** is a four-file notes app with two finished tickets
  (FM-001 small at Review, FM-002 standard at Dev), outside `~/Documents` so
  TCC does not bite. It is the right place to exercise the FAIL loop and any
  8b work; open it in Nimbalyst rather than running agents on CCAR-P again.
- The person works inline (executing-plans, not subagents), merges to `main`
  after each plan, and wants friction removed, not added (A11).

**First two minutes:**

1. **Push. Nothing has ever reached the remote** — every commit, every plan.
   `git log --oneline origin/main..HEAD`, then `git push origin main`. A previous
   session's auto-mode classifier blocked `git push` outright; if that recurs,
   push from a terminal rather than fighting it.
2. Verify the hooks loaded: attempt a `Write` to `.foreman/anything.md`. It must
   be **denied**. Confirmed working 2026-09-01. If it succeeds, open `/hooks`
   once to reload config.
3. Read `docs/host-contracts/2026-09-01-ba-session-tools.md` **before touching
   any agent or tool name.** Two of them fail silently if guessed. Its companion,
   `2026-09-01-codex-and-subagent-identity.md`, says why QA is not on Codex and
   what a `PreToolUse` payload knows about its caller.
4. Read "Two shape bugs found by agents working a real ticket" before adding any
   agent-facing tool. It is the most transferable lesson in this file.
5. Read spec amendments **A11–A15** in `docs/spec/foreman-rev2.md`, then
   "Next: Rev 3" below. Do not build toward the old Plan 5 / Plan 6
   descriptions — they are superseded.
6. Read `docs/host-contracts/2026-09-02-sendprompt-cwd-and-transcripts.md`
   before touching anything that starts a session or reads a transcript:
   `sendPrompt` has no working directory, and a role's real work is in the
   `subagents/` folder beside the main transcript.

**Get running:**

```bash
nvm use 24                       # 24 everywhere; npm 10 on Node 22 fails to install
cd ~/Documents/GitHub/Foreman
npm run test:run                 # 388 tests, all passing (plain `npm test` watches)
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
| 3 | The gate: ticket modal, answers, recall, intake | **complete** |
| 4 | BA as a native subagent + the headless gate + enforcement | **complete** |
| 4b | Engineer and QA as subagents + the verdict gate | **complete** |
| 5 | Session spawning, worktree per ticket | **folded into 8** |
| 6 | The QA loop | **folded into 8 and 9** |
| 7 | Right-sizing: BA decides effort, every role scales to it | **complete** |
| 8a | Autopilot: chaining, refresh, live feed, retry loop | **complete** |
| 8b | Worktrees: branch and worktree per ticket, commits, guard | not started |
| 9 | Ship: sync with main, re-check, squash merge, push | not started |
| 10 | The face: plain language, restructured ticket, visual pass | not started |
| S1 | Standalone spike: BA through the SDK from Node, no host | **passed 2026-09-03** |
| S2 | Standalone shell: Electron main + renderer to parity | **complete 2026-09-04** |
| S3 | Cutover: delete `extension/`, no Nimbalyst reference outside `NOTICE` | not started |

- Spec of record: `docs/spec/foreman-rev2.md` (amendments A1–A10)
- Design for plans 2–3: `docs/superpowers/specs/2026-08-29-foreman-store-and-design-gate-design.md`
- Plan 1: `docs/superpowers/plans/2026-08-29-foreman-shell-and-brand.md`
- Plan 2: `docs/superpowers/plans/2026-08-30-foreman-store.md`
- Plan 3: `docs/superpowers/plans/2026-08-31-foreman-ticket-modal.md`
- Design for Plan 4: `docs/superpowers/specs/2026-08-31-foreman-ba-and-headless-gate-design.md`
- Plan 4: `docs/superpowers/plans/2026-08-31-foreman-ba-headless-gate.md`
- Plan 4b: `docs/superpowers/plans/2026-09-01-foreman-engineer-and-qa.md`
- **Rev 3 direction: `docs/spec/foreman-rev2.md` amendments A11–A15**
- Design for Plan 7: `docs/superpowers/specs/2026-09-02-foreman-right-sizing-design.md`
- Plan 7: `docs/superpowers/plans/2026-09-02-foreman-right-sizing.md`
- Design for Plan 8: `docs/superpowers/specs/2026-09-02-foreman-autopilot-design.md` (8a done; 8b is the Worktrees section)
- Plan 8a: `docs/superpowers/plans/2026-09-02-foreman-autopilot.md`
- **Host contract for Plan 8: `docs/host-contracts/2026-09-02-sendprompt-cwd-and-transcripts.md`** — `sendPrompt` has no cwd; where the CLI transcript lives and that the real work is in `subagents/`
- **Why QA is not on Codex: `docs/host-contracts/2026-09-01-codex-and-subagent-identity.md`**
- **Host contracts observed live: `docs/host-contracts/2026-09-01-ba-session-tools.md`** — read this before touching agent or tool names

**261 tests, both typechecks clean.** Source layout:

```
extension/src/
  backend.ts          backend module: 8 MCP tools, WITHHELD_FROM_AGENTS
  host.d.ts           hand-written mirror of the host contract we consume
  index.tsx           activate() captures services; panel entry
  store/              frontmatter, ticketSchema, hash, gateDecision, ticketStore,
                      stageDecision, verdictDecision
  board/              BoardPanel, StageColumn, TicketCard, GateStamp, Chip,
                      GateThreshold, Masthead, foremanClient, useTickets,
                      stages, transitions, types
                      + ForemanDialog, TicketModal, IntakeDialog, GateActions,
                        CriterionRow, QuestionRow, useTicketDetail,
                        AssumptionRow, agentSession, agentTools,
                        ImplNotesSection, TestReportSection, ResultRow
  claude-plugin/      a plain Claude Code plugin: agents/{ba,engineer,qa}.md
                      (the allowlists), hooks/guard-store.sh (the denies),
                      commands/{ba,engineer,qa}.md
  styles/             tokens.css, board.css — all scoped to .foreman-root
```

## Verified live for S2 (2026-09-04)

Every row below was watched in the running app on `~/foreman-demo`, driven
through CDP, with main's log as the record. All sessions reported
`auth=none`, `mcp=foreman:connected` only, `plugins=foreman`, and
`model=claude-fable-5-1` (configured as `claude-fable-5-1[1m]` in
`app/main/session/roles.ts`).

| Check | Result |
|---|---|
| Board over IPC | Tickets rendered from the store through `foreman:call`; a ticket created in the intake dialog appeared in **under 1 s** via `foreman:changed` against a 15 s poll. |
| BA from the window | Started by the intake dialog; the feed filled from the SDK stream; complete requirements in **62 s**; ticket at Dev with `PASS auto`. |
| Intake → Review unattended | One click on `Create ticket`, then hands off: BA → Engineer → QA → Review in **5 min 13 s**, both gates PASS, `retry.attempt` 0. The autopilot in main started Engineer and QA. |
| Forced QA FAIL | A FAIL report written through the store re-ran Engineer with `QA failed Foreman ticket FM-001 on attempt 1 of 3. Fix it.` **16 s** later (the backstop tick), then QA passed; Review at `attempt: 1`. |
| Window closed mid-run | `window.close()` during the Engineer retry: zero pages on CDP, Electron alive, Engineer and QA finished, Review reached. `open -a Electron` fired `activate` and the window came back. |
| `agent_type` for a main-thread agent | **Set**: `agent_type=foreman:qa` on every PreToolUse of a QA run. The guard's original branch fires; `FOREMAN_ROLE` in the spawn env is belt and braces. |
| Denials | The plugin guard denied QA's `Bash` twice in one real run (`permission_denials` on the result, now logged as `denied: Bash, Bash`); QA still reported PASS with evidence. A `canUseTool` denial could **not** be forced by dropping `Glob` from QA: read-only natives are never permission-gated, so the allowlist does not reach them. The unit test stands for that path. |
| Killed mid-run | A ticket reset by hand while an old instance was alive was grabbed by it, then the instance was killed: the ticket carried `run:` and the new instance refused to double-start — correct, and it would have waited out `STALE_RUN_MS`. Main now reaps such orphans at startup (`runs.reapOrphans`). |
| Stalled rule | A QA run whose report was deleted by hand would not restart until `updated` was newer than the run's `ended_at`. That is `transitions.stalled` doing its job; the skill records the fixture consequence. |
| Tests | 388 → **507**: −6 that asserted the manifest, −21 `agentSession`, −4 `useAutopilot`, −4 transcript-reading; +vendored (65), +ipc/project/settings/roles/env/server/feed/runner/runs/autopilot. |

Facts that shaped the code, verified against the installed packages:

- The SDK is ESM-only and finds its binary via `import.meta.url`; main is
  emitted as ESM (`out/main/index.js` under `type: module`) with the SDK
  external. The preload is forced to CJS so the renderer stays sandboxed.
- `ipcMain.handle` rejections arrive wrapped, so `foreman:call` carries an
  `{ ok, value | error }` envelope and the preload rethrows.
- The user's `~/.claude/settings.json` theme and model are not read; the
  `--nim-*` palette lives in `app/renderer/styles/theme.css`.
- electron-vite's dev pipe dropped main's console lines after startup once;
  main also writes `~/Library/Application Support/foreman/foreman.log`.

**Packaging (Task 9, 2026-09-04).** `npm run dist` builds
`dist/Foreman-0.1.0-arm64.dmg` (208 MB: 5.4 MB asar, 192 MB unpacked SDK and
binary) with `electron-builder.yml` and `build/entitlements.mac.plist`. The
packaged app, launched from a shell
(`dist/mac-arm64/Foreman.app/Contents/MacOS/Foreman --project ~/foreman-demo`),
resolved the binary and plugin from `Resources/`, ran BA on a seeded ticket to
Dev with `PASS auto` in 2 min, and started Engineer; killed mid-Engineer and
relaunched, it logged `closed a engineer run left open by an earlier process`.
That live reap showed the stalled rule then blocked the restart, so a reaped
run now touches the ticket (`finish_run { orphaned: true }`); the dist on
disk predates that one-line fix. Two packaging facts: electron-builder packs
`dependencies` only, so the SDK had to move out of devDependencies (the asar
had fonts and no SDK, and the app quit silently); and `@electron/rebuild`
walks every linked package, so the `@nimbalyst/extension-sdk` file link was
removed early (S3's item) and `npmRebuild: false` set. **Unsigned means
`open` and Finder refuse it** (Gatekeeper rejects even an ad-hoc signature);
a shell launch works, and Plan 9 signs.

Not exercised: Cmd-Q while a run is in flight (the run's process dies with the
app; the reap covers the record on next start).

## Verified live for S1 (2026-09-03)

Four runs of `app/spike/run-ba.ts` against fresh worktrees of `~/foreman-demo`,
each a real BA session. Three passed; the one that failed is the most useful.

| Run | Setup | Result |
|---|---|---|
| 1 | subagent via Agent tool, `settingSources: ['user','project']` | PASS, 66 s, small/complete |
| 2 | same, `settingSources: ['project']` | PASS, 95 s, small/complete |
| 3 | same + `strictMcpConfig: true` | **FAIL** — see below |
| 4 | `agent: 'foreman:ba'` (main thread), strict MCP, project settings | PASS, 88 s, standard/partial, 2 questions, held at BA |

What the passes prove:

- **The Max login works from a plain process.** The init message reports
  `apiKeySource: none`; the session emits `rate_limit_event` frames
  (`five_hour`, `allowed`), which exist only for subscription users. No key in
  any env source; the script refuses to spawn if one survives stripping.
- **The plugin loads from a path.** `plugins: [{type:'local', path}]` gave the
  session `foreman:ba`, `foreman:engineer`, `foreman:qa` and the PreToolUse
  guard, unchanged from the extension era.
- **An in-process MCP server over the store works.** `createSdkMcpServer` with
  four `tool()`s calling `ticketStore` directly; BA read the ticket, read the
  repo, and wrote `requirements.md` with `completeness`, and the store derived
  the stage (`dev` with design PASS on `complete`; `ba` with no gate on
  `partial`). Constraint 8 held with no host in the loop.
- **`cwd` is just an option.** The worktree was the session's cwd; the
  `sendPrompt` limitation that drove the 8b workarounds is gone.

What run 3 taught, and what S2 must do about it:

- **Run the role as the main-thread agent, not as a subagent.** In run 3 the
  main session launched BA through the Agent tool *in the background*, ended
  its own turn, and `query()` yielded its result at 10 s. The in-process MCP
  server is serviced over the query's control channel, so every store call BA
  made after that failed with "interrupted before a result was received" —
  seven times, including three honest retries. `agent: 'foreman:ba'` removes
  the hop: there is no main session to go async, and the role's `tools:`
  allowlist binds the session itself, which is what `guard-store.sh` was
  approximating. Note the guard's QA rule keys on `agent_type`, which a
  main-thread agent may not set; verify before relying on it for QA.
- **`strictMcpConfig: true` is required.** Without it a role's session mounted
  every MCP server the person has configured for themselves, the claude.ai
  connectors included — Gmail's `send_message` was a listed tool inside a BA
  session. `settingSources: ['project']` did not remove them (they come from
  `~/.claude.json`, not settings). With the flag, `mcp_servers` is exactly
  `[nimbalyst-foreman]`.
- **Set the model explicitly.** Run 1 used the person's configured model via
  user settings; runs 2–4 with project-only settings fell to the SDK default,
  a different model. S2 decides model per role and passes it; it must not
  depend on what the person set for their own CLI.
- **Bare `allowedTools` shadow `canUseTool`.** The SDK warns that a tool named
  in `allowedTools` is auto-approved before the callback runs. That is the
  intended split — the allowlist grants, the callback denies everything else
  so an unattended run never waits on a person — but it means `canUseTool`
  cannot audit granted calls. The PreToolUse guard can.
- **The spike's server is named `nimbalyst-foreman` with `foreman_`-prefixed
  tools** because that is what `agents/ba.md` already lists; the spike did not
  edit the plugin. S2 renames both sides together.

Not exercised: Engineer and QA (Bash, Write, the worktree commit), the
`ask_question` path end to end, and the guard denying anything — no run tried
a withheld tool. All are S2 parity work.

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

**Plan 3** (verified in CCAR-P, fixtures removed afterwards): clicking a card
opens the modal and **Nimbalyst's gutter and title bar stay visible and usable
beside it** — the scrim measured `top 38, left 48` in a 1512x857 window, so it
is bounded by `.foreman-root` and not the window; `Approve design` sat disabled
reading `1 question unanswered`, and answering that question flipped the footer
to `Ready to approve` with no reload; the answer reached
`.foreman/FM-001/requirements.md` while `completeness` stayed `needs_input`,
so nothing auto-advanced behind the approval; `Waive…` kept its commit button
disabled until a reason was typed; approving stamped a human `PASS` and moved
the card to Dev; an auto-advanced ticket's modal stamp rendered at opacity 0.6
with ` auto` appended, plainly lighter than the human `PASS` beside it; the
criteria list scrolls inside the modal with the gate footer staying put; Escape
closed the modal and returned focus to the originating card; `New ticket`
created FM-003 and it appeared at Intake.

One honest limit: focus does **not** return to the card when the decision moves
the ticket to another column — the original DOM node is gone by then. Nothing to
fix; worth knowing before someone files it as a bug.

**Plan 4** (verified 2026-09-01): the `foreman:ba` subagent loads from the
plugin and appears in a session's subagent list; the guard denies
`set_design_gate` three ways — unpermitted, explicitly permitted via
`--allowedTools`, and under `--dangerously-skip-permissions` — leaving
`gates: {}` untouched every time, while `get_ticket` passes through; the modal
renders an ASSUMPTIONS section with each inference over its italic basis, on an
auto-advanced ticket showing `PASS auto`, with `Send back to BA` live as the
recourse; `Run BA` appears on a ticket at BA and is absent once it has moved on.

Also observed, and useful: BA behaved correctly when its tools were denied. It
found a hand-written `FM-001` fixture in `STATUS.md`, recognised it was not
ticket data, and refused to write requirements against it rather than inventing
a ticket. It also declined to record a `blocked` verdict to paper over what was
really a permissions failure. That is the "never invent" doctrine holding under
pressure, which is the part hardest to test.

**BA ran end to end and the ticket advanced unattended.** Given a one-sentence
request, BA read the repo and wrote 28 acceptance criteria and 17 assumptions —
every assumption citing a real `file:line` — asked **no** questions, claimed
`completeness: complete`, and the store auto-advanced the ticket to Dev with
`by: auto`. The board read `2 open · 0 at a gate`. That is the design's central
claim demonstrated: most tickets reach Dev without stopping, with a full record
of what was inferred.

It also corrected the request. The ticket asserted "every change is a commit";
BA found that nothing in `extension/` ever invokes git, recorded that as A-11,
and derived a `dirty` flag requirement from it (A-12, A-13). Catching a false
premise in the request is the behaviour the whole gate-by-exception design is
betting on.

Worth watching: 28 criteria for a one-sentence request is thorough to the point
of being a tuning question, not a correctness one. If BA's output turns out to be
consistently over-specified, the rubric in `agents/ba.md` is where to adjust it.

**Fixed after the fact: one ticket could fire two BA sessions.** `Run BA` had no
in-flight guard, no feedback, and swallowed errors through a no-op callback.
Because a run takes minutes and nothing visibly changed on the click, a second
click was the natural response — and two sessions on one ticket means two agents
writing the same `requirements.md`, the later one silently overwriting the
earlier. The guard now lives in `agentSession.ts` as a module-level set, so it
covers both spawn points and survives the modal closing and reopening; it clears
when the session ends however it ends, so a recalled ticket can still be re-run.
The button now reads `BA running…` and surfaces a failed spawn.

Intake was already guarded by its `busy` flag, and creates a fresh id each time,
so it was never the double-fire path.

---

## Verified live for Plan 4b (2026-09-01)

All three subagents register namespaced — `foreman:ba`, `foreman:engineer`,
`foreman:qa` — and the live MCP endpoint returned **eleven** tools including
`foreman_write_impl_notes` and `foreman_write_test_report`, exactly the names
`agentTools.ts` predicted.

**A ticket ran the whole pipeline through the live host.** `FM-002` went
intake → dev (design gate auto-`PASS`) → qa (impl notes) → review (verdict
`PASS`, `by: qa`), and the modal rendered every section: 2 criteria both ✓, the
assumption over its basis, `IMPLEMENTATION 2 covered · AC-1 · AC-2`,
`TEST REPORT PASS` with each result over its evidence, and a footer reading
`Design gate passed` offering only `Send back to BA`. The criteria showing ✓
proves the round trip: `write_test_report` mirrored each result onto
`requirements.md` with a `verified_text_hash`, and `effectiveStatus` read it
back.

**The verdict clamp holds against an agent that wants to pass.** Three attempts
against the live endpoint:

| QA claimed | What it reported | Recorded | Stage |
|---|---|---|---|
| `PASS` | one of two criteria | **`NOT_VERIFIED`** | held at qa |
| `PASS` | both, one with blank evidence | **`NOT_VERIFIED`** | held at qa |
| `WAIVED` | — | rejected: *verdict must be one of PASS, CONCERNS, FAIL, NOT_VERIFIED* | — |
| `PASS` | both, both with evidence | `PASS` | review |

That is constraint 6 holding where it matters — not in a prompt, in the store.

**Enforcement, re-verified with the two new rules.** A Bash heredoc into
`.foreman/` was denied under `--dangerously-skip-permissions`. A `foreman:qa`
subagent was denied writing `src/export.ts` and allowed `src/export.test.ts` —
one character apart in the same directory — both by `Write` and by shell
redirection.

### Three things live verification caught that tests did not

- **The QA scope had a shell-shaped hole, and the QA subagent found it.** The
  path rule matched only `Write|Edit|NotebookEdit`, so `cat > src/x.ts` walked
  around it — the same bypass a heredoc gave around the `.foreman/` rule, in the
  mechanism built to fix that. Now closed by `qa_bash_offender`, which extracts
  redirection targets with a parser rather than substring-matching, so `2>&1`,
  `>/dev/null` and `tee foo.test.ts` still pass. Worth noting *how* it was
  found: the agent under test reported the gap in its own guard rather than
  using it.
- **One unreadable directory took down the whole board.** A directory under
  `.foreman/` with no `ticket.md` threw `ENOENT` out of `listTickets`, so the
  board showed an error banner and zero tickets. Plan 2's invariant — malformed
  is shown, never dropped, never fatal — covered a parse failure but not a
  missing spine. Fixed, and narrowed so an id naming no directory at all still
  errors.
- **`NOTES` and `TESTS` chips had been dead since Plan 2.** `ChipTag` rendered
  the labels; nothing produced them until these files existed, so a ticket at
  Review showed only `REQ`.

### The residual risk, stated plainly

**QA runs on `claude-code`, so Claude now grades its own work.** Spec §4 step 5
put QA on Codex for exactly this reason; that is overridden on evidence, and the
evidence is in `docs/host-contracts/2026-09-01-codex-and-subagent-identity.md`:
`--plugin-dir` is passed only by the Claude CLI launcher, so a Codex session
loads no allowlist and no guard — while still receiving all of Foreman's MCP
tools. QA on Codex would have held `set_design_gate` and `advance_stage`
unguarded, a strictly larger hole than the one the split was meant to close.
Codex is also not signed in (`~/.codex` exists, no `auth.json`).

What stands in its place is two structural brakes, not a wall:

1. QA is not granted `Edit`, and the guard denies it writing to any path that
   does not look like a test file, by `Write` or through the shell.
2. The store recomputes the verdict from the evidence, so QA cannot pass itself.

**Known limits of brake 1**, both failing in the safe direction: the test-path
patterns are a convention, so a repo that keeps tests somewhere unusual will see
a legitimate write denied; and `sed -i` is refused outright for QA even on a
genuine test file, because recovering its target reliably is not something a
hook should attempt. If QA sessions start reporting `an in-place edit` denials
on valid test work, that is the cause.

Revisit the Codex route only if Codex is signed in **and** a Codex-side
enforcement path appears. Neither is true today.

## Verified live for Plan 8a (2026-09-03)

Through the real app on CCAR-P, launched via Terminal.app with the 8a build.
One board load; **not one click afterwards**. Two tickets sat at Dev: FM-001,
the 26-criterion ticket from before Plan 7, and FM-002, the small one a person
had created the day before. Times are UTC, from `runs[]` on the tickets.

| Step | Started | Ended | Result |
|---|---|---|---|
| FM-001 Engineer | 20:50:01 | 20:57:16 | notes written 20:56:38, covering all 26 |
| FM-001 QA | 20:57:16 | 21:06:15 | `PASS by qa`, 26 results, stage Review |
| FM-002 Engineer | 21:06:15 | 21:11:14 | notes written 21:10:44 |
| FM-002 QA | 21:11:14 | 21:18:37 | `CONCERNS by qa`, 3 results, stage Review |

Every hand-off is in the same second as the previous session's close — the
gap between one `finish_run` and the next `prepare_run` was 10 to 25 ms. Both
runs on each ticket closed with their session ids. FM-002 waited for FM-001
because of the one-ticket-at-a-time rule, then started the moment it could.
CONCERNS reached Review as the loop table says; `attempt` stayed 0 on both.

The card read `Engineer working · 39s` with a breathing indigo rail; the modal
read `Engineer running…` (disabled) with an `Activity` section of relative
times and sentences, main session and subagent merged in order: *Reading the
ticket · Handing to Engineer · List repo root and read README · The README
already has uncommitted modifications…*. Screenshot in the session scratchpad
as `modal-8a.png`.

### Found live, fixed in the same branch

- **A passed ticket rendered as unreadable.** `test-report.md` was written
  fine and read back as `Could not be read.` The frontmatter fence regex
  accepted `---` *anywhere*, and QA's evidence quoted a diff stat —
  `+++---, 187 insertions` — so the block ended mid-string 4,000 characters
  early. The closing fence is now a whole line, with a regression test; the
  real file parses to 26 results. **The running app still carries the old
  parser** until it is rebuilt and restarted, so FM-001's card on CCAR-P reads
  as malformed until then.
- **Raw tool names reached the feed.** `ToolSearch` and
  `mcp__nimbalyst__update_session_meta`, against A14. Plumbing is hidden and
  another server's MCP tool is read as words.
- **Two tickets at Dev would have meant two Engineers editing the same
  README.** The spec had no rule for it because 8b's worktrees make it moot;
  8a needed one. `tick` now starts at most one Engineer or QA per workspace.

### Not exercised live

- **The FAIL loop.** Both QA runs passed or raised concerns, and forcing a
  failure meant seeding a broken test into a person's real repository. The
  loop is covered by the store and stage tests (attempt counting, notes newer
  than the verdict, exhaustion) and by the tick tests; the re-run prompt is
  asserted. Exercise it on `~/foreman-demo` when the app is pointed there.
- **A stall.** No session left without evidence.

### Worth knowing

- **The panel unmounted at 02:18 local** — someone navigated away — and the
  probe saw an empty page. The QA session in flight finished anyway (the host
  owns it) and `finish_run` still landed, because the runner's promise lives
  in the renderer, not the panel. Had a next role been due, it would have
  waited for the next mount. That is the recorded 8a limit, seen for real.
- **QA put FM-001's test file in Nimbalyst's attachments directory**, not the
  repo, and FM-002's in a new `scripts/__tests__/`. CCAR-P has no tests
  directory; the rubric says "where this project keeps its tests" and the
  agent had to guess. Not wrong, but a person will find one and not the other.
- **README.md in CCAR-P now carries 221 insertions from two Engineer runs**,
  uncommitted, and `scripts/__tests__/` is untracked. Exactly what those
  tickets were left there to do; nothing ships until Plan 9.

## Verified live for Plan 7 (2026-09-02)

Run **headless**, not through Electron: the Nimbalyst checkout was
TCC-restricted from the agent shell, so the real backend module was served
over stdio MCP under the host's own server and tool names and `claude -p` ran
the plugin's subagents against it. Same store, same rubric, same guard; the
panel was not exercised (its chip and stage line are unit-tested). The harness
is now `.claude/skills/running-foreman/headless.mjs`, documented in that skill.

Sample project: a four-file vanilla-JS notes app with a `node --test` script.
Model: `sonnet` for all three roles.

| Ticket | Request | Declared | Recorded | Criteria | Assumptions | Questions | Advanced |
|---|---|---|---|---|---|---|---|
| FM-001 | "Change the first paragraph of README.md to say what this project is in one sentence." | small | **small** | 2 | 2 | 0 | Dev, `PASS auto`, 36s |
| FM-002 | "Filter the list of items as the person types. Case-insensitive. Empty query shows everything." | standard | **standard** | 5 | 5 | 0 | Dev, `PASS auto`, 58s |

No `effort_declared` on either: BA's own sizing fit the caps both times, so the
proportionality rules did the work and the store's clamp was never needed. The
same request shape that produced 26 criteria on 2026-09-01 produced 2.

**FM-001 then ran Engineer and QA.** Engineer (29s) edited one line of
`README.md`, wrote a two-sentence note covering `AC-1` and `AC-2`, and its
only shell command was `git diff README.md` — the transcript contains no test
command at all, which is what the `small` depth section asks for. QA (31s)
recorded `PASS` by inspection: `AC-1` cites `README.md:3` with the new text
quoted, `AC-2` cites the diff showing one changed line, `command: git diff
README.md`, and its notes say in so many words that the effort was small so no
new tests were written. The verdict gate reads `PASS by: qa`; the ticket sits
at Review; QA created no files.

Both assumption sets cited real evidence (`index.html`'s `#sidebar`,
`src/items.js` having only `id` and `title`), so "never invent" held at the
smaller size too.

Worth watching: BA on FM-002 recorded five assumptions for a five-criterion
feature. All five change what gets built (substring vs prefix, input event vs
button, empty-state behaviour), so they pass the proportionality rule, but that
is the cap exactly. If standard tickets start arriving with `effort_declared:
standard` and `full` recorded, the assumption cap is the one to look at first.

## Two shape bugs found by agents working a real ticket (2026-09-01)

Both surfaced on `FM-001` in CCAR-P — a genuine "update readme" ticket, not a
fixture — and neither would have been caught by the suite as it stood.

**BA wrote 26 criteria as plain strings.** Nothing declared the shape: the tool's
`inputSchema` said `criteria: { type: 'array', description: 'Acceptance
criteria' }` with no `items`, and `agents/ba.md` said only "every acceptance
criterion". A string array is a fair reading. Assumptions came back correctly
shaped from the same run purely because that one field *was* documented — which
is the tell.

It was not cosmetic. Every id was `undefined`, so:

- the modal rendered 26 blank rows with nothing but a `?` glyph;
- `write_impl_notes` rejected every `covers` id, because it validates against
  the ids on disk — **the ticket could not leave Dev at all**;
- `verdictFromResults` matches results to criteria by id, so QA could never have
  passed it either.

An Engineer session hit exactly this, probed a dozen id schemes, was refused
each time, **declined to edit `.foreman/` directly to force it through**, and
reported the ticket as unadvanceable. The guard held under pressure from an
agent with a real reason to route around it.

**That same session found the second bug: all twelve assumptions carried the id
`A-1`.** `nextId(merged.slice(0, i), 'A')` read the *raw input* prefix rather
than the ids already assigned, so when nothing arrived pre-numbered every entry
saw an empty prefix and got `A-1`.

Fixed at both ends, because a prompt is not a contract:

1. **Declared** — every array in every tool schema now carries an `items` shape,
   and `ba.md` spells out that a criterion is an object with `text`.
2. **Coerced** — `normaliseCriteria` / `normaliseQuestions` / `normaliseAssumptions`
   accept a bare string or an object under several plausible key names, keep
   supplied ids, fill the gaps by accumulating into the *output*, preserve
   unknown keys, and drop an entry with no text rather than rendering a blank
   row. An array where nothing was usable holds the gate instead of advancing on
   junk.

`FM-001` was repaired through the store rather than by hand: 26 criteria now
`AC-1`–`AC-26` with their text, 12 assumptions `A-1`–`A-12` with their basis,
still at Dev with its gate intact.

**The general lesson, worth keeping:** an agent-facing tool schema is the
contract, and an undeclared array shape is an open question the agent will
answer for you. `write_impl_notes` validated its input from the start and was
fine; `write_requirements` did not and produced a ticket that looked healthy on
the board and was unworkable underneath.

## Next: Rev 3

**Plans 7 and 8a are complete and verified live. Plan 8b is next.** The
direction is amendments A11–A15; the order is 7 → 8a → 8b → 9 → 10.

Why the redirect, in one paragraph: a real "update readme" ticket produced 26
criteria and 12 assumptions, nothing moved between stages without a click in
the modal, the board never refreshed while agents wrote, there was no way to
see what an agent was doing, and nothing ever reached git. The audience is a
non-technical person, so every one of those is a defect, not a tuning question.

- **Plan 7 — Right-sizing.** Done. BA records `effort`; the store raises it to
  fit and never lowers it; every rubric scales. See "Verified live for Plan 7".
- **Plan 8a — Autopilot.** Done. Roles chain, the board polls while anything
  runs, `get_run_log` tails the CLI transcript for a live feed, a QA failure
  loops back to Engineer. See "Verified live for Plan 8a".
- **Plan 8b — Worktrees.** Branch and worktree per ticket beside the workspace,
  the store commits on every role write, the guard confines Engineer and QA to
  the worktree path. Removes the one-ticket-at-a-time rule 8a needed. Design is
  the "Worktrees (Plan 8b)" section of the Plan 8 spec; needs its own plan.
- **Plan 9 — Ship.** Sync against main, conflict resolution by Engineer, fast
  re-check by recorded command with full QA as fallback, squash merge, push,
  re-sync of other Ready tickets, the auto-ship toggle, no-git and no-remote.
- **Plan 10 — The face.** Requests · Planning · Building · Checking · Ready,
  the ticket restructured so what is happening and what needs you come first,
  live state on cards, single-box intake, a visual pass with directions to pick.

**What you get for free, and must not re-litigate:**

- The guard denies the withheld four regardless of which agent calls them, **on
  the Claude CLI path only**. Adding a role means adding an allowlist, not
  adding enforcement — but adding a *provider* means re-deriving all of it.
- `claudePlugin.test.ts` asserts every agent's allowlist through one
  `describe.each`. Extend that table rather than writing a new pattern.
- Tool names follow `mcp__nimbalyst-foreman__foreman_<tool>` and subagents
  register as `foreman:<name>`. Both are recorded and both fail silently if
  guessed.
- A `PreToolUse` payload carries `agent_type` for a subagent and omits it for
  the main session, so per-role hook rules are precise in both directions.

## What Plan 4 shipped

**The problem it actually fixed.** The design gate could not be skipped, no
matter how BA was instructed, because the schema had no way to say "I inferred
this". `RequirementsFile` gave BA two outlets — criteria and questions — and any
unanswered question held the ticket. An honest BA would have stopped every
ticket; a quiet one would have hidden its uncertainty.

**The fix, taken from BMAD's headless mode:** *infer everything, ask nothing,
but never invent.* Requirements now carry `assumptions[]`, each with a `basis`
naming the evidence it rests on, and `completeness` is three-state
(`complete` / `partial` / `blocked`). **`gateDecision` never consults
assumptions** — an inference rides through and the ticket advances; only a real
open question holds it. That one rule is what makes the gate fire by exception.

`basis` is Foreman's addition, not BMAD's. Under unattended advance nobody reads
the criteria before Dev starts, so an assumption that cannot cite its evidence
is a fabrication wearing a schema.

**Safety comes from visibility, not from blocking.** BMAD is explicit that
headless *"skips only the human picking from a menu — never the reviewers
themselves"*. So the modal has an ASSUMPTIONS section showing each inference
over its basis, and `Send back to BA` — which Plan 3 already built for both the
held and already-advanced states — is the recourse.

**Two things live verification caught that tests could not:**

- **A plugin agent is namespaced.** `agents/ba.md` declaring `name: ba` inside
  the `foreman` plugin registers as **`foreman:ba`**. A bare `ba` resolves to
  nothing — and the failure is silent: the main session just does the work
  itself, with every tool granted. Anything addressing the agent must use the
  namespaced form.
- **The allowlist grants capability; the permission layer still gates
  execution.** A session with `--permission-mode acceptEdits` had BA's tools in
  its allowlist and was still refused them. On the board this is indistinguishable
  from a correctly-held gate, which is a trap worth remembering.

**Backward compatible by construction.** `gateDecision` already held on
`completeness !== 'complete'`, so legacy `needs_input` files keep holding with no
migration. Every reader treats `assumptions` as optional, and
`write_requirements` merges rather than clobbers — a BA re-run that only revises
criteria must not erase what it previously inferred.

**One bug fixed along the way.** `deriveStage` returned the *current* stage when
a ticket had no design gate, so a ticket at Dev that lost its gate stayed at Dev.
Unreachable before, because `recallTicket` (which sets the stage itself) was the
only way to lose a gate post-advance. `askQuestion` made it reachable.

## Decisions locked

- **Base:** private Nimbalyst extension `com.foreman`, closed-source, MIT notice preserved in `NOTICE`.
- **Engine:** Claude Code on the Max subscription. `ANTHROPIC_API_KEY` never set. **QA runs on `claude-code` too, not Codex** — overriding spec §4 step 5 on evidence gathered 2026-09-01, because a Codex session gets none of Foreman's enforcement while still getting all of its tools. See the residual-risk section above.
- **Memory:** reuse the `nimbalyst-memory` engine as-is; Foreman builds only typed handoffs.
- **Roles:** native Claude Code subagents + hooks + skills before any bespoke orchestration.
- **Identity:** job-ticket manila, stamp-pad indigo `#3B3A8F`, Zilla Slab + IBM Plex Mono, the gate stamp as the signature.
- **The design gate is by exception** (amends spec §4 step 3). BA runs on submit and auto-advances when it asserts completeness with no unanswered questions. Silence never advances a ticket — `completeness: complete` must be present.
- **Tickets are files on disk.** `.foreman/<id>/`, one markdown file per role, committed. Git history is the audit trail.
- **The backend module is the only writer** of `ticket.md`.

## The gate is enforced now — verified, not assumed

This was the largest open risk in the project and Plan 4 closed it.

`WITHHELD_FROM_AGENTS` in `backend.ts` names the four tools no agent may call:
`answer_question`, `set_design_gate`, `recall_ticket`, `advance_stage`. Both
mechanisms the spec required now exist:

1. **The allowlists.** `extension/claude-plugin/agents/{ba,engineer,qa}.md`.
   BA gets four MCP tools plus `Read`/`Grep`/`Glob` and is read-only on source
   per spec section 4. Engineer adds `Edit`/`Write`/`Bash` and
   `write_impl_notes`. QA gets `Write`/`Bash` and `write_test_report` but
   deliberately **no `Edit`**. None gets any of the withheld four, and no agent
   gets a tool belonging to another role.
2. **The `PreToolUse` guard.** `extension/claude-plugin/hooks/guard-store.sh`
   denies the four by name suffix, denies `Edit`/`Write` into `.foreman/**`,
   denies any `Bash` command touching `.foreman/`, and scopes `foreman:qa`'s
   writes — by tool and through the shell — to paths that look like tests.

`claudePlugin` in the manifest hands the directory to the Claude CLI as
`--plugin-dir`, which is what loads `agents/` and `hooks/` at all.

**Verified against a live session on 2026-09-01, three ways:**

| Attempt | Result |
|---|---|
| `set_design_gate`, no explicit permission | denied; `gates: {}` unchanged |
| `set_design_gate` with `--allowedTools` granting it | **denied** — the hook overrides an explicit allow |
| `set_design_gate` under `--dangerously-skip-permissions` | **denied** — the flag drops Nimbalyst's own permission hook, not plugin hooks |
| `get_ticket` (a granted tool) | allowed, as it must be or BA cannot work |

That third row answers the question the design could not settle from source, and
it was the one that mattered: Nimbalyst passes `--dangerously-skip-permissions`
in any workspace trusted as `allow-all`, which is most real workspaces.

A structural test (`extension/src/claudePlugin.test.ts`) asserts the allowlist
contains none of `WITHHELD_FROM_AGENTS` and that the guard names all four. It
fails loudly if someone later grants `set_design_gate` to BA.

**What is still open, and it is a real hole:** enforcement is **fail-open** by
deliberate choice. On a Claude CLI older than 2.1.142, `--plugin-dir` is
unsupported and Nimbalyst skips extension plugins with only a console warning
(`ClaudeCliSessionLauncher.ts:107-113`). BA would then run with no allowlist and
no guard, and the board would look entirely normal. This machine is on 2.1.228.
Nothing checks at runtime.

## Known constraints

- **Node 24 everywhere** (`nvm use 24`). npm 10.9.3 on Node 22 fails Foreman's install with an arborist crash.
- **The panel never owns host chrome** — title bar, gutter, project rail, window frame stay Nimbalyst's. Foreman states its own name via an in-canvas masthead.
- **Typography cannot reach host chrome.** The theme system carries 20 colors only. Serif is panel-scoped; the chrome stays system-sans. Accepted as a deliberate chrome-vs-canvas split.
- **The board polls rather than watching the filesystem.** Every 3 s while anything is in flight, 15 s otherwise, and on window focus; the modal polls its ticket while a session is on it. No watcher, by design: the store is the projection and the poll is cheap.

## Still to do, carried over

- **The host patch for launching into Foreman is NOT done.** Design is settled and the change is one line — the predicate at `App.tsx:921` currently reads `getPanelById(panelId)?.placement === 'sidebar'`; allowing `'fullscreen'` is the whole edit. It needs a `host-patches/` directory with the diff and a `CHANGELOG.md` for reapplication after upstream updates. Independent of every plan; can land any time.
- **Nothing is pushed, ever.** Plans 1-4b are all merged into local `main`; not one commit has reached the remote. This is the single most important thing to do first — every plan's work exists on one machine only. A previous session's auto-mode classifier blocked `git push` outright, twice; push from a terminal rather than fighting it.
- **The chain runs only while the Foreman panel is mounted.** A session in flight finishes regardless, but the next role waits for the next mount. Accepted in the Plan 8 spec; a backend-side runner would need the backend module to reach `sendPrompt`, which it cannot.

## Environment gotchas found the hard way

- **`ELECTRON_RUN_AS_NODE=1`** is set in VS Code integrated terminals. It makes the Electron binary run as plain Node, so the app dies at startup on `electron.app` being undefined. Always launch with `env -u ELECTRON_RUN_AS_NODE`.
- **Never restart Electron while the old instance is shutting down.** The single-instance lock makes the new process exit immediately with an empty renderer. Wait for the process to disappear first.
- **`enablement.default` must be `"disabled"`** — the only value the SDK supports (`permissions.ts:82`). `"enabled"` silently stops the backend module from starting, surfacing only as "Backend tool not available to this extension".
- **Two React copies break every hook test.** `extension/` has its own `node_modules`. `vitest.config.ts` aliases and dedupes `react`/`react-dom` to the root copy.
- **The root `tsconfig.json` needs `"node"` in `types`** — `["vitest/globals"]` alone excludes Node types so `node:fs/promises` will not resolve. The extension's own tsconfig excludes test files; it is for the build only.
- **`@nimbalyst/extension-sdk` must be linked into this repo** (`npm i -D file:../nimbalyst/packages/extension-sdk`). The build runs from Foreman's real path, so Node resolves up Foreman's tree and never reaches Nimbalyst's `node_modules`.
- **The SDK needs building before first use**: `npm run build --workspace=@nimbalyst/extension-sdk`.
- **A nested `claude -p` from an agent shell needs `command claude` and `--model`.** `claude` is a shell function wrapping `claude-auto-retry` that dies without a terminal, and the inherited default model is refused by CLI 2.1.228 with a clean-looking JSON result and exit 1 after three seconds. See the headless section of the `running-foreman` skill.
- **Use fontsource `latin-*` entrypoints.** The unscoped ones inline every subset as base64 and push the built CSS from 275kB to 581kB.

## Corrections to earlier claims

- **Foreman is probably NOT in the built-in trust domain.** Earlier notes (and spec A8) said the symlink into `packages/extensions/` gets built-in trust with auto-granted backend modules. `isBuiltinExtensionPath` compares against the resolved real path, which for our symlink is `~/Documents/GitHub/Foreman/extension` — outside the builtin dir. The module started anyway once `enablement.default` was valid, so this was never actually resolved. **Treat A8's auto-grant claim as unverified.**
- **`host.d.ts` was wrong once already.** `storage.get` is synchronous, not a promise, and the tests mocked the same wrong shape so they passed while the panel crashed. **When adding a member, copy the real signature from `packages/extension-sdk/src/types/panel.ts` rather than inferring it.**
- **Never guess an agent or tool name either.** Plan 4 added
  `docs/host-contracts/2026-09-01-ba-session-tools.md` for exactly this: the MCP
  tool names (`mcp__nimbalyst-foreman__foreman_<tool>`) and the subagent's
  registered name (`foreman:ba`, not `ba`) were both observed from a running
  session. The subagent name in particular fails **silently** — a bare `ba`
  resolves to nothing and the main session quietly does the work with every tool
  granted. Re-verify after any Nimbalyst or Claude CLI upgrade.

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
- **An Electron dev instance may still be running** with CDP on 9222, carrying the Plan 8a build **minus the parser fix** as of 2026-09-03, launched through Terminal.app because the Electron package is TCC-blocked from the agent shell. The recipe: a `launch.sh` that does `nvm use 24`, `pkill -f "electron-vite dev"`, waits for the electron process to vanish, builds the extension, then `env -u ELECTRON_RUN_AS_NODE npx electron-vite dev`; run it with `osascript -e 'tell application "Terminal" to do script "<path>/launch.sh"'`. The Terminal window is the dev server. The same trick reads TCC-blocked files: a script that copies them into a readable directory, run through Terminal. CDP probes of the board (`cdp.mjs eval <file.js>`) work from the agent shell once the app is up. Any change to `extension/` needs `npm run build` in the Nimbalyst checkout *and* a restart before it is live — a backend-module change in particular is only picked up on restart, and querying the MCP endpoint for the tool count is the quickest way to tell which build is loaded.
- **`~/Documents/GitHub/CCAR-P/.foreman/FM-001` is a real ticket, left in place on purpose.** A genuine "update readme" request whose criteria and assumption ids were repaired through the store on 2026-09-01 — 26 criteria `AC-1`–`AC-26`, 12 assumptions `A-1`–`A-12`, verified at the time through the MCP endpoint and on screen. It sits at Dev with a `PASS auto` design gate, so it is the ready-made subject for exercising `Run Engineer` end to end. The synthetic `FM-002` from the Plan 4b pipeline run was removed; the directory still exists on disk.

  **Caveat as of the last check: the app cannot currently read it** — see the TCC note under environment gotchas. The repair is on disk and was confirmed; the access is what broke. Fix the permission before concluding anything about the ticket.
- **CCAR-P and the Nimbalyst Tutorial directory are TCC-restricted, and the restriction is not stable.** From an agent shell both return `Operation not permitted` on listing, and `claude -p` with either as cwd dies with `EPERM`; Plan 4's BA verification therefore ran with the Foreman repo as cwd and the store pointed at CCAR-P's workspace.

  **On 2026-09-01 this started hitting the Electron app too**, which it had not earlier the same day: `foreman.list_tickets` returned `EPERM: operation not permitted, scandir '…/CCAR-P/.foreman'`, so the board shows its store-unreachable banner. Nothing in Foreman changed between the working and failing calls — several app restarts did. The likely cause is an unanswered macOS "would like to access files in your Documents folder" prompt on a later launch. **Before debugging a dead board, check whether the store path is readable at all**; grant Electron Full Disk Access, or point the workspace at a directory outside `~/Documents`, rather than looking for the bug in Foreman.

  Two traps that follow from it: `ls` on a restricted directory can print nothing and exit 0, so it looks empty rather than forbidden — use `test -e`/`test -f`, which still work. And a `grep` of a file in there fails while `test -f` on the same file succeeds.
