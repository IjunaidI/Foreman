# Foreman Store and Design Gate — Design

**Status:** approved in conversation 2026-08-29, pending written review
**Amends:** `docs/spec/foreman-rev2.md` §4 step 3 (see "Amendment: the gate is by exception")

## Purpose

Give Foreman a real store and a real gate. Tickets become files on disk that
both the board and the agents read and write through one contract. The human
design gate stops being a checkpoint on every ticket and becomes an exception
handler: work flows through unattended until BA says it cannot.

## Amendment: the gate is by exception

Rev 2 §4 step 3 specifies an unconditional design gate — the human reviews
requirements, answers open questions, and approves every ticket before Dev.

**That is superseded.** You submit a task with details; BA runs; if BA declares
the requirements complete and has no unanswered questions, the ticket advances
to Dev on its own, recorded as `by: auto`. It stops for you only on complication.

The reason to change it is that a gate cleared on every ticket becomes a rubber
stamp, and a rubber stamp is indistinguishable from no gate at all. A gate that
fires rarely is one you actually read.

The reason to be careful about it is that the failure mode inverts. The old risk
was the human approving without reading. The new risk is **BA failing to ask**,
so an under-specified ticket reaches Dev with no human ever in the loop and
nothing surfacing that fact. Silence must therefore never mean consent: BA
asserts completeness explicitly, and absence of an assertion holds the ticket.

## The store

### Layout — one directory per ticket, one file per role

```
.foreman/
  FM-003/
    ticket.md          spine    — id, stage, gates, retry + summary prose
    requirements.md    BA owns  — criteria, questions, completeness
    impl-notes.md      Eng owns — what was built and why
    test-report.md     QA owns  — per-criterion results + verdict
```

One file per role means two agents never contend for one document, and
`git log -- .foreman/FM-003/requirements.md` reads as that role's history.
`.foreman/` is committed; the audit trail is git history, not a separate log.

### Machine state in frontmatter, prose in the body

Anything the board or an agent must read reliably lives in YAML frontmatter.
Anything a human reads lives in the body. Nothing load-bearing is parsed out of
prose, because agent-written prose is exactly where a parser would break.

`ticket.md`:

```yaml
---
id: FM-003
title: Retry bounded QA loop
stage: qa
created: 2026-08-29T09:00:00Z
updated: 2026-08-29T12:00:00Z
gates:
  design:  { verdict: PASS,     at: 2026-08-29T10:12:00Z, by: auto }
  verdict: { verdict: CONCERNS, at: 2026-08-29T12:00:00Z, by: qa }
retry: { attempt: 2, limit: 3 }
---

Bound the QA retry loop to three attempts, then halt and surface.
```

`requirements.md`:

```yaml
---
completeness: complete        # complete | needs_input
criteria:
  - id: AC-1
    text: Given two prior failures, when QA runs, then it retries
    status: verified          # verified | failed | not_verified
    verified_text_hash: 9f2a1c
  - id: AC-2
    text: Given three failures, when QA runs, then it halts
    status: failed
    verified_text_hash: 41bd07
questions:
  - id: Q-1
    asked_by: ba
    asked_at: 2026-08-29T09:40:00Z
    text: Should the retry count reset when criteria change?
    answer: null
    answered_at: null
---

## Context

Retries currently loop unbounded when a criterion has no runnable assertion.
```

Three properties this buys:

- **Stable criterion ids** let QA map tests 1:1 to `AC-2` and let the board show
  per-criterion state without inference.
- **`answer: null` is machine-detectable**, so "2 unanswered" is a fact and the
  gate can refuse to advance on it.
- **`completeness` is an assertion**, not an absence. See the gate rules below.

### Staleness

`verified_text_hash` records the criterion text QA actually verified. If BA
later rewrites `AC-2`, the hash no longer matches and the board treats the
status as `not_verified` regardless of what is stored. A criterion whose text
changed after verification has not been verified. This is the same class of bug
`NOT_VERIFIED` exists to prevent, so it is closed the same way.

### Robustness

- Writes are atomic: write a temp file, then rename.
- Unknown frontmatter keys are preserved on write, so a field added by one role
  is not destroyed when another rewrites the file.
- A ticket whose frontmatter fails to parse renders on the board in a
  `malformed` state naming the file and the parse error. It never vanishes, and
  it is never shown as if it were whole.

## The tool contract

The backend module is the only process that touches `.foreman/`.

### Correction: registration tiering is not available to a panel

An earlier revision of this design proposed exporting human-only methods
*without* registering them as MCP tools, so agents could not see them. That does
not work for Foreman, and the reason is worth recording so nobody re-proposes it:

- `callBackendTool` routes through `findOwnedBackendTool` →`findBackendTool`,
  which looks up `backendToolsByWorkspace` — a registry populated **only** by
  `registerMcpTools` (`AIService.ts:4296`, `backendToolRegistry.ts:188`).
- So an unregistered method is unreachable from the panel. `nimbalyst-memory`'s
  host-only methods work because they are invoked by the **main process**, a
  path an extension panel does not have.
- `scope: 'global' | 'editor'` selects which agent surface a tool appears on. It
  is not a visibility control and cannot hide a tool from agents.

**Therefore: every method the panel calls must be registered, and anything the
panel can call, an agent can call.** Tiering by registration is not a security
boundary. All tools below are registered.

### Where the gate is actually enforced

Two mechanisms, both of which Foreman needs regardless:

1. **Subagent tool allowlists — primary.** Claude Code subagents are defined
   with an explicit `tools:` list. The BA, Engineer, and QA subagents are simply
   not granted `foreman.set_design_gate`, `foreman.answer_question`,
   `foreman.advance_stage`, or `foreman.recall_ticket`. An agent cannot call a
   tool it was never given.
2. **A `PreToolUse` hook — defence in depth.** It denies those four tool names
   from agent sessions, and denies `Edit`/`Write` against `.foreman/**`. The
   hook is required anyway, because a session with plain file tools could
   otherwise rewrite `ticket.md` and set its own gate. One mechanism closes both
   holes.

The distinction the design still depends on is real, it just lives one layer up:
the human-only tools are *defined* by the store and *withheld* from the agents,
rather than hidden by the platform. The test that guards it therefore asserts on
the subagent definitions and the hook config, not on what was registered.

### Granted to agents — in the role subagents' tool allowlists

| Tool | Caller | Purpose |
|---|---|---|
| `foreman.list_tickets` | any | board state, to find assigned work |
| `foreman.get_ticket` | any | criteria, questions, gate state |
| `foreman.create_ticket` | any | intake |
| `foreman.ask_question` | BA | raise an open question |
| `foreman.write_requirements` | BA | criteria, context, completeness |
| `foreman.write_impl_notes` | Eng | what was built |
| `foreman.write_test_report` | QA | per-criterion results + verdict gate |

### Withheld from agents — registered, but not granted to any role

| Method | Why it must be host-only |
|---|---|
| `foreman.answer_question` | otherwise BA answers its own questions |
| `foreman.set_design_gate` | an agent approving its own work is the failure this product exists to prevent |
| `foreman.advance_stage` | if an agent can move its own ticket, every gate is bypassable |
| `foreman.recall_ticket` | pulling work back is a human judgement |

The two gates are deliberately asymmetric. QA **does** set the verdict gate,
because that gate is QA reporting its own result. The design gate is never set
by an agent, because it is a judgement about whether the work is understood.

### Invariants

- **Only the backend module writes `ticket.md`.** Agents write their own role's
  file; the module updates the spine. The module is a single utility process, so
  writes to the one shared document are serialized by construction — no locks,
  no lost updates.
- **Stage is derived, never commanded.** No agent sets `stage`. The module
  computes advancement from gate state using the `canAdvance` logic already
  built and tested in Plan 1, so one rule serves both the board and the store.

## The gate decision

A pure function over the ticket and its requirements. This is the heart of the
amendment and the most heavily tested code in the design.

```
gateDecision(ticket, requirements) -> Hold | Advance
```

**When it runs:** the backend module evaluates it on every write to
`requirements.md` — that is, at the end of `write_requirements` and again after
`answer_question`. Those are the only two events that can change the outcome, so
evaluating there means a ticket advances the moment its last question is
answered, with no polling and no separate "check gate" step. The decision is
never evaluated in the panel: the board renders the recorded gate state, it does
not compute it, so the board and the agents can never disagree about whether a
ticket passed.

**Hold** — the ticket stops and waits for a human — if any of:

| Condition | Rationale |
|---|---|
| `requirements.md` missing or unparseable | nothing to judge |
| `criteria` is empty | BA produced no testable output |
| `completeness !== 'complete'` | BA did not assert readiness |
| any question has `answer: null` | an open question is unanswered by definition |

Otherwise **Advance**, writing `gates.design = { verdict: PASS, by: auto }`.

Note what the table does *not* contain: "BA asked no questions". Silence alone
never advances a ticket. `completeness: complete` must be present, so advancing
is always something BA claimed, never something it merely failed to mention.

A human may override in either direction at any time. `set_design_gate` records
an approval or a waiver; `recall_ticket` returns a ticket to BA with a recorded
reason. Recall handles **both** rejection at the gate and pulling back a ticket
that already advanced — one method, because from BA's side the two are the same
event: work has come back with a reason attached. This is why the modal's
`Send back to BA` button behaves identically in both states rather than meaning
two different things depending on where the ticket sits.

Recall exists because a ticket can now reach Dev without you ever having seen
it; without recourse, auto-advance would be irreversible.

## The board

With gates firing by exception, the board's primary job changes: it must make
the exceptions obvious. The gate channels already built in Plan 1 carry the
count of held tickets, and the masthead tally ("N at a gate") becomes the
main signal — if it reads zero, there is nothing waiting on you.

Auto-advanced tickets are visually distinguishable from human-approved ones:
the design gate stamp renders `PASS` with a lighter treatment and an `auto`
annotation, so an unattended run is never mistaken for one you read.

## The ticket modal

Opened by clicking a card. It is where a held ticket is resolved, and where any
ticket — including one that advanced unattended — can be inspected after the
fact.

```
┌─ scrim covers the board only — gutter and top bar stay live ──────┐
│   ┌───────────────────────────────────────────────────────┐       │
│   │ FM-003                              ╱CONCERNS╱     ✕  │       │
│   │ Retry bounded QA loop                                 │       │
│   │ QA · retry 2 of 3                                     │       │
│   ├───────────────────────────────────────────────────────┤       │
│   │ SUMMARY                                               │       │
│   │ ACCEPTANCE CRITERIA                                 3 │       │
│   │  AC-1  ✓   AC-2  ✗   AC-3  ?                          │       │
│   │ OPEN QUESTIONS                          2 unanswered  │       │
│   │  Q-1  BA · 29 Aug 09:40    [ your answer… ]            │       │
│   │  Q-2  BA · 29 Aug 09:41    You · 29 Aug 10:02          │       │
│   ├───────────────────────────────────────────────────────┤       │
│   │ DESIGN GATE                    2 questions unanswered │       │
│   │ [ Approve design ]  [ Send back to BA ]  [ Waive… ]   │       │
│   └───────────────────────────────────────────────────────┘       │
└───────────────────────────────────────────────────────────────────┘
```

- **The scrim covers only `.foreman-root`**, not the window. The modal is
  positioned within the panel, so Nimbalyst's gutter and top bar stay visible
  and usable. This keeps the no-reach-out rule intact and is also more correct:
  the ticket belongs to Foreman's canvas, not to the app.
- **Stamp reads at the top, actions write at the bottom** — the same split as a
  work order, and the same stamp component the card uses, so you recognise the
  ticket you clicked.
- **Disabled states teach.** `Approve design` is disabled while any answer is
  null, and the footer says why rather than greying out silently.
- **Waive requires a reason.** A `WAIVED` verdict with no recorded reason is how
  an audit trail quietly becomes worthless, and waive is the verdict reached for
  under time pressure.
- **Answers save on submit**, one field at a time, through `answer_question`.
  The write is optimistic; a failure restores the typed text and names the file,
  because losing a typed answer is worse than a slow save.
- **Recall is available on advanced tickets** — `Send back to BA` remains
  enabled for a ticket already past the gate, since that is the recourse for an
  unattended advance.
- **Empty and broken states give direction.** A ticket at Intake shows "No
  requirements yet — BA hasn't run." A malformed ticket opens to the parse error
  and file path with gate actions disabled.
- **Mechanics:** `role="dialog"`, `aria-modal`, labelled by the ticket title;
  focus moves in on open and returns to the originating card on close; Escape
  and the scrim close; focus trapped while open; criteria scroll internally so
  the gate footer stays reachable.

## Intake

Submitting work needs a title and details, since BA now runs on what you
provide without a confirmation step. Intake writes `ticket.md` with the summary
and leaves `requirements.md` absent until BA runs. Actually spawning the BA
session is out of scope here and belongs with session spawning.

## Launching into Foreman

Nimbalyst refuses to restore fullscreen panels by design
(`activeExtensionPanelPersistence.ts`: "Fullscreen and bottom-placement panels
are intentionally not restored"). The active panel id is already persisted; only
the read path filters it, through the predicate at `App.tsx:921`:

```ts
(panelId) => getPanelById(panelId)?.placement === 'sidebar'
```

Allowing `'fullscreen'` there is the entire change. It degrades safely: if
Foreman is disabled, `getPanelById` returns undefined and the app lands in Files
as before.

This is a host patch, which reverses Rev 2's "keep Foreman's changes contained"
constraint. It is accepted with a mitigation: the patch lives in
`host-patches/` as a diff, with `host-patches/CHANGELOG.md` recording what it
changes, why, and how to reapply it after an upstream update. Because the change
is one line in one file, reapplication is cheap even if upstream refactors
around it. Offering it upstream as a setting would retire the patch entirely and
is worth doing.

## Error handling

| Failure | Behaviour |
|---|---|
| Frontmatter unparseable | ticket shows `malformed` on the board; modal opens to the error and path; gate actions disabled |
| Backend module not running | board shows a single banner with a retry action; no silent empty board |
| Write fails | optimistic update reverts, typed text preserved, error names the file |
| Criterion text changed after verification | hash mismatch, status shown as `not_verified` |
| Ticket directory missing a role file | that section shows its empty state; not an error |

## Testing

Pure and directly tested: the frontmatter parser (malformed input, unknown-key
preservation, round-tripping), `gateDecision` against every hold condition and
the advance path, staleness hashing, and `canAdvance` against every verdict.

Behavioural, via RTL: approve stays disabled with an unanswered question and
enables when the last is answered; waive refuses to commit without a reason;
focus returns to the originating card on close; a failed save restores the
typed text.

Structural: a test asserting the four withheld tools appear in **no** role
subagent's `tools:` allowlist, and that the `PreToolUse` deny-list names all four
plus `.foreman/**`. That assertion is the gate's integrity — it must fail loudly
if someone later grants `set_design_gate` to BA. Asserting on what
`registerMcpTools` received would prove nothing, since every tool is registered.

## Decomposition

This design is larger than one implementation plan and should be split:

- **Plan 2 — the store.** Backend module, `.foreman/` read and write, the
  frontmatter parser, the tool contract with its two tiers, `gateDecision`, and
  the board reading tickets from disk in place of `useTickets`. Ends with the
  board rendering real tickets from files.
- **Plan 3 — the gate.** The ticket modal, answering questions, gate actions,
  recall, intake, and the auto-advance annotation on the board. Ends with a held
  ticket resolvable end to end.

The host patch for launching into Foreman is independent of both and can land at
any point.

## Known gaps

- **Gate enforcement lands with the roles, not with the store.** Because the
  platform cannot hide a panel-callable tool from agents, the withheld tools are
  only actually withheld once the role subagents and the `PreToolUse` hook exist.
  Until then the store defines the boundary but nothing enforces it, and any
  session could call `set_design_gate` or edit `ticket.md` directly. This is the
  single most important thing the roles plan must deliver, and it should not be
  deferred past it.
- **BA's completeness claim is unverified.** `completeness: complete` is trusted.
  A BA that claims completeness on a thin spec advances unattended. Mitigations
  available later: require a minimum criteria count, or have a cheap second model
  audit the requirements before advance.
- **Session spawning is out of scope**, so gate actions record decisions on the
  artefact but do not yet move work.
