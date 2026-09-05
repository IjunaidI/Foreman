# Foreman Ship (Plan 9) — implementation plan

**Design:** `docs/specs/2026-09-05-foreman-ship-design.md`. Read it first;
this plan is the order of work and what each step must show.

**Goal:** A Ready ticket reaches the project's branch as one squash commit,
pushed when there is somewhere to push, with its worktree gone; a person
ships with one click or, per project, not at all; every other Ready ticket
stays green as main moves.

## Global constraints

- Node 24. `npm run test:run` and `npm run typecheck` clean before every commit.
- Never set `ANTHROPIC_API_KEY`. `worktree.ts` stays the only module that runs git; `ship.ts` orchestrates.
- Commit message on the project's branch, verbatim: `<id>: <title>`.
- Ship runs one at a time. A ship in flight is `ship: { started_at }` on the ticket.
- Auto-ship is per project and **off by default**. Manual ship allows `PASS`, `CONCERNS`, `WAIVED`; auto-ship only a `PASS` by QA.
- A non-git project ships with no commit and no refusal. A detached HEAD, staged changes, or overwritten unstaged files refuse with a reason naming the cause.
- Every stop for a person is one of those refusals; nothing else waits.

## Tasks

### Task 1: The git verbs

`worktree.ts` gains `currentBranch`, `mergeBase`, `mergeInto` (returns `{ ok }`
or `{ conflict: files }`, leaving the merge in progress), `abortMerge`,
`squashMerge` (refuses on staged changes; returns the sha), `push` (returns
`'pushed' | 'no-remote' | { error }`), `removeWorktree`. Tests against
temporary repositories and a bare remote.

```bash
npm run test:run -- app/main/store/worktree.test.ts
```

### Task 2: The schema, the stage, the decisions

`TicketFile`: `checked_against`, `onto`, `sync`, `recheck`, `ship`, `shipped`.
`StageId` gains `shipped`; `STAGES` a column. `deriveStage({ shipped })`.
`nextRun` at Review; `nextShip`. `RunOptions.task`. Pure tests for each.

```bash
npm run test:run -- app/shared app/main/store/stageDecision.test.ts
```

### Task 3: The store's ship records

`beginShip`, `endShip`, `markSynced`, `markRecheck`, `markShipped`;
`writeTestReport` records `checked_against` and clears `recheck`;
`writeImplNotes` clears `sync`. `readTicket` derives `shipped`.

```bash
npm run test:run -- app/main/store/ticketStore.test.ts
```

### Task 4: `ship.ts`

`createShips(deps)` with `ship(id)`, `sync(id)`, `shippingFor(id)`. A fake
git and a fake check in tests; a real repository for one end-to-end case.

```bash
npm run test:run -- app/main/ship.test.ts
```

### Task 5: The resolve prompt and the rubric

`promptFor(role, id, { task: 'resolve', files })`; `runs.ts` passes `task`
through; `tick` reads it off `ticket.sync`. `engineer.md` gains "When main
moved".

### Task 6: Main wiring

`settings.autoShip: string[]`; Extra `ship_ticket`, `get_auto_ship`,
`set_auto_ship`; the autopilot ships after a tick when on; `ChangedReason`
gains `ship`.

### Task 7: The board

Masthead Auto-ship toggle; the modal's Ship section at Review (button, state,
result, the refusal reason verbatim); `SHIPPED` chip; the Shipped column.

### Task 8: Docs and the live check

STATUS rows; the live table from the design's Testing section.

### 9b: Signing

`electron-builder.signed.yml` extends the unsigned config with signing and
notarisation on, driven by `CSC_NAME`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`,
`APPLE_TEAM_ID`; `npm run dist:signed`. Steps for the person, verbatim, in
STATUS. Not verifiable from an agent session.
