# Foreman Chat — Design (Plan 12)

**Status:** implemented and verified live 2026-09-05 (see the plan's Done section). As built, three things differ from the text below: a question written inside `write_requirements` is mirrored to the chat as well as one from `ask_question`; a write with neither `reply` nor a question, after the person wrote, is refused rather than accepted; and the MCP server's zod shapes are the schema the agent reads, so `reply` lives there too.
**Implements:** spec A18 (chat is with BA, every message is intake) under A11
(a new human surface, with its reason recorded there) and A14 (plain language).
**Amends:** `createTicket` (the request is the first message); `askQuestion`
and `writeRequirements` (BA's voice lands in the chat); `recallTicket` (a
message after the design gate is a recall); the BA rubric and prompt; the
ticket modal (the chat is the first section); `TicketRecord` (a `chat`).
**Does not touch:** `gateDecision`, `deriveStage`, the verdict clamp, effort,
`nextRun`, `stalled`, the guard's rules, Engineer, QA, the ship.

## Purpose

Today the only way to change your mind about a ticket is `Send back to BA`
with a reason box, which exists only after the design gate, and the only way
to answer BA is a box under each question. Both are forms. For the audience in
A11 the natural act is to say something to the person doing the planning and
watch them respond. This design gives every ticket one conversation, with
BA, in which the request, BA's questions, the person's replies, and BA's
replies are all the same kind of thing: a message. What a message does is
decided by the store from the ticket's state, never by the person choosing
a verb.

## What a message is

`.foreman/<id>/chat.md`, frontmatter only, one entry per message:

```yaml
---
messages:
  - id: M-1
    from: person
    at: 2026-09-05T10:00:00.000Z
    text: Add a footer with the year.
  - id: M-2
    from: ba
    at: 2026-09-05T10:01:12.000Z
    text: Should the year be the build year or today's?
    question_id: Q-1
  - id: M-3
    from: person
    at: 2026-09-05T10:04:00.000Z
    text: Today's.
    answers: [Q-1]
  - id: M-4
    from: ba
    at: 2026-09-05T10:05:30.000Z
    text: Done. The footer shows the current year, computed at render.
---
```

- `from` is `person` or `ba`. Nobody else speaks here: Engineer and QA are
  read in their own sections, and a message to them is not a thing (A18).
- A BA message with `question_id` is a question; its open or answered state
  is read from `requirements.md`, which stays the record the gate reads.
- `answers` on a person message names the questions it closed.
- Main is the only writer (constraint 9). BA's entries come through its
  existing tools; the person's come through one new store verb.

The request itself is `M-1`: `createTicket` writes it, so a chat reads from
the beginning and the intake box already is the first message. The ticket's
`summary` stays as it is, because every role reads it there.

## What a message does, by state

One store verb, `send_message(id, text)`, withheld from every agent (it is
the person's voice). In order:

1. **Append** the message to `chat.md` and touch the ticket's `updated`, so
   `stalled` clears: the person acted.
2. **Answer every open question** with the message text, recording
   `answers` on the message. Whether the reply actually settled a question is
   BA's to judge on its next run; if not, BA asks again. One box, one reply,
   is the conversation the audience expects; a reply per question is a form.
3. **Reopen the requirements**: `completeness` becomes `partial`, and a
   `blocked` ticket is unblocked the same way, because the person has just
   said more about what it is for. This is what makes "every message is
   intake" literal: BA must re-assert completeness after each message, so a
   message can never advance a ticket on its own (A10, A18). Today a blocked
   ticket is a dead end; after this it is a ticket waiting for one message.
4. **After the design gate** (the ticket is at Dev or QA), the message is a
   recall with the message as the reason: `recallTicket` runs as it does
   from the `Send back` button today. An Engineer or QA already at work
   finishes its run; its files are simply older than the requirements BA is
   about to write, and `deriveStage` puts the ticket at BA regardless.
5. **At Review or Shipped** the composer does not send a message. It offers
   one thing: create a new ticket with the text as its request, and say so
   in place. `Send back to BA` stays at Review for a ticket that is wrong
   rather than incomplete; the two are different acts and A18 keeps them so.

Then main: if BA is in flight on the ticket, its run is **interrupted before
the message is written**, so BA can never finish on a chat it did not read.
The runner already interrupts on the time box; this adds a handle. The
interrupted run settles as `interrupted` (a new `RunStatus`), `finish_run`
closes it, and the autopilot's next tick starts BA again by the rules that
already exist: `nextRun` returns BA for a ticket at BA with no open question
and no block, and the message just removed both. Engineer and QA are never
interrupted (A18).

The order matters: interrupt, then write. A BA that writes `complete` in
its last moment before the interrupt lands has advanced the ticket to Dev,
and the message that follows is then a recall (step 4). Either way BA runs
next and reads the message first.

## How BA takes part

- **Reading.** `get_ticket` returns `chat` beside `requirements`. The rubric's
  first step becomes: read the chat, newest last; the last person message is
  what you are answering. The recall reason on the ticket says the same thing
  in the same words, so a BA that reads only the ticket still knows.
- **Prompt.** A BA started because of a message is told so:
  `The person wrote on Foreman ticket FM-001. Read the chat, revise the requirements, and answer them in the reply field of write_requirements.`
  (`task: 'reply'` on the run, beside 9a's `resolve`). The first run on a
  ticket keeps today's sentence.
- **Asking.** `ask_question` writes the question to `requirements.md` as now
  and a `ba` message with `question_id` to the chat. The question row and
  the chat are one record read two ways.
- **Replying.** `write_requirements` gains an optional `reply`: one or two
  sentences to the person, recorded as a `ba` message. It is BA's own
  voice attached to its one write, so it costs no extra turn and cannot exist
  without requirements behind it. The rubric asks for it on every run after
  the first: say what changed and what you decided.

Nothing here lets BA answer a question, set a gate, or move a ticket. The
tool set is constructed, not filtered: `send_message` joins
`WITHHELD_FROM_AGENTS`, the guard denies it by suffix, and the plugin test
asserts the rubric agrees.

## On screen

The chat is the ticket's first section, above criteria, because for the
audience in A11 it is what they came to do. Entries read as a conversation:
the person's on one side, BA's on the other, a question marked open until a
reply lands. The composer is one box at the bottom with a placeholder that
says what a message will do here:

| Ticket is at | Placeholder | Sending does |
|---|---|---|
| Intake or Planning, no question open | Tell BA more | reopens and re-runs BA |
| Planning, question open | Reply to BA | answers, re-runs BA |
| Building or Checking | Change what you asked for | recalls to BA |
| Review or Shipped | Ask for more as a new request | creates a ticket |

While BA is running, the activity feed's live line sits under the composer,
so "BA is reading your message" is visible where the message was typed.
The per-question answer box is retired; the question row becomes a chat
entry. `Send back to BA` stays at Review only. Plan 10 restyles all of it.

## Files

```
app/shared/ticketSchema.ts      ChatFile, ChatMessage; TicketRecord.chat
app/main/store/ticketStore.ts   readChat, appendMessage; sendMessage; createTicket writes M-1;
                                askQuestion mirrors to the chat; writeRequirements records reply
app/main/tools.ts               send_message (withheld); write_requirements.reply; get_ticket carries chat
app/main/session/runner.ts      RunRequest.interrupt handle; RunStatus 'interrupted'
app/main/runs.ts                interrupt(role, id): resolves when the run has settled
app/main/session/roles.ts       the reply prompt (task: 'reply')
app/shared/autopilot.ts         RunOptions.task widens; tick passes 'reply' when the last message is the person's and newer than requirements
app/main/index.ts, ipc          send_message over foreman:call: interrupt BA, write, notify, tick
app/claude-plugin/agents/ba.md  read the chat first; reply on every run after the first
app/claude-plugin/hooks/guard-store.py   send_message in the withheld suffixes
app/renderer/board/ChatSection.tsx, Composer.tsx   the conversation and the box
app/renderer/board/TicketModal.tsx        chat first; QuestionRow retired; Send back at Review only
```

## Testing

- **Store:** `createTicket` writes M-1; `askQuestion` writes a `ba` message
  with the question id; `writeRequirements` with `reply` writes a `ba`
  message; `sendMessage` appends, answers every open question, sets
  `partial`, unblocks a blocked ticket, recalls a ticket at Dev and at QA
  with the message as the reason, and is refused at Review and Shipped.
  Ids continue across writes.
- **Pure:** `nextRun` after each `sendMessage` state is BA; a message alone
  never yields Dev (assert the gate stays absent); `stalled` is false after
  a message.
- **Runs and runner:** `interrupt` on a run in flight settles it as
  `interrupted` and `finish_run` closes it; on nothing in flight it resolves
  at once; Engineer is never interrupted by `send_message`.
- **Main:** `send_message` over IPC interrupts BA before the store writes,
  pushes `store`, and the next tick starts BA with `task: 'reply'`.
- **Plugin:** `send_message` is withheld; the guard denies it; the BA
  frontmatter lists no new tool.
- **Board:** the chat renders both sides; the composer's placeholder follows
  the table; sending at Review creates a ticket and says so.
- **Live**, on `~/foreman-demo`: a request BA must ask about (a product
  judgement the repository cannot answer); reply in the chat; BA re-runs and
  the ticket reaches Dev with no click; a message during Building recalls it,
  BA replies, the ticket rebuilds to Ready; a message at Ready creates a
  new ticket.

## Out of scope, deliberately

- Steering Engineer or QA mid-run (A18: a change of requirements is BA's).
- Chat across tickets, or with the project (A17's memory is a file, not a
  conversation).
- Any restyle beyond what makes the section usable (Plan 10).
- A message count on the card (Plan 10).
