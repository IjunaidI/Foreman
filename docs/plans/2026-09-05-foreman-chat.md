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

---

## Done 2026-09-05

Tasks 1–9 in five commits on `main`; 629 → **669 tests**, typecheck clean.
Found on the way, all in the live check, all fixed in the same plan:

- **BA wrote its questions inside `write_requirements`**, not through
  `ask_question`, and the chat showed none of them. Every open question new
  to the file is now mirrored to the chat from that write too.
- **The MCP shape was the agent's contract, and it lacked `reply`.**
  `server.ts` builds each tool from its own zod shape; zod strips unknown
  keys, so three BA runs that *did* send a reply reached the store without
  one, and the agent's tool schema never showed the field. Four runs in a
  row looked like BA ignoring the rubric, the tool description and the
  prompt. The shape now carries `reply`, and `server.test.ts` asserts every
  shape names exactly the descriptor's properties. The lesson from
  2026-09-01 ("an agent-facing tool schema is the contract") has a second
  half: the schema the agent reads is the server's, not the board's.
- **A wordless answer is refused.** When the person's last message is newer
  than `written_at` on the requirements and the write carries neither a
  reply nor a question, the store refuses it naming the field. Seen live to
  turn one refusal into a reply on the next call.
- **The guard let `git -c user.name="Mohammad Junaid" commit` through**: the
  space inside the quoted option value ended the option matcher before
  `commit`, and the first Engineer committed its own work. Quoted strings
  are flattened before the git rule runs; the piped test carries the exact
  command.
- **The modal was 200 px tall on an empty board.** `html, body, #root` had
  `min-height: 100%`, so `.foreman-root`'s `height: 100%` resolved to the
  content and the scrim with it. Now a definite height.
- **The modal went stale after a send**: it re-read before the autopilot's
  debounce started BA and then showed "Run BA" over a card saying "BA
  working". `useTicketDetail` now re-reads on main's push for its ticket.
- A recall while Engineer is mid-run leaves Engineer to finish, as designed;
  its `write_impl_notes` is then refused (no design gate), its files stay in
  the worktree, and the next Engineer run continues from them. Recorded in
  the design as built.

### Verified live

`~/foreman-demo` reset, auto-ship on from the 9a check, two tickets, every
message typed into the chat through the CDP driver.

| Check | Result |
|---|---|
| The request is the first message | FM-001 created from the intake box: `chat.md` with `M-1` from the person; the modal's first section is the chat, the composer reads "Tell BA more", the live line "BA is reading your request". |
| BA asks | BA blocked FM-001 (a paid tier on an app with no users) with five questions. Composer: "Reply to BA", "5 waiting on you". |
| One reply answers all | One message: `answers: [Q-1 … Q-5]`, `completeness: partial`, and BA started **1 s later** with the reply prompt. BA wrote `complete`; gate PASS auto; Engineer started **0.5 s** after. No click. |
| A message during Building | Recalled to BA with the message as `recall_reason`, gates cleared, Engineer left running to finish. BA restarted **65 ms** after Engineer settled, wrote complete; Engineer rebuilt; QA PASS; auto-ship put `6b8f210 FM-001: Add a paid tier` on `master`, pushed. Intake → Shipped with the person typing twice. |
| A message at Shipped | Composer: "Ask for more as a new request". Sending created FM-002 titled from the first sentence, `M-1` the message, BA started on it; the note read "Created FM-002 from your message. BA is on it." |
| BA replies in the chat | After the server fix: FM-002's BA answered `M-6` with `M-7` on its first write, no refusal; ticket to Dev, Engineer started. Before it, the refusal fired three times on a run whose reply zod had dropped, which is how the shape bug was found. |
| Interrupt | FM-003: a message 22 s into BA's first run. `interrupting BA` → `ba interrupted` **3 ms** later, the run closed in `runs` with `ended_at`, and BA restarted **300 ms** after with the chat carrying `M-2`. FM-002 also went on to ship itself (`7c2db04`). |
| The session limit | Both roles errored with "You've hit your session limit"; the ticket held at BA with `partial` and resumed by hand after the reset. Nothing advanced on the error. |
