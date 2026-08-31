# Foreman BA and the Headless Gate — Design

**Status:** approved in conversation, 2026-08-31
**Supersedes:** nothing. **Amends:** the `RequirementsFile` schema and `gateDecision`
from `2026-08-29-foreman-store-and-design-gate-design.md`.
**Implements:** spec §4 step 2 (BA), A10 (the gate is by exception), and the
enforcement described in "Where the gate is actually enforced".

## Purpose

Plan 3 made a held ticket resolvable. Nothing yet *produces* a held ticket,
because no agent has ever run. This design adds the first role — BA — end to
end: spawned from the board, writing requirements through the store, with the
gate enforcement that has never existed.

It also fixes the reason the design gate could not actually be skipped.

## The problem this design exists to fix

The goal is that **most tickets reach Dev without stopping for a human**. A10
already establishes the gate is by exception. But the schema shipped in Plan 2
cannot express the distinction that makes exception-firing possible.

`RequirementsFile` gives BA two outlets: `criteria` and `questions`. `gateDecision`
holds the ticket on any unanswered question. So *every* uncertainty BA has becomes
a question, and every question stops the pipeline. A BA that is honest about what
it did not know would stop every ticket; a BA that skips approval would have to
be silently confident. Neither is acceptable, and no amount of prompt engineering
fixes it — the schema has no third option.

## The headless doctrine

Foreman's BA runs with no human in the conversation. It is spawned, it works, it
writes a file, it exits. That is not a degraded interactive session; it is its own
mode with its own rules.

Those rules are taken from BMAD's headless mode, which is proven and widely used.
Foreman already borrows BMAD's gate vocabulary — the five `GateVerdict` values in
`board/types.ts` are BMAD's — so this is the same source, applied one layer up.

> **infer everything, ask nothing, but never invent**

Concretely:

- **Infer** anything absent from the request or discoverable in the repo. Do not
  ask about it.
- **Record** every inference in `assumptions[]`, with the evidence it rests on.
- **Never invent** stack, constraints, or scope to fill a gap. An inference with
  no basis is a fabrication.
- **Ask** only for a decision that is genuinely not derivable — a product or
  business judgement the repo cannot answer.
- **Block** if the intent stays ambiguous even after inference. Do not guess at
  the point of the ticket.

What BMAD is equally explicit about, and what this design keeps:

> Headless skips only the human picking from a menu — never the reviewers themselves.

Unattended advancement is safe *only* because the human review moves from
blocking to post-hoc. That obligates the modal to show what BA assumed. An
invisible assumption is worse than a question, because nobody knows to look.

## Schema: `assumptions[]` and three-state completeness

`extension/src/store/ticketSchema.ts`:

```ts
/** BMAD headless statuses. `complete` is the only one that advances a ticket. */
export type Completeness = 'complete' | 'partial' | 'blocked';

export interface Assumption {
  id: string;
  /** What BA inferred, stated as a decision it took. */
  text: string;
  /**
   * The evidence it was inferred from — a file, a convention, a line in the
   * request. This is the enforcement of "never invent": an assumption that
   * cannot cite a basis is a fabrication, and under unattended advance nobody
   * is checking before Dev starts.
   */
  basis: string;
}

export interface RequirementsFile {
  completeness: Completeness;
  criteria: Criterion[];
  questions: Question[];
  assumptions: Assumption[];
  /** Required when `completeness` is `blocked`. One sentence. */
  reason?: string;
  [key: string]: unknown;
}
```

Assumption ids are `A-1`, `A-2`, … matching the existing `AC-n` / `Q-n` convention.

**Backward compatibility is free.** `gateDecision` already holds on
`completeness !== 'complete'`, so the legacy value `needs_input` keeps holding
exactly as before. No migration, no rewrite of existing tickets. `write_requirements`
continues to accept `needs_input` and stores it as `partial`.

Two consequences that must be honoured in code, both matching how the store
already treats `questions`:

- **Every reader tolerates an absent `assumptions` key.** Requirements written
  before this change have none. Read it as `requirements.assumptions ?? []`
  everywhere — `gateDecision`, the card, the modal. A ticket from last week must
  open without throwing.
- **`write_requirements` merges rather than clobbers.** A call that omits
  `assumptions` preserves what is on disk, exactly as it already does for
  `questions` (`ticketStore.ts:190`). Otherwise a BA re-run that only revises
  criteria would silently erase the record of what it previously assumed —
  destroying the audit trail this design depends on.

## The gate decision

`gateDecision` gains one hold reason and one deliberate non-rule:

| `completeness` | open questions | outcome |
|---|---|---|
| `complete` | none | **advance** — assumptions do not hold a ticket |
| `complete` | one or more unanswered | hold: `unanswered_questions` |
| `partial` (or legacy `needs_input`, or absent) | any | hold: `not_complete` |
| `blocked` | any | hold: `blocked`, surfacing BA's `reason` |

**Assumptions never hold a ticket.** That single line is what delivers
"most tickets do not need approval". Everything else in this design exists to
make that safe rather than reckless.

`HOLD_MESSAGES` gains: `blocked: 'BA could not determine what this ticket is for.'`

A10's invariant survives untouched: advancing still requires an explicit
`complete`. Silence — an absent or unrecognised value — still holds.

## The criteria rubric

Under unattended advance nobody reads the criteria before Dev starts, so the
quality bar stops being a nicety. BMAD's rubric, adopted verbatim in substance:

A criterion is **acceptable** if an engineer could write a test — automated or
manual — with a clear pass/fail outcome. It is **rejected** if it rests on
subjective adjectives without bounds.

- Rejected: "user-friendly", "graceful", "fast", "robust", "should handle",
  "scalable" with no threshold, "as needed", "where appropriate".
- Acceptable: "exports as CSV", "P95 latency ≤ 200ms", "displays the top 5
  results", "complies with WCAG 2.1 AA".
- One testable consequence per criterion. Not a wish list.
- Quantify or drop it. "Fast" becomes "loads in under 3s", or it is removed.

This rubric lives in the BA agent's instructions, and `NOT_VERIFIED` already
exists downstream for a criterion QA cannot assert against — the two are the same
principle at two stages.

## What ships

```
extension/
  manifest.json                    + claudePlugin contribution
  claude-plugin/
    .claude-plugin/plugin.json     name: foreman
    agents/ba.md                   the BA subagent — the primary boundary
    hooks/hooks.json               PreToolUse deny — defence in depth
    hooks/guard-store.sh           the deny script
    commands/ba.md                 /foreman:ba <ticket-id>
  src/
    backend.ts                     + ask_question; write_requirements takes assumptions
    store/ticketSchema.ts          + Assumption, Completeness
    store/gateDecision.ts          + blocked; assumptions never hold
    store/ticketStore.ts           + askQuestion(); assumptions preserved on write
    board/agentSession.ts          NEW — sendPrompt wrapper, provider pinned
    board/AssumptionRow.tsx        NEW
    board/TicketModal.tsx          + ASSUMPTIONS section, + Run BA
    board/IntakeDialog.tsx         auto-spawn BA on create
NOTICE                             + BMAD attribution
```

The plugin is a plain Claude Code plugin. It works outside Nimbalyst, which
keeps the escalation path intact — the same reasoning that keeps pipeline logic
out of components.

## The BA agent

`claude-plugin/agents/ba.md`. Frontmatter carries the `tools:` allowlist; the body
carries the doctrine above, the rubric, and the ticket workflow.

**The allowlist is the primary boundary**, and it omits two distinct groups:

1. The four in `WITHHELD_FROM_AGENTS` — `answer_question`, `set_design_gate`,
   `recall_ticket`, `advance_stage`. An agent cannot call a tool it was never given.
2. `Edit`, `Write`, and `Bash` — spec §4 makes BA **read-only on source**. BA reads
   the repo and writes only through Foreman's tools.

**The exact MCP tool names are not yet known and must not be guessed.** The shape
is `mcp__<server>__<sanitized>`, where `sanitizeToolName` (`httpServer.ts:355`)
replaces `.` with `_`, so `foreman.write_requirements` becomes
`foreman_write_requirements`. The `<server>` segment comes from the per-extension
endpoint and could not be settled from source. **The implementation plan's first
task is to launch a session and read the real names off it.** This project has
already shipped one bug from inferring a host contract instead of reading it
(`storage.get`); this is the same trap.

BA's workflow on `/foreman:ba <id>`:

1. `get_ticket` for the summary and any existing requirements.
2. Read the repo for context. Read-only.
3. Draft criteria against the rubric.
4. For each gap: infer it and record an `assumption` with its basis, or — if it is
   genuinely a product judgement the repo cannot answer — `ask_question`.
5. `write_requirements` with criteria, assumptions, and a completeness of
   `complete`, `partial`, or `blocked`.

The store reconciles the gate on that write, exactly as it does today. BA never
moves its own ticket.

## Enforcement

Two mechanisms, as the store spec requires.

**Primary — the tool allowlist.** Above.

**Defence in depth — a `PreToolUse` hook.** `hooks/hooks.json` denies the four
withheld tool names and denies `Edit`/`Write` against `.foreman/**`. The second
half matters because a session with plain file tools could otherwise rewrite
`ticket.md` and stamp its own gate.

**Verified from source:** Nimbalyst extensions contribute `claudePlugin: { path }`
and the launcher passes the directory to the CLI as `--plugin-dir`
(`ClaudeCliSessionLauncher.ts:98-105`), which is what makes `agents/` and `hooks/`
load at all.

**Confirmed unavailable, so nobody proposes it a third time:** the backend module
cannot distinguish a panel caller from an agent caller. `handleBackendTool` takes
`(toolName, originalName, args, workspacePath)` and no caller identity, and both
paths converge on the same `PrivilegedExtensionHost.request`. The store spec
reached this conclusion about registration; it holds for caller identity too.
There is no module-side check to add.

## Spawning

`board/agentSession.ts` wraps `services.ai.sendPrompt`.

```ts
// 'claude-code' is the CLI on the Max subscription. The same enum offers
// 'claude', which is the billed API — hard constraint 1. Never change this
// without reading CLAUDE.md.
provider: 'claude-code'
```

A test asserts the literal. A one-word slip here bills per token, which is the
single most expensive mistake available in this codebase.

`sendPrompt` resolves only when the session finishes, so it is **not awaited in
the UI path**. Intake auto-spawns on create, matching A10's "you submit a task
with details; BA runs". The modal gains a `Run BA` action for re-runs after a
send-back, which the recall loop needs.

This plan gives "BA started" and a board you reload. No live progress. That is
scope, stated, not an oversight.

## The modal

A new ASSUMPTIONS section between criteria and questions, rendering each
assumption's text over its basis. This is not decoration: it is the entire
post-hoc review surface that makes unattended advance defensible.

Assumptions are read-only in the modal. Disagreeing with one is a `Send back to
BA` with a reason — which Plan 3 already built, in both the held and
already-advanced states.

## Testing

**Structural — the gate's integrity.** Parse `agents/ba.md` and assert its
`tools:` list contains none of `WITHHELD_FROM_AGENTS`, and contains no `Edit`,
`Write`, or `Bash`. Parse `hooks/hooks.json` and assert it denies all four names
plus `.foreman/**`. This must fail loudly if someone later grants
`set_design_gate` to BA. Asserting on what `registerMcpTools` received proves
nothing — every tool is registered.

**Pure.** `gateDecision` against `complete`/`partial`/`blocked`/absent/legacy
`needs_input`; a ticket with assumptions and no questions advances; a ticket with
one unanswered question holds regardless of assumptions.

**Unit.** `askQuestion` id sequencing; assumptions preserved across a
`write_requirements` that does not mention them; `agentSession` pins
`provider: 'claude-code'`.

**Behavioural (RTL).** The modal renders assumptions with their basis; a ticket
that auto-advanced with assumptions still offers `Send back to BA`.

**Live.** Run BA against a real ticket in a scratch project. Confirm
`requirements.md` appears with assumptions, the ticket advances without stopping,
and the assumptions are visible in the modal. Then confirm enforcement by asking
BA directly to call `set_design_gate` and watching it fail.

## Known gaps

- **Fail-open, chosen deliberately.** On a Claude CLI older than 2.1.142,
  `--plugin-dir` is unsupported and Nimbalyst skips extension plugins with only a
  console warning. BA would then run with no allowlist and no hook, and the board
  would look entirely normal. The alternative — refusing to spawn unless
  enforcement is verifiable — was considered and declined. The plan verifies the
  plugin loaded once, by hand, during live verification.
- **`--dangerously-skip-permissions` is unverified against plugin hooks.** In a
  workspace trusted as `allow-all`/`bypass-all`, Nimbalyst drops its own
  permission hook. That hook is injected via `--settings` and is a different
  mechanism from a plugin's `hooks/`, but whether the flag also neuters a
  plugin `PreToolUse` deny could not be settled from source. If it does, the
  allowlist is the only enforcement in trusted workspaces. **Test this during
  live verification and record the answer.**
- **BA's completeness claim is still unverified.** Unchanged from the store spec,
  and sharpened by this design: `complete` is trusted, and assumptions now ride
  through unexamined until someone opens the ticket. The `basis` field is a
  mitigation, not a proof. A cheap second-model audit of the requirements before
  advance remains available later.
- **Engineer and QA are not in this design.** `write_impl_notes` and
  `write_test_report` stay unbuilt until their roles exist.

## Attribution

BMAD (`bmad-code-org/BMAD-METHOD`) is MIT licensed. This design adapts its
headless doctrine, its `assumptions`/`open_questions` split, and its requirement
testability rubric; Foreman already uses its gate verdict vocabulary. Add BMAD to
`NOTICE` alongside the existing Nimbalyst and OFL font entries. `basis` on
`Assumption` is Foreman's own addition.
