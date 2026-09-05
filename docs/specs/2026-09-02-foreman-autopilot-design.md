# Foreman Autopilot on Worktrees — Design (Plan 8)

**Status:** 8a implemented 2026-09-03 and verified live on CCAR-P (see STATUS.md); 8b not started
**Implements:** spec amendment A13 (roles chain unattended, the board refreshes,
a live feed, a worktree and branch per ticket, commits on the branch, the
QA-fail loop), under A11 (the default is unattended).
**Amends:** `deriveStage` from `2026-08-29-foreman-store-and-design-gate-design.md`;
the `TicketFile` and `ImplNotesFile` schemas; the Engineer and QA rubrics; the
guard.
**Host contracts it rests on:** `docs/archive/host-contracts/2026-09-02-sendprompt-cwd-and-transcripts.md`.
**Does not touch:** `gateDecision`, the design gate, `WITHHELD_FROM_AGENTS`'s
meaning (it grows by two), effort sizing, any label a person reads (Plan 10).

## Purpose

Today a ticket moves only when a person opens it and clicks `Run X`, the board
shows stale cards until something else reloads it, nothing tells you what an
agent is doing, a QA failure is a dead end, and nothing ever reaches git. For
the audience in A11 every one of those is a defect. This design makes the
pipeline run itself from intake to a green branch, visibly.

## Two plans from one design

The work splits cleanly, and the first half is where the pain is:

- **Plan 8a — Autopilot.** Roles chain, the board refreshes, the ticket shows a
  live feed, a QA failure loops back to Engineer with a bounded retry. Roles
  still work in the workspace.
- **Plan 8b — Worktrees.** Every ticket gets a branch and a worktree; Engineer
  and QA work there and nowhere else; the store commits their work.

Nothing in 8a is thrown away by 8b: 8a introduces `prepare_run`, which answers
"where does this role work?", and in 8a the answer is always the workspace.

## The runner

### What decides the next role: pure

`nextRun(record): RoleId | null` moves out of `TicketModal` into
`board/transitions.ts`, and grows the rules the modal never had:

| Ticket state | Next |
|---|---|
| at `intake` or `ba`, no requirements | `ba` |
| at `ba`, requirements present but held (open question, `partial`, `blocked`) | **none** — waiting on a person |
| at `dev`, design passed | `engineer` |
| at `qa` | `qa` |
| at `review` | none |
| malformed, or retry exhausted | none |

A person's decision is never pre-empted: a held design gate is a stop, and only
an answer or an approval, which reload the board, lets the runner continue.

### What starts it: the autopilot

`board/autopilot.ts` owns one function, `tick(records)`. After every board
load it walks the tickets and, for each with a `nextRun` and no run in flight,
starts that role through `startRole` (which already guards against a double
start). Because `sendPrompt` resolves only when the session ends, the run's
completion reloads the board, which ticks again, which starts the next role.
That is the whole chain.

**It cannot spin.** Before restarting a role on a ticket, the autopilot checks
that the ticket's `updated` timestamp changed since that role last ran on it.
If a session ended and left no evidence — the agent crashed, refused, or was
denied its tools — the ticket is marked **stalled** in memory, the card says so,
and the modal's manual `Run X` is the way forward. A stall is never retried
silently, because the memory note on ungranted tools is exactly this failure:
it looks like a correctly-held gate.

**It is on by default and can be paused.** A masthead toggle, `Auto`, persists
per workspace in host storage under `foreman.autopilot`. Off means the runner
never starts anything; the manual buttons stay. A11 says the default is on.

**One ticket builds at a time until 8b.** Every role works in the workspace
until worktrees land, so two Engineers at once would edit the same files.
`tick` starts at most one Engineer or QA per workspace; BA is read-only and is
not held back. Found on the first live run, where CCAR-P had two tickets at
Dev. 8b removes the rule.

**It lives in the panel.** The backend module cannot call `sendPrompt`, so the
chain runs while the Foreman panel is mounted. If the person navigates away
mid-run, the session in flight finishes (the host owns it) and the next role
starts when the panel is next mounted and ticks. That is acceptable for 8a and
is recorded as a limit.

### Where a role works: `prepare_run`

A new backend tool, **withheld from agents**:

```
prepare_run({ id, role }) → { cwd, branch?, worktree? }
```

It records `run: { role, started_at }` on `ticket.md` — a durable "in flight"
that survives a panel remount and lets the board show a running state it did
not start — and answers where the role works. In 8a that is the workspace. In
8b, for Engineer and QA, it is the ticket's worktree, created on first call.

Its pair, also withheld:

```
finish_run({ id, session_id }) → { ok }
```

Called when `sendPrompt` resolves. Clears `run`, and appends
`{ role, session_id, started_at, ended_at }` to `runs[]` on the ticket, so the
live feed can find the transcript exactly afterwards and the audit trail names
every session that touched the ticket.

A `run` older than thirty minutes with no `finish_run` is treated as stale by
the board: shown as stalled, not as running.

## The board refreshes

`useTickets` polls `list_tickets`: every 3 seconds while any run is in flight
(by the in-memory set or by a fresh `run` on any ticket), every 15 seconds
otherwise, and on window focus. `useTicketDetail` polls its ticket every 3
seconds while that ticket is in flight. No filesystem watcher: the store is the
projection and the poll is cheap.

## The live feed

### The source

The Claude CLI writes a transcript for every session Foreman starts, at a path
the host contract gives exactly, and the real work is in the subagent file
beside it. Nothing the agent does is needed; the feed reads what the CLI
already writes.

### The tool

A new backend tool, **not withheld** but granted to no agent:

```
get_run_log({ id }) → {
  role: RoleId | null,
  running: boolean,
  events: Array<{ at: string; kind: 'text' | 'tool'; summary: string }>,
}
```

Resolution, in `store/runLog.ts`, pure over a filesystem it is handed:

1. `configDir` = `CLAUDE_CONFIG_DIR` if set, else `~/.claude`. The project
   directory is `projects/<workspacePath with every non-alphanumeric → '-'>`.
2. If the ticket's latest `runs[]` entry has a `session_id`, that file. Otherwise
   the newest `.jsonl` whose first line's `content` is the prompt Foreman sends
   for this ticket and the role in `run`.
3. Read the main file and every `<session>/subagents/*.jsonl`. Keep `assistant`
   lines. Sort by `timestamp`. Emit the last 60.

### The summaries

The feed speaks in sentences, not tool names, per A14 — this is the one
plain-language surface that lands before Plan 10, because the feed does not
exist yet and there is no label to rename later:

| Tool | Summary |
|---|---|
| `Read`, `Glob`, `Grep` | `Reading src/sidebar.js` / `Looking for *.test.js` / `Searching for "renderSidebar"` |
| `Edit`, `Write`, `NotebookEdit` | `Editing README.md` / `Writing src/search.js` |
| `Bash` | `Running npm test` — the `description` field if present, else the command's first 60 characters |
| `mcp__…foreman_get_ticket` | `Reading the ticket` |
| `…foreman_write_requirements` / `write_impl_notes` / `write_test_report` | `Recording the requirements` / `Recording what was built` / `Recording the test results` |
| `…foreman_ask_question` | `Asking you a question` |
| `Task` / `Agent` | `Handing to Engineer` (from `subagent_type`) |
| anything else | the tool name |
| assistant text | first line, up to 120 characters |

Paths are shown relative to the workspace (or worktree).

### On screen

- **The card**, while running: a second line under the title, `Engineer ·
  Editing README.md · 2m`, and the left rail pulses indigo. Under
  `prefers-reduced-motion` it does not pulse.
- **The modal**: an `Activity` section above `Summary` whenever a `run` is in
  flight or `runs[]` is non-empty, showing the events newest-last with relative
  times, refreshing with the detail poll. Collapsed to its last three lines once
  the run is over.

## The QA loop

### Evidence, not a command

A non-passing verdict has to send the ticket back to Engineer, and Engineer's
re-work has to send it forward to QA again, with nothing telling the ticket
where to go. So the store records one more fact and `deriveStage` reads it:

- `impl-notes.md` gains `written_at`, set by the store on every write.
- `writeTestReport` increments `retry.attempt` when the recorded verdict is
  `FAIL` or `NOT_VERIFIED`.

`deriveStage` becomes:

| Evidence | Stage |
|---|---|
| design gate not passed | `ba` |
| no implementation | `dev` |
| no verdict | `qa` |
| verdict `PASS` or `WAIVED` | `review` |
| verdict `CONCERNS` | `review` — everything passed; a person reads the concern there |
| verdict `FAIL` / `NOT_VERIFIED`, impl notes **newer** than the verdict | `qa` — Engineer has re-worked; QA runs again |
| verdict `FAIL` / `NOT_VERIFIED`, `attempt < limit` | `dev` — Engineer's turn |
| verdict `FAIL` / `NOT_VERIFIED`, `attempt ≥ limit` | `qa` — held; the card shows `RETRY 3/3` in red as it already does |

`retry.limit` stays 3. Only a human `Send back to BA` resets it, as today.

### What Engineer is told

The re-run prompt names the failure: *"QA failed Foreman ticket FM-003 on
attempt 1 of 3. Use the foreman:engineer subagent to fix it."* `engineer.md`
gains a short section, *When you are re-run after a FAIL*: read the test
report first, fix what failed, do not touch what passed, and say in `notes`
what changed. The `covers` rule is unchanged.

## Worktrees (Plan 8b)

### Placement

Outside the workspace, beside it: `<parent of workspace>/.foreman-worktrees/<workspace
basename>/<ticket id>`, on branch `foreman/<ticket id>` cut from the current
`HEAD`. Not inside the workspace, because the host's workspace watcher would
index every worktree as if it were the project, and the worktree's own copy of
`.foreman/` would shadow the real one.

`ticket.md` records `worktree`, `branch`, and `base` (the commit the branch was
cut from — Plan 9's sync reads it).

### Lifecycle

- **Created** by `prepare_run` on the first Engineer run, with `git worktree add
  -b foreman/<id> <path>`. BA never gets one; it is read-only and reads the
  workspace.
- **Committed** by the store: `writeImplNotes` and `writeTestReport` run `git
  add -A && git commit -m "<id>: <title> (<role>)"` in the worktree, skipping
  when there is nothing to commit. Agents never run git; the commit is the
  store's record that the notes describe what is on the branch.
- **Removed** at ship (Plan 9) or when a ticket is deleted. Never on a failure.

### Enforcement

`guard-store.sh` gains one rule for `foreman:engineer` and `foreman:qa`: a
`Write`, `Edit`, `NotebookEdit`, or Bash redirection target whose path does not
contain `/.foreman-worktrees/` is denied, with the reason naming the worktree.
The QA test-path rule still applies on top. The rule is path-shaped and
ticket-independent, like the existing ones, so it needs no identity.

The session's cwd is still the workspace (host contract), so the prompt says:
*"Work only inside `<worktree>`. Start every shell command with `cd
<worktree> &&`."* Reads of the workspace are not denied — an agent that reads
the wrong copy of a file will build against stale code and QA will catch it —
but writes are.

### As built in the app (2026-09-05)

A16 removed the host limit this section worked around. The worktree is the
session's `cwd` (`prepare_run` returns it; `runs.ts` passes it to the runner),
so the prompt says only *"Your working directory is the ticket's worktree at
`<path>`. Work only inside it."* The guard reads the path from
`FOREMAN_WORKTREE` in the spawn env, the way it reads `FOREMAN_ROLE`, and
denies a write that resolves outside *that* worktree — exact, not
marker-shaped, so FM-001 cannot write into FM-002's checkout — with relative
targets resolved against the payload's `cwd` and a leading `cd`. It also
denies Engineer and QA any git subcommand that moves refs or the tree,
because "agents never run git" had no enforcement. The autopilot's
one-at-a-time rule stays for a project that is not a repository and is off
for one that is (`tick(…, { isolated })`, answered by `headOf(project)` each
tick). Plan: `docs/plans/2026-09-05-foreman-worktrees.md`.

### Costs accepted

- A worktree has no `node_modules`. `engineer.md` says: if the project has a
  lockfile and the worktree has no `node_modules`, install first. A ticket's
  first build is a minute slower.
- The person cannot try the feature in the app they are running until it
  ships. A "run this ticket's version" affordance is Plan 10's.
- A workspace that is not a git repository gets no worktree: `prepare_run`
  returns the workspace and the card says `no branch`. Plan 9 initialises
  repositories.

## Files

```
extension/src/board/transitions.ts        nextRun (moved from the modal, extended)
extension/src/board/autopilot.ts          tick, stall detection, the Auto setting
extension/src/board/useTickets.ts         polling
extension/src/board/useTicketDetail.ts    polling while in flight
extension/src/board/agentSession.ts       prepare_run / finish_run around sendPrompt; re-run prompt
extension/src/board/TicketCard.tsx        running line, pulse
extension/src/board/TicketModal.tsx       Activity section; Run X reads nextRun
extension/src/board/ActivityFeed.tsx      new
extension/src/board/Masthead.tsx          Auto toggle
extension/src/store/stageDecision.ts      the loop rules
extension/src/store/runLog.ts             new — transcript resolution and summaries, pure
extension/src/store/worktree.ts           new (8b) — git worktree add / commit, over execFile
extension/src/store/ticketStore.ts        run / runs / written_at / attempt; commits (8b)
extension/src/store/ticketSchema.ts       RunRecord, worktree fields
extension/src/backend.ts                  prepare_run, finish_run, get_run_log; WITHHELD gains two
extension/claude-plugin/agents/engineer.md  re-run section; worktree section (8b)
extension/claude-plugin/agents/qa.md        worktree section (8b)
extension/claude-plugin/hooks/guard-store.sh worktree rule (8b)
```

## Testing

- **Pure:** `nextRun` over every row of its table; `deriveStage` over every row
  of the loop table including the newer-than comparison; `runLog` over fixture
  transcripts copied from the 2026-09-02 headless run (main file plus a
  subagent file), asserting the summaries verbatim.
- **Store:** `written_at` set; `attempt` increments only on `FAIL` /
  `NOT_VERIFIED`; `prepare_run` records `run`, `finish_run` moves it to `runs[]`;
  (8b) a temp git repository gets a worktree and a commit per role write, and
  a non-git root gets the workspace back.
- **Panel:** the autopilot starts exactly one role per eligible ticket per tick,
  never a held one, never a stalled one, nothing with `Auto` off; polling
  intervals switch with in-flight state; the card shows the running line.
- **Guard:** (8b) piped payloads for Engineer writing inside and outside a
  worktree path, through `Write` and through a redirection.
- **Structural:** `claudePlugin.test.ts` asserts the two new withheld tools are
  in no allowlist and named in the guard.
- **Live:** through the app (the Terminal launch works). One ticket from
  intake to Review with no click after `Create ticket`; the feed visible in the
  modal during Engineer; a deliberately failing ticket looping once and passing
  on the second attempt; (8b) the branch and worktree existing, the workspace
  untouched, and a write outside the worktree denied.

## Out of scope, deliberately

- Sync with main, conflict resolution, re-check, squash merge, push, auto-ship
  — Plan 9.
- Column labels, the ticket's restructure beyond the Activity section, the
  visual pass — Plan 10.
- A host patch to give `sendPrompt` a `cwd`. Not needed; recorded in the host
  contract as a one-field option if the prompt-plus-guard route ever proves
  insufficient.
- Running the chain outside the panel. Recorded as a limit above.
