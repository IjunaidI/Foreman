# Foreman The Face — Design (Plan 10)

**Status:** implemented and verified live 2026-09-06 as direction **C, the
wall**, chosen by the person that day (see the plan's Done section,
`docs/plans/2026-09-06-foreman-face.md`). As built: the status line drops
the live line's word when it repeats the stage's; the intake dialog is
headed "New request" over the one box; the plan check's approve and skip
appear only when the planner left the plan incomplete with nothing to
answer, and Send it back at Ready only.
**Implements:** spec A14 (plain language on every surface) under A11 (the
audience is not an engineer) and A18 (the chat is the ticket's first thing).
**Amends:** every label a person reads; `STAGES` labels and empty lines; the
card; the ticket; the intake dialog; the masthead; the Shipped column's
place. Nothing on disk and nothing in the domain: stage ids, gate ids, role
names in code, the files, the tools.
**Does not touch:** the pipeline, the store, the roles' rubrics, the guard,
the manila-and-indigo identity, the two typefaces, the stamp.

## Purpose

The board was designed for the person who built it. It says BA, Dev, QA,
REQ, NOTES, GATE 2, NOT_VERIFIED, `foreman/FM-001`, and it puts the
acceptance criteria above the question the planner is waiting on. The
person in A11 wants to see three things on any ticket, in this order: what
is happening, what needs them, and what they asked for. Everything else is
the record, worth keeping and worth reading second. This design changes
the words and the order, fixes what the live checks found (the Shipped
column off the right edge at 1440 px, the Review card clipped), and picks
a look the app can grow into.

## The words

Every surface uses one vocabulary. The stage a ticket is at, the role
working on it, and the column it sits in share a root, so a person learns
five words and reads the whole board with them.

| Today | On screen | Where |
|---|---|---|
| Intake · BA · Dev · QA · Review · Shipped | Requests · Planning · Building · Checking · Ready · (Shipped, under Ready) | columns, stage line |
| BA · Engineer · QA | the planner · the builder · the checker | cards, chat, activity, buttons |
| Design gate · Awaiting your approval | Plan check · Needs you | the threshold |
| Verdict gate · Awaiting QA verdict | Test check · Being checked | the threshold |
| Run BA / Run Engineer / Run QA | Start planning / Start building / Start checking | the ticket |
| Approve design · Waive… · Send back to BA | Approve the plan · Skip the check… · Send it back | the plan check |
| Summary | What you asked for | the ticket (the request, `M-1`) |
| Acceptance criteria | What done looks like | the ticket |
| Assumptions | What Foreman decided for you | the ticket |
| Implementation · n covered | What was built · n of m done | the ticket |
| Test report · PASS | What was checked · stamp | the ticket |
| Ship · Ready to ship. | Ship · Ready to ship. (unchanged: it is plain) | the ticket |
| Chat with BA | Chat with the planner | the ticket |
| Activity · Engineer is working | Activity · The builder is working | the ticket |
| REQ · NOTES · TESTS · GATE 1 · GATE 2 chips | gone: they name files | cards |
| SMALL · STANDARD · FULL chip | a small job · a standard job · a big job, in the stage line | the ticket |
| RETRY 1/3 chip | Fixing · try 2 of 3, in the live line | cards, stage line |
| `foreman/FM-001` chip · NO BRANCH | gone from cards; "Where the work is" stays on the ticket | the ticket |
| UNVERIFIED chip | not checked yet, in the live line at Ready | cards |
| SHIPPED · NOT PUSHED | Shipped · not pushed | cards |
| PASS · CONCERNS · FAIL · WAIVED · NOT VERIFIED | PASS · CONCERNS · FAIL · WAIVED · NOT CHECKED | the stamp |
| 3 open · 1 at a gate | 3 in progress · 1 needs you | the masthead |
| Auto / Paused | Running on its own / Paused | the masthead |
| Auto-ship / Ship by hand | Ships on its own / You ship | the masthead |
| New ticket | New request | the masthead |
| BA stopped without a result | The planner stopped without a result | cards |
| Nothing being specified. (etc.) | Nothing being planned. / Nothing being built. / Nothing being checked. / Nothing ready. / No requests. | empty columns |

Rules the table follows, for any label added later:

- **Sentence case, plain verbs, no acronyms.** A person "sends it back"; they
  do not "recall". The stamp is the one thing in capitals, because a stamp is.
- **The system speaks about itself as Foreman**, and about its roles by what
  they do. "Foreman decided for you", "the planner asked".
- **A count is a phrase**: "2 of 5 done", never "2/5". "Try 2 of 3".
- **Errors say what to do.** "Foreman could not read this ticket. Open
  `.foreman/FM-003/ticket.md` and fix the front matter." stays as it is.
- **The chat's placeholders stay** (Plan 12 wrote them in this voice).

## The ticket, restructured

Top to bottom, so what matters most is what you see first:

1. **Header**: the id, the title, the stamp when there is one.
2. **The status line, in words.** One sentence built from the state:
   "Planning · the planner is reading your request (40 s)", "Needs you ·
   the planner asked 2 questions", "Building · the builder has been at it
   for 3 min · a standard job", "Fixing · try 2 of 3", "Ready · passed every
   check", "Shipped as 6b8f210 onto master · pushed". This replaces the
   stage line, the effort segment, the retry segment and the running button.
3. **What needs you**, only when something does: the plan check's buttons
   when the plan is waiting on an approval, the Ship button at Ready, and
   nothing otherwise. The chat's composer is the answer to a question, so a
   question needs no separate control.
4. **Chat with the planner** (Plan 12, unchanged in substance).
5. **Activity**, while a role is on it; the last three lines after.
6. **What done looks like**, **What Foreman decided for you**.
7. **What was built**, **What was checked**.
8. **Where the work is** (the branch and worktree), last, in the mono face.

"What you asked for" is the chat's first message, so the Summary section
goes. The plan check's footer is folded into (3): it appears where it is
needed rather than at the foot of every ticket.

## The card

A card carries the id, the title, the stamp, and **one live line**:

- while a role works: "the builder · 3 min"
- when the ticket needs the person: "needs you · 2 questions" or "needs
  you · approve the plan"
- when a role stopped with nothing: "the planner stopped without a result"
- at Ready with something unchecked: "not checked yet"
- while shipping: "shipping"; shipped: "shipped 6b8f210" or "shipped · not pushed"
- when a fix is under way: "fixing · try 2 of 3"

The chips go. The left rule stays and is the one colour that changes:
indigo for a run in progress, amber for needs-you or stalled, plain
otherwise. The breathing animation on a running card stays; it is the
only motion on the board and it answers a real state.

## Intake is one box

One field, "What do you want built?", multi-line, and one button, "Send to
the planner". The title is the first sentence, cut at a word inside sixty
characters (Plan 12's `titleFrom`, already used for a new request from the
chat). The dialog closes and the card appears in Requests with "the planner
· 0 s" on it. No title field: a person asked to name the thing before
describing it names it badly and resents the box.

## The Shipped column

Six columns and two thresholds do not fit 1440 px. Shipped stops being a
column: it is a folded list at the foot of Ready, "Shipped · 3", closed by
default, opening to the cards in ship order, newest first. The five columns
A14 names then fit with their thresholds, and the last card is never
clipped. The `shipped` stage id and `STAGES` entry stay; only the board's
rendering of that stage changes.

## Three directions

The identity is fixed: manila, stamp-pad indigo, Zilla Slab and IBM Plex
Mono, the stamp as the signature (CLAUDE.md, A14). What is open is the
shape of the board and of the ticket. Each direction below keeps the words,
the ticket order, the card and the intake above; they differ in where the
ticket opens and how much of the board is chrome.

### A. The clipboard (recommended)

The board stays five columns with the two thresholds as ruled channels. A
ticket opens as a **sheet from the right edge**, 560 px, over the last two
columns, with the board still visible and still live on the left. The
sheet is the job ticket clipped to the board: you can watch a card change
column while its chat is open. Column heads lose the tracked capitals and
become slab headings in sentence case with the count beside them; the
thresholds keep their tinted channel and gain the one word that matters,
"Needs you · 2", in indigo.

```
┌ Foreman  notesboard        3 in progress · 1 needs you   [Running on its own] [You ship] [New request] ┐
│ Requests 0 │ Planning 1 │▒Plan▒│ Building 1 │ Checking 0 │▒Test▒│ Ready 1        ║ FM-002  PASS auto  ✕ │
│            │ ┃FM-003    │▒check▒│ ┃FM-002   │            │▒check▒│ ┃FM-001       ║ Let Pro users pick…   │
│ No         │ ┃needs you │▒ 1 ▒│ ┃the      │ Nothing    │▒ — ▒│ ┃ready       ║ Building · the        │
│ requests.  │ ┃2 questions│▒needs▒│ ┃builder  │ being      │▒▒▒▒▒│ ┃            ║ builder · 3 min       │
│            │            │▒you ▒│ ┃· 3 min  │ checked.   │      │ Shipped · 2 ▸ ║ ── Chat with the      │
│            │            │      │           │            │      │               ║    planner ────────── │
└───────────────────────────────────────────────────────────────┴───────────────╨───────────────────────┘
```

Why it is the recommendation: it keeps "watching it move" (A11's phrase)
while the person is talking to the planner, which is the moment they most
want to see the card move; it needs no new layout primitive beyond the
sheet; and it fixes both clipping bugs by construction.

### B. The rail

One list, not columns. Each ticket is a row; across the row runs a rail of
the five stages with the two checks as notches, and the ticket's position
is a filled segment. Rows sort by what needs the person, then by activity.
A ticket opens inline, expanding the row. This is the better shape on a
narrow window and the more legible one with thirty tickets, but it gives
up the columns, and with them the feeling of work moving left to right
that the columns give for free. Worth choosing if the person expects many
tickets in flight at once.

```
│ FM-003  Add a word count           Requests ●━━ Planning ○── Plan check ┆ Building ○── Checking ○── Test check ┆ Ready ○   needs you · 2 questions │
│ FM-002  Let Pro users pick a colour Requests ○── Planning ○── ─────────── ┆ Building ●━━ Checking ○── ─────────── ┆ Ready ○   the builder · 3 min      │
```

### C. The wall

The columns stay, and everything gets bigger and quieter: stage names as
large slab headings, cards as plain paper with the title in display size
and the live line under it, no rules between columns, the thresholds as
wide bands of the tertiary manila with the stamp glyph. The ticket opens
full-window, like a work order laid on the desk, with the chat down the
left and the record down the right. The most striking of the three and the
most work: two layouts for the ticket, and a board that reads well only
with a handful of tickets per column.

## Files

```
app/shared/stages.ts                labels and empty lines
app/renderer/board/words.ts         the vocabulary: role words, status lines, stamp words, counts
app/renderer/board/TicketCard.tsx   the live line; chips gone
app/renderer/board/Chip.tsx         removed, with its tests
app/renderer/board/TicketModal.tsx  the order above; status line; needs-you block; the sheet (A)
app/renderer/board/GateActions.tsx  the plan check's words; rendered inside needs-you
app/renderer/board/IntakeDialog.tsx one box, titleFrom
app/renderer/board/Masthead.tsx     the words
app/renderer/board/BoardPanel.tsx   Shipped under Ready; the sheet
app/renderer/board/StageColumn.tsx  the folded Shipped list
app/renderer/styles/board.css       the direction's treatment; column heads; the sheet
app/claude-plugin/…                 untouched
```

## Testing

- **Pure:** `statusLine(record)` for every state in the ticket section;
  `liveLine(record)` for every card state; the stamp words; `titleFrom`
  already tested.
- **Board:** no acronym from the old table appears in the rendered board or
  ticket for a fixture at each stage (a test that greps the DOM for `BA`,
  `QA`, `Dev`, `REQ`, `NOTES`, `GATE`, `NOT_VERIFIED`); Shipped folds under
  Ready and opens; the intake sends one box; the ticket's sections come in
  the order above; the needs-you block appears only when something does.
- **Live**, on `~/foreman-demo` at 1440 × 900: the five columns and both
  thresholds fit with no horizontal scroll; a ticket at each stage opened
  and screenshotted; the chat used from the sheet while the card moves.

## Out of scope, deliberately

- Any change to what is on disk or to a tool. The audit trail keeps its
  ids, and `stage: ba` stays `ba` in `ticket.md`.
- A dark theme. The manila is the identity; one theme until someone asks.
- The remote or mobile board (A16).
