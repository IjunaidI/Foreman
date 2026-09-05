# Foreman Chat (Plan 12) — implementation plan

**Design:** `docs/specs/2026-09-05-foreman-chat-design.md`. Read it first;
this plan is the order of work and what each step must show.

**Goal:** Every ticket has one conversation with BA. The request is its first
message; BA's questions and replies land in it; a person's message answers
what is open, reopens the requirements, recalls a built ticket, or becomes a
new ticket, decided by the store from the ticket's state. A message never
advances a ticket. BA is interrupted for a message it has not read; Engineer
and QA never are.

## Global constraints

- Node 24. `npm run test:run` and `npm run typecheck` clean before every commit.
- Main is the only writer of `chat.md`. BA's entries arrive through
  `ask_question` and `write_requirements`; the person's through `send_message`,
  which no role's server is built from.
- `send_message` never sets a gate and never calls `reconcile` with a
  `complete` on disk: it sets `partial` first, so the only way past the design
  gate stays BA asserting completeness with nothing open.
- Interrupt BA, then write. Never the other order.
- No column, label, or restyle beyond the chat section itself (Plan 10).

## Tasks

### Task 1: The schema and the chat file

`ChatMessage { id, from: 'person' | 'ba', at, text, question_id?, answers? }`,
`ChatFile { messages }`, `TicketRecord.chat: ChatFile | null`. In
`ticketStore.ts`: `readChat`, `appendMessage(root, id, entry)` assigning
`M-n` from the ids on disk; `readTicket` carries `chat` (an unreadable
`chat.md` is `malformed` like any role file). `createTicket` writes `M-1`
from the summary when it is non-empty.

```bash
npm run test:run -- app/main/store/ticketStore.test.ts
```

### Task 2: BA's voice

`askQuestion` appends a `ba` message with `question_id` after the
requirements write. `writeRequirements` takes `reply?: string` and appends a
`ba` message when it is non-blank. `tools.ts`: `write_requirements.reply` in
the schema and the handler.

```bash
npm run test:run -- app/main/store/ticketStore.test.ts app/main/tools.test.ts
```

### Task 3: `sendMessage`

The verb, in order: refuse at Review and Shipped with a reason; append the
person's message; answer every open question with the text and record
`answers`; set `completeness: partial` (a `blocked` file loses its `reason`);
recall when the design gate has passed, reason = the text; touch `updated`.
`tools.ts`: `send_message` in the table and in `WITHHELD_FROM_AGENTS`;
`MUTATING` picks it up. Store tests for each state in the design's table,
plus: the gate stays absent after a message on a `complete` file with an
open question; a message on a ticket with no `requirements.md` appends and
touches only.

```bash
npm run test:run -- app/main/store/ticketStore.test.ts app/main/tools.test.ts app/main/session/roles.test.ts app/main/claudePlugin.test.ts
```

### Task 4: Interrupt

`runner.ts`: `RunRequest.signal?: AbortSignal`; an aborted signal fires the
existing interrupt with status `interrupted` and the error
`Interrupted: the person wrote on the ticket.` `runs.ts`: each run holds an
`AbortController`; `interrupt(role, id)` aborts and resolves when the run
has settled (finish_run done, listeners called), or at once when nothing is
in flight.

```bash
npm run test:run -- app/main/session/runner.test.ts app/main/runs.test.ts
```

### Task 5: The reply prompt

`RunOptions.task: 'resolve' | 'reply'`; `StartRunArgs` and `RunRequest` the
same. `promptFor('ba', id, { task: 'reply' })` gives the design's sentence.
`tick` passes `reply` when the last chat message is the person's and the
ticket has a `requirements.md`. `runs.ts` passes it through.

```bash
npm run test:run -- app/main/session/roles.test.ts app/shared
```

### Task 6: Main wiring

`send_message` in main's extra handlers: `await runs.interrupt('ba', id)`,
then the store verb, then `notify({ reason: 'store', id })`, then
`autopilot.schedule()`. The guard's `WITHHELD` tuple gains `send_message`;
`claudePlugin.test.ts` asserts the frontmatter and the guard agree with
`WITHHELD_FROM_AGENTS`.

```bash
npm run test:run -- app/main/ipc.test.ts app/main/claudePlugin.test.ts
```

### Task 7: The rubric

`ba.md`: step 1 reads the chat, newest last, and names the last person
message as what is being answered; step 6 asks for `reply` on every run
after the first. The tools line does not change.

```bash
npm run test:run -- app/main/claudePlugin.test.ts
```

### Task 8: The board

`ChatSection.tsx` (both sides, a question marked open until answered, the
composer with the placeholder table from the design, the live feed line
under it while BA runs, the new-ticket offer at Review and Shipped).
`foremanClient.sendMessage`, `useTicketDetail.send`. `TicketModal`: the chat
first, the questions section gone, `Send back to BA` at Review only.

```bash
npm run test:run -- app/renderer
```

### Task 9: Docs and the live check

STATUS rows; the live table from the design's Testing section, on
`~/foreman-demo`, through the CDP driver in the running-foreman skill.
