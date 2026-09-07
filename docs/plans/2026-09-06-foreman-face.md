# Foreman The Face (Plan 10) — implementation plan

**Design:** `docs/specs/2026-09-05-foreman-face-design.md`, direction **C, the
wall**, chosen by the person on 2026-09-06. Read it first; this plan is the
order of work and what each step must show.

**Goal:** Every word a person reads is plain; the ticket says what is
happening and what needs them before anything else; a card carries one live
line; intake is one box; Shipped folds under Ready so five columns and two
checks fit 1440 px; the board is the wall: big quiet slab headings, plain
paper cards, wide manila check bands; a ticket opens full-window as a work
order with the chat down the left and the record down the right.

## Global constraints

- Node 24. `npm run test:run` and `npm run typecheck` clean before every commit.
- Nothing on disk changes: stage ids, gate ids, role ids, file names, tool
  names, the chat's entries. Only labels.
- One vocabulary module, `app/renderer/board/words.ts`, owns every word.
  A component never spells a role or a stage itself.
- The identity holds: manila, stamp-pad indigo, Zilla Slab, IBM Plex Mono
  for ids, counts and stamps, the stamp as the signature. No shadows, no
  gradients, no new colour.
- The stamp stays in capitals; nothing else does. No tracked-out labels.
- The old acronyms never render: a test greps the DOM.

## Tasks

### Task 1: The words

`words.ts`: `ROLE_WORD` (the planner, the builder, the checker), `STAGE_WORD`
(Requests … Ready, Shipped), `STAMP_WORD` (NOT CHECKED for `NOT_VERIFIED`),
`EFFORT_WORD` (a small job …), `count(n, one, many)`; `statusLine(record,
nowMs)` for the ticket and `liveLine(record, nowMs)` for the card, each
returning `{ text, tone: 'quiet' | 'live' | 'needs-you' | 'stalled' }`.
`stages.ts`: labels and empty lines from the design's table.

```bash
npm run test:run -- app/renderer/board/words.test.ts app/shared
```

### Task 2: The card and the masthead

`TicketCard`: id, title, stamp, the live line; `Chip.tsx` and its test
removed; the left rule's colour from the line's tone. `Masthead`: the
design's words and the tally "n in progress · m needs you".

```bash
npm run test:run -- app/renderer/board/TicketCard.test.tsx app/renderer/board/BoardPanel.test.tsx
```

### Task 3: One box

`IntakeDialog`: one textarea, "What do you want built?", one button, "Send
to the planner"; the title from `titleFrom`.

```bash
npm run test:run -- app/renderer/board/IntakeDialog.test.tsx
```

### Task 4: Shipped under Ready

`BoardPanel` renders the five stages; `StageColumn` for `review` takes the
shipped tickets and folds them at its foot, "Shipped · n", closed by
default, newest first when open.

```bash
npm run test:run -- app/renderer/board/BoardPanel.test.tsx
```

### Task 5: The work order

`TicketModal` becomes the work order: full-window (`ForemanDialog` gains a
`layout="sheet" | "order"`), two columns — the chat and the activity down
the left, the record down the right — under a header with the id, title,
stamp and the status line, and the needs-you block (the plan check's
buttons, or Ship) directly under it and only when something needs the
person. Section order and words from the design. `GateActions` takes the
words; `ImplNotesSection`, `TestReportSection` the words and "n of m done".

```bash
npm run test:run -- app/renderer/board/TicketModal.test.tsx app/renderer/board/GateActions.test.tsx
```

### Task 6: The wall

`board.css`: column heads as slab headings in sentence case, the count
beside in mono; no rules between columns; cards as plain paper (no border,
the left rule only, the paper a shade lighter than the wall); the check
thresholds as wide bands of the tertiary manila with the count large and
the one word "Needs you" in indigo; the work order's two-column layout at
full window; the breathing card unchanged.

```bash
npm run test:run -- app/renderer
```

### Task 7: No old word anywhere

`face.test.tsx`: a fixture at every stage, the board and the ticket
rendered, and none of `BA`, `QA`, `Dev`, `Intake`, `Review`, `REQ`,
`NOTES`, `TESTS`, `GATE`, `NOT_VERIFIED`, `Engineer`, `foreman/` in the
text; the sections in the design's order; the needs-you block absent on a
building ticket and present on a held one.

### Task 8: Docs and the live check

STATUS rows; screenshots at 1440 × 900 of the board with a ticket at each
stage and of the work order, through the CDP driver; no horizontal scroll.

---

## Done 2026-09-06

Tasks 1–8 in two commits on `main`; 669 → **684 tests**, typecheck clean.
Every word a person reads now comes from `app/renderer/board/words.ts`;
`face.test.tsx` renders a board and a work order at every stage and greps
the DOM for the old vocabulary. Found on the way:

- **`inFlight` and `stalled` take a clock.** The first `liveLine` called them
  without one, so a fixture "three minutes in" read as stale under a test
  that ran later than its `NOW`. The clock threads through `needsYou`,
  `liveLine` and `statusLine`; the card passes it on.
- **"Ready · ready".** The stage word and the live line said the same thing
  at Ready; the status line drops the repeat.
- **The intake dialog's heading and its box shared a label**, so the box
  could not be found by it. The heading is "New request"; the box keeps
  "What do you want built?".
- The Shipped column is gone from the board; `shipped` stays a stage id and
  a `STAGES` entry, folded under Ready by `StageColumn`.

### Verified live

`~/foreman-demo` seeded with one ticket at every stage (the autopilot paused
in settings so nothing moved), the window at 1440 × 900, driven over CDP.

| Check | Result |
|---|---|
| Five columns fit | `boardScrollWidth === clientWidth === 1440`; both checks as manila bands with the count; Shipped folded at the foot of Ready as "Shipped · 1". |
| The cards | "waiting for the planner", "needs you · 2 questions" (amber rule), "the builder · 3 min" (indigo rule, breathing), "waiting for the checker", "ready · not everything was checked"; no chip, no file name, no acronym. |
| The masthead | "5 in progress · 2 need you", "Paused", "Ships on its own", "New request". |
| The work order at Planning | Status "Planning · needs you · 2 questions · a standard job"; the needs block "The planner asked 2 questions. Reply in the chat."; the chat down the left with both questions marked "waiting on you"; the record down the right in the design's order. |
| The work order at Building | "Building · the builder · 4 min · a standard job"; no needs block; "The builder is working…" disabled; "Where the work is" last. |
| The work order at Ready | The Ship button and the plan check's "Send it back" in the needs block, then the chat with "Ask for more as a new request", "2 of 2 done", "What was checked · PASS", the command and the evidence. |
| No old word | The DOM grep for `BA`, `QA`, `Dev`, `Intake`, `Review`, `REQ`, `NOTES`, `GATE`, `NOT_VERIFIED`, `Engineer` found nothing on the board or on any of the three work orders. |

Not exercised live: a real run under the new words (the autopilot was
paused). The words on the activity feed, the chat's live line and the start
buttons are unit-tested; the next live run of any ticket shows them.
