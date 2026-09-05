# Foreman Ship — Design (Plan 9)

**Status:** 9a implemented and verified live 2026-09-05 (see the plan's Done section); 9b (signing) needs the person's credentials.
**Implements:** spec A13's last two bullets (sync at Ready, re-check, squash
merge, push, remove the worktree, the auto-ship toggle, no-git and no-remote
handled) under A11 (the default is unattended and every stop has a reason).
**Amends:** `deriveStage` (one clause: a shipped ticket stays shipped);
`nextRun` (two cases at Review); the `TicketFile` schema; the Engineer rubric;
`STAGES` (a sixth column, Shipped — Plan 10 restyles it).
**Does not touch:** `gateDecision`, the verdict clamp, effort, the guard's
rules (a merge in progress is completed by the store's commit, not by git
run from an agent), any label a person reads (Plan 10).

## Purpose

After 8b a ticket ends on a green branch in a worktree beside the project, and
nothing in the project the person is looking at has changed. For the audience
in A11 that is not finished: they asked for a feature and the folder they
open does not have it. This design takes a ticket from Ready to the project's
branch, pushed, with the worktree gone, and keeps every other Ready ticket
green while main moves under it.

## Two plans from one design

- **Plan 9a — Ship.** Everything below. Verifiable on `~/foreman-demo` with a
  bare local remote.
- **Plan 9b — Sign and notarise the app.** A packaging change behind
  credentials only the person holds (Developer ID certificate, Apple ID,
  team id). The config is written so that supplying them is the whole step;
  it cannot be verified from an agent session. Recorded at the end.

## The ship, step by step

A ticket is **shippable** when it is at Review, its verdict gate is `PASS`,
`CONCERNS` or `WAIVED`, it has a `branch`, and nothing is in flight on it.
Ship runs in main (`app/main/ship.ts`), one ticket at a time, because each
ship moves the project's branch and the next one must see it.

1. **Not a git repository.** The work was done in the project itself (8b
   gave no worktree). There is nothing to merge: the ticket is marked shipped
   with no commit, and the card says so. Handled, not refused. Initialising a
   repository for the person is deliberately *not* done here: the first
   commit would be a decision about what in their folder becomes history, and
   that is theirs. Recorded as an open question for Plan 10's intake.
2. **Where it goes.** The branch the project has checked out at ship time
   (`git symbolic-ref HEAD`), recorded on the ticket as `onto`. Spec A13 says
   "main"; the person's project may call it `master`. A detached HEAD refuses
   with a reason.
3. **Sync.** Staleness is derived: the ticket's branch is stale when
   `merge-base(onto, branch)` is not `onto`'s head. If stale, the project's
   branch is merged *into the ticket's branch*, in the worktree, with
   `--no-edit`.
   - **Conflict.** The merge is left in progress and the conflicted files
     are recorded on the ticket under `sync`. `nextRun` then returns
     Engineer at Review, and the autopilot starts it with a *resolve* prompt
     naming the files. Engineer resolves and calls `write_impl_notes`; the
     store's commit completes the merge (a commit with `MERGE_HEAD` present
     is the merge commit), clears `sync`, and the ticket walks to QA by the
     existing loop table — notes newer than the verdict. That *is* the full
     re-check. A second ship attempt while a merge is still in progress
     aborts the stale merge first.
   - **Clean merge, main moved.** A fast re-check: the `command` QA recorded
     runs in the worktree with the login shell's env, time-boxed at ten
     minutes. Exit 0 records `checked_against` and continues. Anything else,
     or no recorded command, records `recheck` on the ticket, and `nextRun`
     returns QA at Review; QA writes a fresh report, which clears `recheck`
     and records `checked_against`; `PASS` leaves the ticket at Review, ready
     to ship again; `FAIL` enters the retry loop.
4. **Squash merge.** In the project, `git merge --squash <branch>` then one
   commit, `<id>: <title>`. Two refusals, both about the person's own work:
   staged changes in the project (they would be swept into the ship commit)
   and unstaged changes in files the ship touches (git refuses; the message
   names them). Unrelated dirty files and the untracked `.foreman/` are fine.
5. **Push.** If the project's branch has an upstream, `git push`. A push that
   fails leaves the ship done locally and records the error on the ticket;
   no remote records `no-remote`. Neither is a failed ship.
6. **Remove.** `git worktree remove --force` and `git branch -D` (a squash
   leaves the branch unmerged in git's eyes). The ticket records
   `shipped: { at, commit, onto, pushed }` and drops `worktree`.
7. **Re-sync the others.** Every other Ready ticket with a branch gets step
   3 now, sequentially, so it is green or already back with a role before a
   person looks at it.

A ship in flight is recorded as `ship: { started_at }` on the ticket, like a
run, so the board shows it and a second request refuses. It is cleared
however the ship ends.

## What decides, and where

- **`deriveStage`** gains one clause at the top: `shipped` present → the
  `shipped` stage. A shipped ticket never walks back.
- **`nextRun`** at Review: `sync.conflict` → Engineer; `recheck` → QA; else
  none. `manualRun` agrees, so the modal's button appears for both.
- **`nextShip(record)`**, pure, in `transitions.ts`: shippable and the verdict
  is a fresh `PASS` by QA (not `CONCERNS`, which is for a person to read
  first, and not `WAIVED`, which a person already touched). The autopilot
  ships these when the project's **Auto-ship** toggle is on. A person can
  ship any shippable ticket by hand.
- **The toggle** is per project, off by default (A13: "one button by
  default"), stored in main's settings as a list of project paths.
- **Sequence in the autopilot.** After each tick, if auto-ship is on, ship
  the first `nextShip` ticket; the settled ship schedules another tick.

## Files

```
app/main/store/worktree.ts     currentBranch, mergeBase, mergeInto, abortMerge, squashMerge, push, removeWorktree
app/main/ship.ts               the seven steps; sync on its own; the fast re-check
app/main/store/ticketStore.ts  beginShip, endShip, markSynced, markRecheck, markShipped; checked_against on QA write; sync cleared on notes
app/main/store/stageDecision.ts  shipped
app/shared/ticketSchema.ts     sync, recheck, ship, shipped, checked_against, onto
app/shared/types.ts, stages.ts  the shipped stage; chip kinds
app/shared/transitions.ts      nextRun at Review; nextShip
app/shared/autopilot.ts        RunOptions.task; tick passes it
app/main/session/roles.ts      the resolve prompt
app/main/runs.ts, autopilot.ts, index.ts, settings.ts, ipc   ship_ticket, get/set_auto_ship; the ship after a tick
app/claude-plugin/agents/engineer.md   "When main moved"
app/renderer/…                 Ship button and state in the modal; Auto-ship in the masthead; SHIPPED chip; the Shipped column
```

## Testing

- **Git verbs** against temporary repositories with a bare remote: merge
  clean, merge conflict leaves `MERGE_HEAD`, squash produces one commit and
  refuses on staged changes, push to a bare remote, no remote, remove.
- **Ship** with a fake runner: each step's record on the ticket; a conflict
  hands off; a failed fast check hands off; a ship then re-syncs the other
  Ready ticket; the non-git path; a second ship refused while one runs.
- **Pure:** `deriveStage` shipped; `nextRun`'s two Review cases; `nextShip`.
- **Live:** `~/foreman-demo` with a bare remote at `~/foreman-demo-remote`:
  two tickets to Ready; ship one by hand; the other re-syncs and stays green;
  auto-ship on; a third ticket ships itself; the project's `master` has three
  squash commits, the remote has them, no worktrees remain.

## Out of scope, deliberately

- Initialising a repository for a non-git project (see step 1).
- Any column label or restructure (Plan 10).
- Reverting a ship. Git has it; Foreman does not surface it yet.
