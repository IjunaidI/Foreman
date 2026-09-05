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

---

## Done 2026-09-05 (9a)

Tasks 1–8 in six commits on `main`; 567 → **629 tests**, typecheck clean.
Two things found on the way and fixed in the same plan:

- **The loop table sent a ticket to Review on any passing verdict even when
  the notes were newer.** A merge resolved at Review would never have been
  re-checked. `deriveStage` now reads notes newer than the verdict as QA's
  turn whatever the verdict said.
- **A ticket BA held on purpose read as stalled.** FM-002 below was blocked
  with a reason and the card said "BA stopped without a result". `stalled`
  now knows a block or an open question is a result.

### Verified live

`~/foreman-demo` reset, a bare remote at `~/foreman-demo-remote.git` added
as `origin`, three tickets seeded at BA, the app launched, then two clicks
in total: Ship on FM-001, and the Auto-ship toggle.

| Check | Result |
|---|---|
| Two tickets at once | FM-001 and FM-002 started BA in the same tick; 8b's isolation held. |
| A false premise | FM-002 asked to document keyboard shortcuts the app does not have. BA wrote `completeness: blocked` with the reason and four criteria it would have used, and the ticket held at BA with the design gate showing `1`. Left as the record. |
| Manual ship | FM-001 (footer, two commits on its branch) shipped from the modal: `bc0095e FM-001: Add a footer` on `master`, **pushed** to the bare remote, worktree and branch removed, ticket at Shipped, the modal reading `Shipped as bc0095e onto master · pushed`. Main had not moved, so no re-check ran. |
| Re-sync of the other Ready ticket | FM-003 (a README section) had its branch cut from the original master. Within 500 ms of FM-001's ship: `master` merged into `foreman/FM-003` (a merge commit with both parents), QA's recorded command re-run in the worktree and **still passing**, `checked_against` updated to `bc0095e`. |
| Auto-ship | Toggle flipped on in the masthead (`settings.json` gained the project path); the autopilot ticked and shipped FM-003 **16 s later** with no click: `be50491 FM-003: …` on `master`, pushed. |
| End state | `master` is three commits: `sample app`, the two squash commits; the remote matches; `git worktree list` shows the project alone; no `foreman/*` branch; `~/.foreman-worktrees/foreman-demo` empty. |
| Guard | Two `denied:` lines across the three runs (QA's shell and a Write; Engineer's shell), every role still finishing with evidence. |

Seen, not fixed: with six columns and two gates the Shipped column is off the
right edge of a 1440-wide window and the board scrolls to it. Plan 10 owns
the columns (A14 names five; Shipped may be a list under Ready rather than a
column).

### 9b: signing — steps for the person

Not verifiable from an agent session. What exists: `electron-builder.signed.yml`
(extends the unsigned config, `notarize: true`) and `npm run dist:signed`.

1. In Xcode → Settings → Accounts, add the Apple ID; in Certificates, create a
   **Developer ID Application** certificate. It lands in the login keychain.
2. At https://appleid.apple.com → App-Specific Passwords, create one.
3. In a terminal:

   ```bash
   export CSC_NAME="Developer ID Application: <name> (<TEAMID>)"
   export APPLE_ID="<apple id email>"
   export APPLE_APP_SPECIFIC_PASSWORD="<the password>"
   export APPLE_TEAM_ID="<TEAMID>"
   nvm use 24 && npm run dist:signed
   ```

4. `spctl -a -vv dist/mac-arm64/Foreman.app` must say `accepted` and
   `source=Notarized Developer ID`. Then `open dist/Foreman-0.1.0-arm64.dmg`
   works from Finder.

If step 3 fails on `identity: null`, remove that line from the signed config;
it is there so the file parses when `CSC_NAME` is unset.
