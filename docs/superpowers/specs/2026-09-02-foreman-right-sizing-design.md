# Foreman Right-sizing — Design (Plan 7)

**Status:** implemented 2026-09-02 on `feat/right-sizing`; verified live headless, see STATUS.md "Verified live for Plan 7"
**Implements:** spec amendment A12 (effort is decided by BA; every role scales
to it), under A11 (the default is unattended).
**Amends:** the `RequirementsFile` schema and the `write_requirements` tool from
`2026-08-29-foreman-store-and-design-gate-design.md`; the three role rubrics
from `2026-08-31-foreman-ba-and-headless-gate-design.md` and Plan 4b.
**Does not touch:** `gateDecision`, `deriveStage`, `verdictDecision`, the
guard, the allowlists' tool sets, or any stage id.

## Purpose

A real "update readme" ticket produced 26 acceptance criteria and 12
assumptions, and BA's rubric was working exactly as written: it rewards
thoroughness and has no notion of how big the job is. Engineer then built to
26 criteria and QA would have written 26 tests. For a non-technical person that
is not rigour, it is noise that hides the two lines that matter, and it makes
every stage take minutes it does not need.

This design gives every ticket an **effort** that BA decides first, and makes
each role's depth follow from it. Nothing about *which* stages run changes.

## The problem, precisely

Three things compound:

1. **BA has no size signal.** `ba.md` says "every acceptance criterion" and
   "every decision you took". Read literally, on a one-line change, that is
   dozens of each.
2. **Nothing downstream can tell a small job from a large one.** Engineer and
   QA read the same file shape regardless and apply the same process.
3. **The rubrics name Foreman's own commands.** `engineer.md` and `qa.md` say
   "this repo uses `npm run test:run` and `npm run typecheck`". That is true of
   the Foreman repository and false of every project a user will actually open.
   It is a drift bug already shipped.

## The `effort` field

Added to the frontmatter of `requirements.md`, written by BA through
`write_requirements`:

```yaml
effort: small | standard | full
```

| Effort | Meaning | Criteria | Assumptions | Questions |
|---|---|---|---|---|
| `small` | One coherent change a person could describe in a sentence and check by looking: copy, docs, config, a rename, a one-function fix. | ≤ 3 | ≤ 2 | 0 |
| `standard` | One feature with a testable behaviour, touching a few files. | ≤ 8 | ≤ 5 | any |
| `full` | A new subsystem, several features, anything touching the data model or auth, anything where a wrong assumption costs a day. | any | any | any |

**It lives on `requirements.md`, not `ticket.md`,** because it is BA's output
and the backend module is the only writer of `ticket.md`. Every reader gets it
from `get_ticket` as `requirements.effort`.

**The person never sets it.** `create_ticket` does not accept it (A11, A12).

### Resolved in the store, not trusted from the prompt

The two shape bugs taught that a prompt is not a contract. So the store
resolves the effort it records from what BA actually sent:

```
resolveEffort(declared, { criteria, assumptions, questions }) → { effort, declared? }
```

- An absent or unrecognised `declared` reads as `standard`. Legacy files with no
  field therefore behave as they do today.
- The recorded effort is the **smallest effort whose caps the counts fit, and
  never smaller than declared**. A BA that says `small` and sends five criteria
  is recorded as `standard`. A BA that says `full` and sends two criteria stays
  `full` — over-declaring is a judgement, under-declaring is a mismatch.
- A `small` with any open question is raised to `standard`: a question means
  the intent was not readable, and that is never a small job.
- When the recorded effort differs from the declared one, the file also carries
  `effort_declared` so the mismatch is visible on the ticket. That is the tuning
  signal for the rubric.
- Nothing is ever dropped to fit a cap. Raising the label is the honest
  response; truncating BA's work is not.

This is a pure function in `store/effortDecision.ts`, tested on its own, and
called from `writeRequirements` next to the existing normalisers. `gateDecision`
does not consult it: effort changes depth, never whether a ticket advances.

## What each role does with it

### BA — sizes first, then drafts to the size

A new first step in `ba.md`, before any criteria are drafted:

> **Size the ticket.** Decide `small`, `standard`, or `full` using the table.
> Decide it from the request and a quick look at what it touches, not from how
> much you *could* write about it. When in doubt between two, pick the smaller
> and let the store raise it if your criteria do not fit.

And three proportionality rules that apply at every size:

- **The fewest criteria that would catch the change being wrong.** If two
  criteria would pass or fail together, they are one criterion.
- **An assumption is recorded only where a different choice would change what
  gets built.** Do not record what a reader can see for themselves.
- **A question is for intent you cannot read from the request or the
  repository.** If you can decide it and name your basis, decide it.

The rubric names the anti-example plainly: *twenty-six criteria for a readme
update is not thoroughness; it is the rubric being read without judgement.*

The `write_requirements` call gains `effort`. The tool description in
`backend.ts` states the three values and that the store may raise it.

### Engineer — scales the ceremony, never the honesty

`engineer.md` gains a short "How deep to go" section keyed on
`requirements.effort`:

- `small` — make the change, run the project's existing checks if it has any,
  write notes of a sentence or two. Do not add tests for a copy change.
- `standard` / `full` — as today.

The Foreman-specific commands are removed and replaced with:

> Use the project's own scripts — look in `package.json`, a `Makefile`, or CI
> config. If the project has no checks, say so in `notes`. Never invent a test
> command.

The rule that matters ("build to the criteria; if one is wrong, say so") does
not change at any size.

### QA — inspection is evidence for a small change

`qa.md` gains the same section:

- `small` — verify by inspection and by the project's existing checks. Evidence
  is a re-readable citation: *"README.md line 3 now reads 'Foreman drives…'"*,
  or *"ran `npm test` — 41 passing"*. Do not write new tests for a copy change
  unless the project already tests that surface.
- `standard` / `full` — tests one-for-one, as today.

Constraint 6 is untouched: blank evidence is still downgraded to
`not_verified` by the store, and the verdict is still recomputed from results.
A small ticket earns its stamp the same way; it just earns it faster.

The same command-drift fix as Engineer.

## What the person sees

Minimal, because Plan 10 restyles every surface:

- The card gains an **effort chip** (`SMALL`, `STANDARD`, `FULL`) next to the
  existing chips, present whenever requirements exist.
- The modal's stage line reads `Dev · Standard`. If `effort_declared` is present
  it reads `Dev · Standard (BA said small)`.

`Chip` in `board/types.ts` gains `{ kind: 'effort'; effort: Effort }`;
`chipsFor` in `TicketCard.tsx` emits it. One CSS rule under `.foreman-root`.

## Files touched

```
extension/src/store/effortDecision.ts        new — EFFORT_CAPS, resolveEffort (pure)
extension/src/store/effortDecision.test.ts   new
extension/src/store/ticketSchema.ts          Effort type; effort, effort_declared on RequirementsFile
extension/src/store/ticketStore.ts           writeRequirements accepts effort, calls resolveEffort
extension/src/store/ticketStore.test.ts      coercion, effort_declared, legacy absent → standard
extension/src/backend.ts                     write_requirements schema gains effort
extension/src/backend.test.ts                descriptor declares it
extension/src/board/types.ts                 Chip gains effort
extension/src/board/TicketCard.tsx           emits the chip
extension/src/board/TicketModal.tsx          stage line
extension/src/board/Chip.tsx                 renders it
extension/src/styles/board.css               one rule
extension/claude-plugin/agents/ba.md         size-first step, proportionality rules, effort in the call
extension/claude-plugin/agents/engineer.md   depth section, command-drift fix
extension/claude-plugin/agents/qa.md         depth section, command-drift fix
extension/src/claudePlugin.test.ts           two new structural assertions (below)
```

## Testing

**Unit, pure:** `resolveEffort` — absent → standard; unknown string → standard;
small with 3/2/0 stays small; small with 4 criteria → standard with
`declared: small`; small with one question → standard; standard with 9 criteria
→ full; full with 1 criterion stays full; never lowers.

**Store:** `writeRequirements` records the resolved effort and `effort_declared`
only on mismatch; a re-run that omits `effort` takes the declared value from
disk (`effort_declared` if present, else `effort`) and re-resolves it against
the new counts, so a revised criteria list can still raise the label; a legacy
file with no field reads back as `standard` through `readTicket`.

**Structural, in `claudePlugin.test.ts`,** extending the existing
`describe.each` over the three agents:

- every agent file names all three effort values, so a rubric cannot silently
  lose its depth section;
- **no agent file contains `test:run` or `npm run typecheck`** — the drift guard
  for rule 3 above, which fails loudly if someone pastes Foreman's commands back
  in.

**Board:** the chip renders from `requirements.effort` and is absent when
requirements are null.

**Live, before calling the plan complete:** run BA through the host on a
one-line docs request and on a real feature request. Expect the first to record
`small` with ≤ 3 criteria, ≤ 2 assumptions, no question, and to auto-advance;
expect the second to record `standard` or `full` with criteria inside its cap.
If the docs request comes back `standard` with `effort_declared: small`, the
rubric's proportionality rules need tightening, not the caps.

## Out of scope, deliberately

- Chaining roles, board refresh, the live feed — Plan 8.
- Worktrees, branches, commits — Plan 8.
- Plain-language labels, the chip's final look — Plan 10. The chip is a
  placeholder that proves the data reaches the board.
- A human override of effort. If live runs show BA sizing badly, fix the rubric;
  a selector would violate A11 and A12.
