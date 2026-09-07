# Foreman — Status

**Updated:** 2026-09-06 (Plan 10 (the face) done and verified live as
direction C, the wall; Plan 12 (chat) done the day before)
**Branch:** `main`. **Nothing has ever been pushed**: `git push` fails from an
agent session with `could not read Username` (no credential helper reaches
it), so push from a terminal.
**Phase:** **Foreman is its own Electron app**; every ticket builds in its
own worktree (8b) and a Ready ticket ships to the project's branch, pushed,
by one click or on its own (9a); every ticket has a chat with the planner
and every message is intake (12); every word on screen is plain and the
board is the wall (10). **Next: Plan 11 (memory)** — design it in the shape
of `docs/specs/2026-09-05-foreman-chat-design.md` from A17. 9b (signing)
whenever the Apple credentials exist.
**State:** 684 tests passing, typecheck clean, `npm run dev` runs the app,
`npm run dist` packages it unsigned (the DMG on disk predates 8b, 9, 12 and 10).

---

## Start here (resuming a session)

Read `CLAUDE.md` first for the hard constraints, then this file. Then
`docs/2026-09-03-standalone-kickoff.md` for why the app exists, and spec
amendments A11–A18 in `docs/spec/foreman-rev2.md` for the direction (A17 and
A18 were confirmed as written on 2026-09-05).

**First two minutes:**

0. **Plans 12 and 10 are done.** Read "Verified live for Plan 12" below
   before touching the chat, the MCP server's shapes, or the guard's git
   rule. Every word a person reads lives in `app/renderer/board/words.ts`
   (Plan 10, A14): a component never spells a role or a stage itself, and
   `face.test.tsx` greps the DOM for the old vocabulary. Roles on screen are
   the planner, the builder, the checker; columns Requests · Planning ·
   Building · Checking · Ready, Shipped folded under Ready.
1. **Push.** `git log --oneline origin/main..HEAD`, then `git push origin main`
   from a terminal. An agent session has no GitHub credentials.
2. **S3 is closed.** The `extension/` tree, the spike and the host skill
   were removed on 2026-09-05 (`a50a264`); the symlink at
   `~/Documents/GitHub/nimbalyst/packages/extensions/foreman` was deleted
   later that day. The S3 reference check still holds:

   ```bash
   grep -ril nimbalyst --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=graphify-out --exclude-dir=dist --exclude-dir=out .
   ```

   Allowed hits: `NOTICE`, `docs/archive/`, `docs/spec/foreman-rev2.md`
   (history), `docs/2026-09-03-standalone-kickoff.md`, the plan and design
   docs (history), `CLAUDE.md` and this file (naming the origin of the
   vendored helpers and the checkout used to diff them), and
   `app/main/session/vendor/` (copied files keep their `NIMBALYST_CC_*` env
   names so the upstream diff stays clean; the vendor `README.md` says so).
   Nothing under `app/` outside `vendor/`, and no config, may name it.
3. Verify the hooks loaded: attempt a `Write` to `.foreman/anything.md`. It
   must be **denied**. If it succeeds, open `/hooks` once to reload config.
4. Read "Verified live for S2" below before touching sessions, the guard, or
   the autopilot. Two behaviours were found only live: the stalled-run rule
   and the orphaned-run reap.
5. Read "Two shape bugs found by agents working a real ticket" before adding
   any agent-facing tool, and the Plan 12 note under it: **the zod shape in
   `app/main/session/server.ts` is the schema the agent reads**, and zod
   strips any key it does not name. `server.test.ts` holds the shapes to
   the descriptors.

**Get running:**

```bash
nvm use 24
cd ~/Documents/GitHub/Foreman
npm run test:run                 # 684 tests
npm run typecheck
FOREMAN_PROJECT=~/foreman-demo env -u ELECTRON_RUN_AS_NODE npm run dev
```

The launch traps, the CDP driver, main's log file, and how to seed tickets are
in `.claude/skills/running-foreman/SKILL.md`. `~/foreman-demo` is a four-file
notes app outside `~/Documents`, the right place to exercise every role.

**To orient in the code**, query the graph before grepping:

```bash
graphify query "how does the board read tickets?" --budget 1500
graphify explain "<full-node-id>"
graphify path "A" "B" --undirected
```

The graph gives members and line numbers, never signatures. Find the line,
then read the file.

**Minimal valid ticket**, `.foreman/FM-001/ticket.md` in the project the app
was pointed at:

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

---

## What exists

| # | Plan | State |
|---|---|---|
| 1 | Shell and brand layer | complete (as an extension; carried into the app by S2) |
| 2 | The store: `.foreman/`, tool contract, gate decision | **complete** |
| 3 | The gate: ticket modal, answers, recall, intake | **complete** |
| 4 | BA as an agent + the headless gate + enforcement | **complete** |
| 4b | Engineer and QA + the verdict gate | **complete** |
| 7 | Right-sizing: BA decides effort, every role scales to it | **complete** |
| 8a | Autopilot: chaining, refresh, live feed, retry loop | **complete** |
| S1 | Standalone spike: BA through the SDK from Node | **passed 2026-09-03** |
| S2 | Standalone shell: Electron main + renderer to parity | **complete 2026-09-04** |
| S3 | Cutover: delete `extension/`, no host reference outside `NOTICE` and history | **done**; last deletion 2026-09-05 |
| 8b | Worktrees: branch and worktree per ticket, commits, guard, no serialising | **complete 2026-09-05**, verified live |
| 9a | Ship: sync at Ready, re-check, squash merge, push, remove, auto-ship, no-git/no-remote | **complete 2026-09-05**, verified live |
| 9b | Sign and notarise the app | config written; **needs the person's credentials** (steps in the 9 plan) |
| 12 | Chat: one conversation with BA per ticket, every message is intake | **complete 2026-09-05**, verified live |
| 10 | The face: plain words, the work order, live cards, one-box intake, the wall | **complete 2026-09-06**, verified live |
| 11 | Memory: `.foreman/memory.md` from what tickets proved (A17) | confirmed, no design yet |

Plans 5 and 6 were folded into 8 and 9.

- Spec of record: `docs/spec/foreman-rev2.md` (A1–A18; A16 is the app, A17 memory, A18 chat)
- Plan 12: `docs/specs/2026-09-05-foreman-chat-design.md` and
  `docs/plans/2026-09-05-foreman-chat.md`
- Plan 10: `docs/specs/2026-09-05-foreman-face-design.md` (three directions;
  C chosen) and `docs/plans/2026-09-06-foreman-face.md` (with the live record)
- Kickoff for the app: `docs/2026-09-03-standalone-kickoff.md`
- S2 plan: `docs/plans/2026-09-04-foreman-standalone-shell.md`
- Plan 8b: `docs/plans/2026-09-05-foreman-worktrees.md` (the app version, with
  the live record); `2026-09-03-foreman-worktrees.md` is the host-era draft it
  superseded
- Plan 8 design: `docs/specs/2026-09-02-foreman-autopilot-design.md` (8b is
  the Worktrees section, with an "as built" note)
- Plan 9: `docs/specs/2026-09-05-foreman-ship-design.md` and
  `docs/plans/2026-09-05-foreman-ship.md` (with the live record and the 9b steps)
- Plan 7 design and plan: `docs/specs/2026-09-02-foreman-right-sizing-design.md`,
  `docs/plans/2026-09-02-foreman-right-sizing.md`
- Earlier designs and plans: `docs/specs/`, `docs/plans/`, by date
- The extension era: `docs/archive/host-contracts/`

Source layout is in `CLAUDE.md`.

## Next: Plan 11 (memory); 9b when credentials exist

Why the Rev 3 redirect, in one paragraph: a real "update readme" ticket once
produced 26 criteria and 12 assumptions, nothing moved between stages without
a click, the board never refreshed while agents wrote, there was no way to see
what an agent was doing, and nothing ever reached git. The audience is a
non-technical person, so every one of those is a defect. Plans 7 and 8a fixed
the first four.

- **Plan 9b — Sign.** Everything but the credentials is in place:
  `electron-builder.signed.yml`, `npm run dist:signed`, four env vars. The
  exact steps are at the end of `docs/plans/2026-09-05-foreman-ship.md`.
- **Plan 11 — Memory.** A17 is confirmed: `.foreman/memory.md` written by
  main at ship time from what tickets proved, read by every role through
  one store tool, never crossing projects. Needs its design and plan.

### The three features the person expects (raised 2026-09-04)

**A17 and A18 were confirmed as written on 2026-09-05**: memory is a
distilled `.foreman/memory.md` written by main at ship time from what
tickets proved, read by every role through one store tool; chat is with BA
only and every message is intake, with a message after the design gate
being a recall. Plan 12 (chat) is designed and planned; Plan 11 (memory)
waits for Plans 12 and 10. The paragraphs below are the state before the
amendments, kept for the reasoning.

- **Chat inside a ticket.** Nothing owns it. The nearest surfaces today are
  the intake box, the answer-a-question flow, and the activity feed, all
  one-way. The open decision is what the chat *is*: a conversation with BA
  that revises requirements, a way to steer Engineer mid-run, or both. Those
  are different features with different gate implications. Proposed as
  amendment **A18** and Plan 12.
- **Memory.** Spec §6 and A3 planned to reuse the host's memory engine; A16
  superseded that and nothing replaced it. Today "memory" is the typed
  handoff files in `.foreman/`, read by each role through the store tools;
  nothing carries context across tickets or projects. Needs its own design:
  what is remembered, where it lives, how a role retrieves it. Proposed as
  amendment **A17** and Plan 11.
- **Remote or mobile board.** Recorded in A16 as a later, small, read-only
  feature over `.foreman/`. No plan.

**Recommended order:** push → A17 and A18 written as amendments → chat (Plan 12) before
the face (Plan 10), since Plan 10 restyles the ticket and should know chat is
part of it → memory (Plan 11) wherever the audience needs it first.

**What you get for free, and must not re-litigate:**

- A role's tool set is constructed, not filtered: `roles.ts` names its store
  tools and natives, the in-process MCP server exposes only those, and
  `claudePlugin.test.ts` asserts the agent frontmatter agrees. Adding a role
  means adding a row and a frontmatter file.
- The `PreToolUse` guard is defense in depth. It keys the QA rule on both
  `agent_type` and `FOREMAN_ROLE`, verified live.
- Tool names are `mcp__foreman__<tool>` and agents register as
  `foreman:<name>`. A guessed name fails silently.

## Verified live for Plan 10 (2026-09-06)

Six tickets seeded at every stage on `~/foreman-demo`, the autopilot paused,
1440 × 900. The full table is in `docs/plans/2026-09-06-foreman-face.md`.
Five columns and both checks fit with no horizontal scroll; every card
carries one live line and no chip; the work order says what is happening
and what needs you before the chat and the record; the DOM grep for the old
words found nothing. Not exercised: a real run under the new words.

What Plan 10 changed that later plans rely on: `words.ts` (`ROLE_WORD`,
`STAMP_WORD`, `liveLine`, `statusLine`, `needsYou`); `STAGES` labels; the
`shipped` stage folded under Ready in `StageColumn`; `ForemanDialog`'s
`layout="order"`; `GateActions.canSendBack`; `Chip.tsx` gone; the intake's
one box with `titleFrom`.

## Verified live for Plan 12 (2026-09-05)

Two tickets on `~/foreman-demo`, auto-ship on, every message typed into the
chat. The full table is in `docs/plans/2026-09-05-foreman-chat.md`; the shape:

| Check | Result |
|---|---|
| Reply | One message answered BA's five questions; BA re-ran 1 s later with the reply prompt, wrote complete, Engineer started 0.5 s after. |
| Change during Building | Recalled to BA with the message as the reason; Engineer finished first; BA restarted 65 ms after it settled; rebuilt, passed, auto-shipped. Intake → Shipped with two messages typed. |
| More at Shipped | Created FM-002 from the message, titled from its first sentence, BA on it. |
| BA's voice | After the server fix, BA's reply landed as a `ba` message on its first write. |
| Found and fixed | The MCP shape dropped `reply` (four runs looked like BA ignoring three instructions); questions inside `write_requirements` bypassed the chat; the guard missed `git -c k="a b" commit`; the modal was 200 px on an empty board; the modal went stale after a send. |
| Interrupt | A message 22 s into BA's run: cut in 3 ms, closed as `interrupted`, BA restarted 300 ms later with the chat. |

What Plan 12 added that later plans rely on: `chat.md` and `TicketRecord.chat`;
`send_message` (withheld; main interrupts BA, then writes); `write_requirements.reply`
and `written_at`; `RunStatus 'interrupted'`, `runs.interrupt`, `RunRequest.signal`;
`task: 'reply'` on a run and `replyDue` in `autopilot.ts`; `ChatSection` as the
ticket's first section; `Send back to BA` at Review only.

## Verified live for Plan 9a (2026-09-05)

Three tickets on `~/foreman-demo` with a bare remote; two clicks in total.
The full table is in `docs/plans/2026-09-05-foreman-ship.md`; the shape:

| Check | Result |
|---|---|
| Manual ship | FM-001 from the modal: one squash commit on `master`, pushed to the remote, worktree and branch gone, ticket at Shipped. |
| Re-sync | FM-003, cut before that ship, was merged with `master` within 500 ms, QA's recorded command re-run and passing, `checked_against` updated. |
| Auto-ship | Toggle on; the autopilot shipped FM-003 itself 16 s later, pushed. |
| A false premise | FM-002 asked for docs of shortcuts the app lacks; BA blocked it with the reason. The card wrongly read "stopped without a result" — fixed: a block or a question is a result. |
| Found and fixed | `deriveStage` sent notes-newer-than-verdict to Review on a PASS; now QA's turn regardless, which is what a resolved merge needs. |
| Seen, not fixed | The Shipped column is off the right edge at 1440 px. Plan 10. |

What 9a added that later plans rely on: the `shipped` stage (terminal, in
`deriveStage`); `checked_against`, `sync`, `recheck`, `ship`, `shipped` on
`ticket.md`; `nextRun` returns Engineer (resolve) or QA (re-check) at Review;
`nextShip` and `shippable` in `transitions.ts`; `app/main/ship.ts`; the
`resolve` task on a run and its prompt; `settings.autoShip` (project paths);
IPC `ship_ticket`, `get_auto_ship`, `set_auto_ship`, change reason `ship`.

## Verified live for Plan 8b (2026-09-05)

One ticket on `~/foreman-demo`, seeded at BA, no click after launch. The full
table is in `docs/plans/2026-09-05-foreman-worktrees.md`; the shape:

| Check | Result |
|---|---|
| Chain | Intake → Review in **3 min 25 s** (BA 58 s, Engineer 60 s, QA 84 s), both gates PASS, `attempt` 0. |
| Worktree | `~/.foreman-worktrees/foreman-demo/FM-001` on `foreman/FM-001`, created at Engineer's `prepare_run`, recorded on the ticket with `base`. The session's `cwd`, named in the prompt. |
| Commits | `FM-001: Add a footer (engineer)`, four files, sha on `impl-notes.md`. QA changed nothing on disk, so no QA commit — the store never writes an empty one. |
| Project | `master` unmoved, tree clean but for the untracked `.foreman/`. |
| Guard | One `denied: Bash` on QA, which still passed with evidence. The guard is now one python process (`hooks/guard-store.py`); the bash version spawned seven per call. |
| Board | Branch chip on the card during and after building. The Review card is clipped at the right edge — Plan 10. |

What 8b changed that the next plan relies on: `prepare_run` answers
`{ cwd, worktree?, branch? }`; `ticket.md` carries `worktree`, `branch`,
`base`; `impl-notes.md` and `test-report.md` carry `commit` when the store
committed; `buildSpawnEnv` puts `FOREMAN_WORKTREE` in the env and the guard
confines writes to exactly that path; `tick` takes `isolated` and main answers
it from `headOf(project)`; agents are denied any git that moves refs or the
tree. A worktree is never removed yet — that is Plan 9's.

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
| Denials | The plugin guard denied QA's `Bash` twice in one real run (`permission_denials` on the result, logged as `denied: Bash, Bash`); QA still reported PASS with evidence. A `canUseTool` denial could **not** be forced by dropping `Glob` from QA: read-only natives are never permission-gated, so the allowlist does not reach them. The unit test stands for that path. |
| Killed mid-run | A ticket reset by hand while an old instance was alive was grabbed by it, then the instance was killed: the ticket carried `run:` and the new instance refused to double-start — correct, and it would have waited out `STALE_RUN_MS`. Main now reaps such orphans at startup (`runs.reapOrphans`). |
| Stalled rule | A QA run whose report was deleted by hand would not restart until `updated` was newer than the run's `ended_at`. That is `transitions.stalled` doing its job; the skill records the fixture consequence. |
| Tests | 388 → **507**: −6 that asserted the manifest, −21 `agentSession`, −4 `useAutopilot`, −4 transcript-reading; +vendored (65), +ipc/project/settings/roles/env/server/feed/runner/runs/autopilot. |

Facts that shaped the code, verified against the installed packages:

- The SDK is ESM-only and finds its binary via `import.meta.url`; main is
  emitted as ESM (`out/main/index.js` under `type: module`) with the SDK
  external. The preload is forced to CJS so the renderer stays sandboxed.
- `ipcMain.handle` rejections arrive wrapped, so `foreman:call` carries an
  `{ ok, value | error }` envelope and the preload rethrows.
- The person's `~/.claude/settings.json` theme and model are not read; the
  palette lives in `app/renderer/styles/theme.css`.
- electron-vite's dev pipe dropped main's console lines after startup once;
  main also writes `~/Library/Application Support/foreman/foreman.log`.

**Packaging.** `npm run dist` builds `dist/Foreman-0.1.0-arm64.dmg` (208 MB:
5.4 MB asar, 192 MB unpacked SDK and binary) with `electron-builder.yml` and
`build/entitlements.mac.plist`. The packaged app, launched from a shell
(`dist/mac-arm64/Foreman.app/Contents/MacOS/Foreman --project ~/foreman-demo`),
resolved the binary and plugin from `Resources/`, ran BA on a seeded ticket to
Dev with `PASS auto` in 2 min, and started Engineer; killed mid-Engineer and
relaunched, it logged `closed a engineer run left open by an earlier process`.
That live reap showed the stalled rule then blocked the restart, so a reaped
run now touches the ticket (`finish_run { orphaned: true }`); the dist on disk
predates that one-line fix. Two packaging facts: electron-builder packs
`dependencies` only, so the SDK lives there, not in devDependencies (the asar
once had fonts and no SDK, and the app quit silently); and `npmRebuild: false`
because there are no native modules and the rebuild walk crosses into linked
checkouts. **Unsigned means `open` and Finder refuse it** (Gatekeeper rejects
even an ad-hoc signature); a shell launch works, and Plan 9 signs.

Not exercised: Cmd-Q while a run is in flight (the run's process dies with the
app; the reap covers the record on next start).

## Verified live for S1 (2026-09-03)

Four runs of a spike script (deleted in S3; in git history before 2026-09-04)
against fresh worktrees of `~/foreman-demo`, each a real BA session. Three
passed; the one that failed is the most useful.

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
  any env source; the runner refuses to spawn if one survives stripping.
- **The plugin loads from a path.** `plugins: [{type:'local', path}]` gave the
  session `foreman:ba`, `foreman:engineer`, `foreman:qa` and the PreToolUse
  guard.
- **An in-process MCP server over the store works.** `createSdkMcpServer` with
  `tool()`s calling `ticketStore` directly; BA read the ticket, read the repo,
  and wrote `requirements.md` with `completeness`, and the store derived the
  stage. Constraint "silence never advances" held with no host in the loop.
- **`cwd` is just an option.** The worktree was the session's cwd.

What run 3 taught, and what the runner does about it:

- **Run the role as the main-thread agent, not as a subagent.** In run 3 the
  main session launched BA through the Agent tool *in the background*, ended
  its own turn, and `query()` yielded its result at 10 s. The in-process MCP
  server is serviced over the query's control channel, so every store call BA
  made after that failed with "interrupted before a result was received".
  `agent: 'foreman:ba'` removes the hop, and the role's `tools:` allowlist
  binds the session itself.
- **`strictMcpConfig: true` is required.** Without it a role's session mounted
  every MCP server the person has configured for themselves, the claude.ai
  connectors included — Gmail's `send_message` was a listed tool inside a BA
  session. `settingSources: ['project']` did not remove them (they come from
  `~/.claude.json`, not settings).
- **Set the model explicitly.** With project-only settings the session falls
  to the SDK default. `roles.ts` decides the model per role.
- **Bare `allowedTools` shadow `canUseTool`.** A tool named in `allowedTools`
  is auto-approved before the callback runs. That is the intended split — the
  allowlist grants, the callback denies everything else — but it means
  `canUseTool` cannot audit granted calls. The PreToolUse guard can.

## History: what the extension era proved, and still holds

These were verified live between 2026-08-31 and 2026-09-03 inside the old
host. The mechanisms moved into the app unchanged; the numbers are from then.

**Plan 8a (2026-09-03).** Two tickets at Dev, one board load, not one click:
Engineer → QA on each, every hand-off within 25 ms of the previous close,
CONCERNS reaching Review as the loop table says. Found live and fixed: the
frontmatter closing fence matched `---` mid-string (QA quoted a diff stat), so
a passed ticket read as malformed; raw tool names reached the feed, against
A14; two Engineers on one workspace would have edited the same file, so the
tick started one Engineer or QA per workspace until 8b's worktrees.

**Plan 7 (2026-09-02).** The same request shape that produced 26 criteria on
2026-09-01 produced 2 (`small`) and 5 (`standard`); BA's own sizing fit the
caps both times, so the store's clamp was never needed. A `small` Engineer
edited one line and ran no tests, as the depth section asks; QA passed it by
inspection citing `README.md:3`. Worth watching: standard tickets sit at the
assumption cap exactly.

**Plan 4b (2026-09-01).** The verdict clamp held against an agent that wanted
to pass: `PASS` with one of two criteria reported → `NOT_VERIFIED`; `PASS`
with blank evidence → `NOT_VERIFIED`; `WAIVED` → rejected; only both with
evidence → `PASS`. That is `NOT_VERIFIED` holding in the store, not in a
prompt. The QA guard's shell-shaped hole (`cat > src/x.ts` around a
`Write|Edit` rule) was found by the QA agent itself and closed with a
redirection parser. One unreadable directory under `.foreman/` no longer takes
down the board.

**Plan 4 (2026-09-01).** BA, given a one-sentence request, wrote criteria and
assumptions each citing a real `file:line`, asked no questions, claimed
`completeness: complete`, and the ticket advanced with `by: auto`. It also
corrected a false premise in the request and recorded it as an assumption.
When its tools were denied it refused to invent a ticket from a fixture in
`STATUS.md` and refused to record a `blocked` verdict to paper over a
permissions failure. The doctrine, from BMAD's headless mode: *infer
everything, ask nothing, never invent*; `basis` on every assumption is
Foreman's addition, because under unattended advance nobody reads the criteria
before Dev starts.

### The residual risk, stated plainly

**QA runs on Claude, so Claude grades its own work.** Spec §4 step 5 put QA on
Codex for exactly this reason; that was overridden on evidence
(`docs/archive/host-contracts/2026-09-01-codex-and-subagent-identity.md`):
a Codex session got none of Foreman's enforcement while still getting all of
its tools, and Codex was not signed in. Two structural brakes stand in its
place: QA is never constructed with `Edit` and the guard denies it writing any
path that does not look like a test file, by `Write` or through the shell; and
the store recomputes the verdict from the evidence. Known limits of the first
brake, both failing safe: test-path patterns are a convention, and `sed -i` is
refused outright for QA.

### Two shape bugs found by agents working a real ticket (2026-09-01)

**BA wrote 26 criteria as plain strings** because the tool's `inputSchema`
declared `criteria` as an array with no `items`. Every id was `undefined`, so
the modal rendered blank rows, `write_impl_notes` rejected every `covers` id,
and the ticket could not leave Dev. An Engineer session probed a dozen id
schemes, was refused each time, **declined to edit `.foreman/` directly**, and
reported the ticket as unadvanceable. The same session found that every
assumption carried the id `A-1` (`nextId` read the raw input prefix, not the
ids already assigned).

Fixed at both ends: every array in every tool schema carries an `items`
shape, and `normaliseCriteria` / `normaliseQuestions` / `normaliseAssumptions`
accept a bare string or an object under several key names, keep supplied ids,
fill gaps from the output, and drop an entry with no text rather than render
a blank row.

**The lesson:** an agent-facing tool schema is the contract, and an undeclared
array shape is an open question the agent will answer for you.

## Decisions locked

- **Base:** Foreman's own Electron app (A16). Closed-source; `NOTICE` records
  the MIT helpers copied from Nimbalyst and the OFL fonts.
- **Engine:** Claude Code through the Agent SDK on the Max subscription.
  `ANTHROPIC_API_KEY` never set, stripped from every spawn. **QA runs on
  Claude, not Codex** — see the residual-risk section.
- **Roles:** the plugin's agents as main-thread agents, per-role in-process
  MCP servers as the tool boundary, the `PreToolUse` guard as defense in depth.
- **Identity:** job-ticket manila, stamp-pad indigo `#3B3A8F`, Zilla Slab +
  IBM Plex Mono, the gate stamp as the signature.
- **The design gate is by exception** (A10). BA runs on submit and
  auto-advances when it asserts completeness with no unanswered questions.
  Silence never advances a ticket.
- **Effort is BA's call** (A12), **worktrees per ticket and a ship at the end**
  (A13), **plain language on every surface** (A14).
- **Tickets are files on disk.** `.foreman/<id>/`, one markdown file per role.
  Git history is the audit trail. Main is the only writer.

## Known constraints

- **Node 24** (`nvm use 24`). npm 10 on Node 22 fails the install.
- **The board polls rather than watching the filesystem** as a backstop, and
  main pushes `foreman:changed` on every store write so the poll rarely
  matters. Every 3 s while anything is in flight, 15 s otherwise.
- **Unsigned.** Finder and `open` refuse the packaged app until Plan 9 signs.

## Environment gotchas found the hard way

- **`ELECTRON_RUN_AS_NODE=1`** is set in VS Code integrated terminals. Always
  launch with `env -u ELECTRON_RUN_AS_NODE`.
- **Never start a second instance while one is alive.** The single-instance
  lock makes the new process exit at once with no window.
- **The first launch on a machine opens a folder dialog** and CDP cannot
  answer it. Pass `FOREMAN_PROJECT` or `--project` when driving the app.
- **`~/Documents` is TCC-restricted** for agent shells and sometimes for the
  app after a relaunch: `ls` prints nothing and exits 0, `scandir` returns
  `EPERM`. Check the store path is readable before debugging a dead board;
  use `test -e`, not `ls`. This is why `~/foreman-demo` is where it is.
- **The shell's `grep` is ugrep.** `\[` patterns silently match nothing; use
  `grep -F` for fixed strings. And zsh does not word-split an unquoted
  variable, so `for f in $files` sees one word.
- **`claude` in the shell is a function** wrapping `claude-auto-retry` that
  dies without a terminal; a nested CLI needs `command claude` and `--model`.
- **Use fontsource `latin-*` entrypoints.** The unscoped ones inline every
  subset as base64.

## Project skills and hooks (`.claude/`)

One skill: **`running-foreman`** — the launch loop, the traps, where main's
log is, seeding tickets, and `cdp.mjs`, a CDP driver
(`node .claude/skills/running-foreman/cdp.mjs open-board out.png`). The
`verifying-host-contracts` skill was the cost of the extension era and went
with it; its one transferable sentence is constraint 3 in `CLAUDE.md`.

**`graphify`** — vendor skill (`graphifyy` on PyPI, CLI at
`~/.local/bin/graphify`). `graphify-out/` is gitignored; `.graphifyignore`
keeps graphify's own docs out of the graph. The three Nimbalyst graphs under
`~/.graphify/` are left on disk and no longer referenced; delete them when
convenient.

Five hooks. Three are ours, pipe-tested against real stdin payloads:

| Hook | Event | Behaviour |
|---|---|---|
| `verify.sh` | Stop | If anything under `app/` changed, run tests and typecheck; block with the failing output if either fails. |
| `guard-foreman-store.sh` | PreToolUse `Write\|Edit` | Deny direct edits to `.foreman/**`, pointing at the store tools instead. Edit and Write only; a Bash heredoc still gets through. |
| `check-env.sh` | SessionStart | Warn loudly if `ANTHROPIC_API_KEY` is set. |

Two are graphify's (`hook-guard search` on `Bash|Grep`, `hook-guard read` on
`Read|Glob`); they inject guidance rather than blocking. Graphify also installs
**git** hooks that rebuild the graph after every commit and checkout, so a
rebuild line in Bash output proves nothing about the Claude Code hooks.

## Housekeeping

- **`~/Documents/GitHub/nimbalyst`** (the pinned checkout) is no longer used
  by anything. `~/Documents/GitHub/nimbalyst-latest` (a worktree of upstream
  main, f9f0232) stays for diffing `app/main/session/vendor/` on an SDK bump.
- **`~/Documents/GitHub/CCAR-P`** carries the extension era's real tickets:
  `.foreman/FM-001` at Review, `README.md` with 221 uncommitted insertions
  from two Engineer runs, and an untracked `scripts/__tests__/`. Nothing ships
  until Plan 9; clean up or keep as the first real ship candidate.
- **`~/foreman-demo`** after the 9a live run: `master` at `be50491` (two
  squash commits on `sample app`), `origin` → `~/foreman-demo-remote.git`
  (bare, in sync), FM-001 and FM-003 shipped, FM-002 blocked at BA, no
  worktrees. Auto-ship is **on** for it in `settings.json`. Reset to the
  sample: `cd ~/foreman-demo && git reset -q --hard 4a6f6e8 && git push -q -f
  origin master && git clean -fdq && rm -rf .foreman ~/.foreman-worktrees/foreman-demo`.
- `dist/` holds an unsigned DMG that predates the orphan-touch fix, 8b and 9.
- No dev instance is running (the 8b/9a session killed its own). Launch from
  the Foreman repo, never from the demo: `npx` in another directory pulls a
  global electron-vite that cannot find Electron.
