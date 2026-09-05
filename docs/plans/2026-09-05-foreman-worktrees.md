# Foreman Worktrees (Plan 8b) — for the app

**Rewrites** `2026-09-03-foreman-worktrees.md`, which was written for the
Nimbalyst host. What changed between the two: the runner takes the worktree
as the session's `cwd` (A16), the spawn env already carries `FOREMAN_ROLE` to
the guard, and there is no panel — main owns runs and the autopilot. The
store and board sections survive nearly unchanged; the session section shrinks
to "pass the worktree as `cwd`" and the guard becomes exact rather than
marker-shaped.

**Goal:** Every ticket that reaches Engineer gets its own branch and git
worktree beside the project; the store commits each role's work; Engineer and
QA are confined to the worktree; and because tickets no longer share files,
the one-ticket-at-a-time rule 8a needed goes away for git projects.

**Spec:** A13 (worktree per ticket), A16 (the worktree as `cwd`).
`docs/specs/2026-09-02-foreman-autopilot-design.md`, "Worktrees (Plan 8b)".

## Decisions that differ from the draft

| Draft (host) | App | Why |
|---|---|---|
| Session cwd is the workspace; the prompt says `cd <worktree> &&` | The worktree **is** the session's `cwd`; `runs.ts` already passes `place.cwd` | A16. Relative paths now resolve inside the worktree, so the prompt shrinks to one sentence. |
| Guard denies any write whose path lacks `/.foreman-worktrees/` | Guard reads **`FOREMAN_WORKTREE`** from the spawn env and denies a write that resolves outside *that* path | Exact: Engineer on FM-001 cannot write into FM-002's worktree. Same mechanism as `FOREMAN_ROLE`, verified live in S2. When the env var is absent (no worktree, or a person's own session) the rule does not apply. |
| Relative `Write` targets denied | Resolved against the payload's `cwd`, and against a leading `cd` for Bash | The hook payload carries `cwd`. |
| Autopilot serialises building roles "until a worktree exists on the board" | `tick` takes `isolated: boolean`; main answers it from `headOf(project)` each tick | Pure and testable; a non-git project keeps 8a's rule, a git project drops it. |
| — | Guard also denies Engineer/QA a `git` subcommand that moves refs or the tree | "Agents never run git" was a constraint with no enforcement. |

## Global constraints

- Node 24. `npm run test:run` and `npm run typecheck` clean before every commit.
- Never set `ANTHROPIC_API_KEY`. `env.ts` is the only place the spawn env is built.
- Placement, verbatim: `<parent of project>/.foreman-worktrees/<project basename>/<ticket id>` on branch `foreman/<ticket id>`, cut from the project's `HEAD`.
- `ticket.md` records `worktree`, `branch`, `base`, written by `prepare_run` with `touch: false`.
- BA never gets a worktree.
- Commit message, verbatim: `<id>: <title> (<role>)`. The store commits; agents never run git. Nothing to commit means no commit.
- A worktree is never removed by this plan.
- Prompt sentence, verbatim: `Your working directory is the ticket's worktree at <worktree>. Work only inside it.`
- A project that is not a git repository with a commit gets no worktree; `prepare_run` returns the project and the card says `NO BRANCH` once building has happened.
- Every CSS selector under `.foreman-root`. Commits end with the Co-Authored-By line.

## File map

| File | Responsibility |
|---|---|
| `app/main/store/worktree.ts` (new) + test | `worktreePath`, `branchName`, `headOf`, `ensureWorktree`, `commitAll`. The only module that runs git. |
| `app/shared/ticketSchema.ts` | `worktree`, `branch`, `base` on `TicketFile`; `commit` on notes and report. |
| `app/main/store/ticketStore.ts` + test | `prepareRun` returns `RunPlace`; role writes commit first. |
| `app/main/tools.ts` | `prepare_run` description. |
| `app/main/session/env.ts` + test | `FOREMAN_WORKTREE` in the spawn env when there is one. |
| `app/main/session/runner.ts`, `roles.ts` + tests | `worktree` on `RunRequest`; the prompt sentence; env built with it. |
| `app/main/runs.ts` + test | Passes `place.worktree` to the runner. |
| `app/claude-plugin/hooks/guard-store.sh` | The worktree rule; the store rule narrowed; the git rule. |
| `app/main/guardStore.test.ts` (new) | The guard run for real over piped payloads. |
| `app/main/claudePlugin.test.ts` | Structural. |
| `app/shared/autopilot.ts` + test, `app/main/index.ts` | `isolated`; main answers it from `headOf`. |
| `app/shared/types.ts`, `Chip.tsx`, `TicketCard.tsx` + test, `board.css` | Branch chip, `NO BRANCH`. |
| `app/renderer/board/TicketModal.tsx` | One line saying where the work is. |
| `app/claude-plugin/agents/engineer.md`, `qa.md` | "Where you work". |
| `STATUS.md`, this plan | Recorded; live results. |

---

### Task 1: `worktree.ts`

Tests (`app/main/store/worktree.test.ts`, against real temporary repositories):
placement beside the project; branch name; `headOf` null for a non-repo, null
for a repo with no commit, the sha otherwise; `ensureWorktree` null outside a
repo and creating nothing; creates on its branch cut from HEAD leaving the
project on its own branch and clean; idempotent; recreates a vanished
directory on the surviving branch; two tickets get two worktrees; `commitAll`
null when clean; commits new and changed files with the message, project's
branch does not move; never commits `node_modules`; commits with no git
identity as `Foreman <foreman@localhost>`.

```bash
npm run test:run -- app/main/store/worktree.test.ts      # 14 passed
```

### Task 2: The store gives out worktrees and commits into them

Store tests nest the temp root (`parent/app`) so worktrees are removed with it.
Eight new tests under `worktrees (Plan 8b)`: Engineer gets a worktree on the
first run and it is recorded without touching `updated`; QA gets the same one;
BA gets nothing; a non-repo returns the project and records nothing; notes
commit the worktree and carry `commit` and `branch`, and the project's branch
and tree are untouched; the report commits as QA; nothing changed means no
`commit`; notes write as before with no worktree.

```bash
npm run test:run -- app/main/store/ticketStore.test.ts   # all passed
```

### Task 3: The session works in the worktree

- `RunRequest.worktree?`; `promptFor` appends the sentence when set.
- `buildSpawnEnv(processEnv, shellEnv, role, worktree?)` sets `FOREMAN_WORKTREE`.
- `RunnerDeps.env(role, worktree?)`.
- `runs.ts` reads `place.worktree` and passes it.

Tests: `roles.test.ts` prompt with and without; `env.test.ts` the var present
only when given; `runner.test.ts` `env` called with the worktree; `runs.test.ts`
the runner receives `worktree` when the project is a repo.

```bash
npm run test:run -- app/main/session app/main/runs.test.ts
```

### Task 4: The guard confines Engineer and QA

`app/main/guardStore.test.ts` spawns `bash guard-store.sh` with a payload on
stdin and `FOREMAN_WORKTREE` / `FOREMAN_ROLE` in the env, as the CLI does.
Cases: `Write`/`Edit` inside allowed, outside denied naming the worktree,
relative resolved against `cwd`; QA test-path rule still on top; no env var
means no rule; Bash: relative redirect allowed (cwd is the worktree), absolute
outside denied, `cd <elsewhere> && >` denied, `cd sub && >` allowed, `tee`
outside denied, `2>&1` and `/dev/null` ignored, in-place edit allowed for
Engineer inside and still refused for QA; `git commit|checkout|reset|…`
denied, `git status|diff|log` allowed; the store rule still denies
`.foreman/` in every spelling and no longer catches `.foreman-worktrees/`.

```bash
npm run test:run -- app/main/guardStore.test.ts app/main/claudePlugin.test.ts
```

### Task 5: The autopilot stops serialising on a git project

`tick(records, start, nowMs, { isolated })`. When `isolated` is false the 8a
rule holds. When true, Engineer and QA start on every eligible ticket. Main
passes `isolated: (await headOf(project)) !== null` per tick.

```bash
npm run test:run -- app/shared/autopilot.test.ts app/main/autopilot.test.ts
```

### Task 6: The board says where the work is

`Chip` gains `{ kind: 'branch'; branch: string }` and `{ kind: 'no-branch' }`.
The card shows the branch when the ticket has one, `NO BRANCH` when it has
implementation notes and none. The modal prints one line under the stage:
`On branch foreman/FM-001 · <worktree>`.

```bash
npm run test:run -- app/renderer/board/TicketCard.test.tsx app/renderer/board/TicketModal.test.tsx
```

### Task 7: The rubrics

`engineer.md` and `qa.md` gain "Where you work": the working directory is the
ticket's worktree, `get_ticket` names it, never write outside it, install
first when there is a lockfile and no `node_modules`, never run git that
changes anything — the store commits when notes are written.
`claudePlugin.test.ts` asserts both name `worktree`.

### Task 8: Docs and the live check

`STATUS.md` rows for 8b; the design doc gets an "as built" note. Live, on
`~/foreman-demo` reset clean: a ticket from intake to Review with no click;
`~/.foreman-worktrees/foreman-demo/FM-001` on `foreman/FM-001` with two
commits (`(engineer)`, `(qa)`); the demo's `master` unmoved and its tree
clean; the branch chip on the card; main's log showing the worktree as `cwd`.

---

## Done 2026-09-05

All eight tasks, seven commits on `main`, 507 → **567 tests**, typecheck
clean. The guard became one python process (`hooks/guard-store.py`, with
`guard-store.sh` as the wrapper `hooks.json` names) because the bash-and-
python version spawned seven processes per decision and timed out its own
suite; the piped tests in `app/main/guardStore.test.ts` cover every rule.

### Verified live

`~/foreman-demo` reset clean, one ticket seeded at BA ("Add a footer"), the
app launched, no click after that.

| Check | Result |
|---|---|
| Chain | BA 58 s → Engineer 60 s → QA 84 s; **intake to Review in 3 min 25 s**, `retry.attempt` 0, both gates PASS. |
| Worktree | `~/.foreman-worktrees/foreman-demo/FM-001` on `foreman/FM-001`, created at Engineer's `prepare_run`; `worktree`, `branch`, `base` on `ticket.md`; `git worktree list` shows the project and the one worktree. |
| Session cwd | Main's log: `engineer starting: … Your working directory is the ticket's worktree at …/FM-001. Work only inside it.` The same sentence for QA. |
| Commits | One commit on the branch, `FM-001: Add a footer (engineer)`, four files, attributed to the person's git identity; `impl-notes.md` carries its sha. QA changed nothing on disk, so no QA commit and no `commit` on the report — the "nothing to commit means no commit" rule, live. |
| Project untouched | `master` still at `4a6f6e8`; `git status` in the project shows only the untracked `.foreman/`. The worktree is clean after both roles. |
| Guard | One `denied: Bash` during QA; QA still reported PASS with evidence citing `git diff 4a6f6e8..HEAD`, which the git rule allows. |
| Board | The branch chip `foreman/FM-001` on the card while Engineer worked and at Review; `Engineer working · 12s` above it. |
| Effort | BA declared `small`; the store raised it to `standard` (three criteria). |

Seen, not fixed: the Review card is clipped at the board's right edge (the
stamp is cut off). Layout, Plan 10.
