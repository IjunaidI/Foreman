# Foreman Right-sizing (Plan 7) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every ticket carries an `effort` (`small` / `standard` / `full`) that BA decides first and the store keeps honest, and each role's rubric scales its depth to it.

**Architecture:** A pure `resolveEffort` function in `store/effortDecision.ts` turns what BA declared plus what BA actually sent into the effort recorded on `requirements.md`, only ever raising it. `writeRequirements` calls it beside the existing normalisers; `readTicket` defaults a missing field to `standard`. The board shows the value as a chip and on the modal's stage line. The three agent rubrics gain a depth section keyed on the value, and lose Foreman's own npm commands, with structural tests guarding both.

**Tech Stack:** TypeScript, React 18, vitest + Testing Library, plain markdown agent files in a Claude Code plugin.

**Spec:** `docs/superpowers/specs/2026-09-02-foreman-right-sizing-design.md` — read it first. Amendments A11 and A12 in `docs/spec/foreman-rev2.md` are the reason it exists.

## Global Constraints

- **Node 24** (`nvm use 24`). Run tests with `npm run test:run` (plain `npm test` watches). Typecheck with `npm run typecheck`. Both must be clean before every commit; the Stop hook `verify.sh` enforces this.
- **Never set `ANTHROPIC_API_KEY`** anywhere (CLAUDE.md constraint 1).
- **Pipeline logic stays out of components** (constraint 5): `effortDecision.ts` is pure, no host imports, no React.
- **`gateDecision`, `deriveStage`, `verdictDecision`, the guard, and every stage id are untouched.** Effort changes depth, never whether a ticket advances.
- **The person never sets effort.** `create_ticket` does not accept it (A11, A12). Do not add a selector anywhere.
- **Caps, verbatim from the spec:** `small` ≤ 3 criteria, ≤ 2 assumptions, 0 open questions; `standard` ≤ 8 criteria, ≤ 5 assumptions; `full` uncapped. Absent or unrecognised declared effort reads as `standard`. Resolution never lowers, never truncates.
- **Every CSS selector is scoped under `.foreman-root`** (constraint 3).
- **Commit messages end with** `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.
- **Copy voice:** declarative, no filler, no apology. Chip labels are uppercase mono (`SMALL`), the modal stage line is Title case (`Standard`).
- Do not edit anything under `.foreman/` by hand, ever. A hook denies it.

---

## File map

| File | Responsibility |
|---|---|
| `extension/src/store/effortDecision.ts` (new) | `EFFORT_CAPS`, `isEffort`, `fitsEffort`, `resolveEffort`. Pure. |
| `extension/src/store/effortDecision.test.ts` (new) | Unit tests for the above. |
| `extension/src/store/ticketSchema.ts` | `Effort` type; `effort?`, `effort_declared?` on `RequirementsFile`. |
| `extension/src/store/ticketStore.ts` | `writeRequirements` accepts `effort`, resolves and records it; `readTicket` defaults a missing field. |
| `extension/src/store/ticketStore.test.ts` | Store behaviour. |
| `extension/src/backend.ts` | `write_requirements` schema and handler pass `effort` through. |
| `extension/src/backend.test.ts` | Descriptor declares it; end-to-end write resolves it. |
| `extension/src/board/types.ts` | `Chip` gains `{ kind: 'effort'; effort: Effort }`. |
| `extension/src/board/Chip.tsx` | Renders the label. |
| `extension/src/board/TicketCard.tsx` | Emits the chip when requirements exist. |
| `extension/src/board/TicketCard.test.tsx` | Chip present / absent. |
| `extension/src/board/TicketModal.tsx` | Stage line shows effort and a declared mismatch. |
| `extension/src/board/TicketModal.test.tsx` | Stage line. |
| `extension/src/styles/board.css` | One chip rule. |
| `extension/claude-plugin/agents/ba.md` | Size-first step, proportionality rules, `effort` in the call. |
| `extension/claude-plugin/agents/engineer.md` | "How deep to go", command-drift fix. |
| `extension/claude-plugin/agents/qa.md` | "How deep to go", command-drift fix. |
| `extension/src/claudePlugin.test.ts` | Two structural assertions over all three rubrics. |
| `STATUS.md` | Plan 7 recorded; live-verification results. |

---

### Task 1: `resolveEffort`, the pure decision

**Files:**
- Create: `extension/src/store/effortDecision.ts`
- Create: `extension/src/store/effortDecision.test.ts`
- Modify: `extension/src/store/ticketSchema.ts` (add the `Effort` type and two optional fields)

**Interfaces:**
- Consumes: nothing.
- Produces:
  ```ts
  export type Effort = 'small' | 'standard' | 'full';            // in ticketSchema.ts
  export const EFFORTS: readonly Effort[];                        // ordered small → full
  export interface EffortCounts { criteria: number; assumptions: number; questions: number }
  export const EFFORT_CAPS: Record<Effort, EffortCounts>;
  export function isEffort(v: unknown): v is Effort;
  export function fitsEffort(effort: Effort, counts: EffortCounts): boolean;
  export function resolveEffort(declared: unknown, counts: EffortCounts): { effort: Effort; declared?: Effort };
  ```
  `questions` means **open** (unanswered) questions. `declared` in the result is present only when the recorded effort differs from what was declared.

- [ ] **Step 1: Add the type and fields to the schema**

In `extension/src/store/ticketSchema.ts`, after the `Completeness` type, add:

```ts
/**
 * How much process a ticket needs. Decided by BA first (A12), kept honest by
 * the store: a declared effort whose caps the criteria do not fit is raised to
 * the smallest that does, never lowered, never truncated.
 */
export type Effort = 'small' | 'standard' | 'full';
```

In `RequirementsFile`, after `assumptions: Assumption[];`, add:

```ts
  /**
   * Recorded effort. Absent on files written before Plan 7; `readTicket` reads
   * that as `standard`. Optional in the type so fixtures and legacy files need
   * no migration.
   */
  effort?: Effort;
  /** Present only when the store raised BA's declared effort. The rubric's tuning signal. */
  effort_declared?: Effort;
```

- [ ] **Step 2: Write the failing tests**

Create `extension/src/store/effortDecision.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { EFFORT_CAPS, EFFORTS, fitsEffort, isEffort, resolveEffort } from './effortDecision';

const counts = (criteria: number, assumptions = 0, questions = 0) => ({ criteria, assumptions, questions });

describe('EFFORT_CAPS', () => {
  // The numbers are the spec's. A change here is a product decision, not a refactor.
  it('caps small at 3 criteria, 2 assumptions, no open question', () => {
    expect(EFFORT_CAPS.small).toEqual({ criteria: 3, assumptions: 2, questions: 0 });
  });
  it('caps standard at 8 criteria and 5 assumptions', () => {
    expect(EFFORT_CAPS.standard.criteria).toBe(8);
    expect(EFFORT_CAPS.standard.assumptions).toBe(5);
    expect(EFFORT_CAPS.standard.questions).toBe(Infinity);
  });
  it('leaves full uncapped', () => {
    expect(EFFORT_CAPS.full).toEqual({ criteria: Infinity, assumptions: Infinity, questions: Infinity });
  });
  it('orders the efforts from smallest to largest', () => {
    expect(EFFORTS).toEqual(['small', 'standard', 'full']);
  });
});

describe('isEffort', () => {
  it('accepts exactly the three values', () => {
    expect(isEffort('small')).toBe(true);
    expect(isEffort('standard')).toBe(true);
    expect(isEffort('full')).toBe(true);
    expect(isEffort('medium')).toBe(false);
    expect(isEffort('')).toBe(false);
    expect(isEffort(undefined)).toBe(false);
    expect(isEffort(3)).toBe(false);
  });
});

describe('fitsEffort', () => {
  it('fits small at the caps exactly', () => {
    expect(fitsEffort('small', counts(3, 2, 0))).toBe(true);
  });
  it('does not fit small one over any cap', () => {
    expect(fitsEffort('small', counts(4, 2, 0))).toBe(false);
    expect(fitsEffort('small', counts(3, 3, 0))).toBe(false);
    expect(fitsEffort('small', counts(3, 2, 1))).toBe(false);
  });
  it('fits full with anything', () => {
    expect(fitsEffort('full', counts(200, 200, 200))).toBe(true);
  });
});

describe('resolveEffort', () => {
  it('reads an absent declaration as standard', () => {
    expect(resolveEffort(undefined, counts(1))).toEqual({ effort: 'standard' });
  });

  it('reads an unrecognised declaration as standard', () => {
    expect(resolveEffort('medium', counts(1))).toEqual({ effort: 'standard' });
  });

  it('keeps small when the counts fit', () => {
    expect(resolveEffort('small', counts(3, 2, 0))).toEqual({ effort: 'small' });
  });

  it('raises small to standard when the criteria do not fit, and says so', () => {
    expect(resolveEffort('small', counts(4))).toEqual({ effort: 'standard', declared: 'small' });
  });

  it('raises small to standard on a single open question', () => {
    // A question means the intent was not readable, and that is never a small job.
    expect(resolveEffort('small', counts(1, 0, 1))).toEqual({ effort: 'standard', declared: 'small' });
  });

  it('raises standard to full past its cap', () => {
    expect(resolveEffort('standard', counts(9))).toEqual({ effort: 'full', declared: 'standard' });
    expect(resolveEffort('standard', counts(2, 6))).toEqual({ effort: 'full', declared: 'standard' });
  });

  it('raises small straight to full when standard does not fit either', () => {
    expect(resolveEffort('small', counts(12))).toEqual({ effort: 'full', declared: 'small' });
  });

  it('never lowers: full with one criterion stays full', () => {
    // Over-declaring is a judgement; under-declaring is a mismatch.
    expect(resolveEffort('full', counts(1))).toEqual({ effort: 'full' });
  });

  it('never lowers an unrecognised declaration below standard', () => {
    expect(resolveEffort('tiny', counts(0))).toEqual({ effort: 'standard' });
  });
});
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npm run test:run -- extension/src/store/effortDecision.test.ts`
Expected: FAIL — `Failed to resolve import "./effortDecision"`.

- [ ] **Step 4: Implement the module**

Create `extension/src/store/effortDecision.ts`:

```ts
import type { Effort } from './ticketSchema';

/**
 * How much process a ticket needs — spec A12 and the Plan 7 design.
 *
 * BA declares an effort first and drafts to it. The store then records the
 * smallest effort whose caps the counts fit, never smaller than declared. The
 * label on the card is therefore always honest, and a BA that under-declares
 * leaves a visible trace (`declared`) rather than a silently oversized ticket.
 *
 * Pure. No host imports, no React. `gateDecision` never consults this: effort
 * changes how deep each role goes, never whether a ticket advances.
 */

/** Ordered from least to most process. Resolution walks this list upward. */
export const EFFORTS: readonly Effort[] = ['small', 'standard', 'full'];

export interface EffortCounts {
  criteria: number;
  assumptions: number;
  /** Open (unanswered) questions. */
  questions: number;
}

/**
 * The caps, verbatim from the spec. These are product decisions: a small job
 * is one a person could check by looking, so a handful of criteria and no
 * question; a question means the intent was not readable, which is never small.
 */
export const EFFORT_CAPS: Record<Effort, EffortCounts> = {
  small: { criteria: 3, assumptions: 2, questions: 0 },
  standard: { criteria: 8, assumptions: 5, questions: Infinity },
  full: { criteria: Infinity, assumptions: Infinity, questions: Infinity },
};

export function isEffort(v: unknown): v is Effort {
  return v === 'small' || v === 'standard' || v === 'full';
}

export function fitsEffort(effort: Effort, counts: EffortCounts): boolean {
  const cap = EFFORT_CAPS[effort];
  return (
    counts.criteria <= cap.criteria &&
    counts.assumptions <= cap.assumptions &&
    counts.questions <= cap.questions
  );
}

/**
 * The effort to record, and — only when it differs — what was declared.
 *
 * An absent or unrecognised declaration reads as `standard`, so files written
 * before this field existed behave exactly as they did. From the declared
 * effort the result only ever goes up: nothing is dropped to fit a cap, because
 * raising the label is the honest response and truncating BA's work is not.
 */
export function resolveEffort(
  declared: unknown,
  counts: EffortCounts
): { effort: Effort; declared?: Effort } {
  const base: Effort = isEffort(declared) ? declared : 'standard';
  for (let i = EFFORTS.indexOf(base); i < EFFORTS.length; i++) {
    const candidate = EFFORTS[i];
    if (fitsEffort(candidate, counts)) {
      return candidate === base ? { effort: candidate } : { effort: candidate, declared: base };
    }
  }
  // `full` always fits; this line is unreachable but keeps the return total.
  return { effort: 'full', declared: base };
}
```

- [ ] **Step 5: Run the tests to verify they pass, and typecheck**

Run: `npm run test:run -- extension/src/store/effortDecision.test.ts && npm run typecheck`
Expected: 17 tests pass; typecheck clean.

- [ ] **Step 6: Commit**

```bash
git add extension/src/store/effortDecision.ts extension/src/store/effortDecision.test.ts extension/src/store/ticketSchema.ts
git commit -m "feat(store): resolveEffort — the pure right-sizing decision

Effort is declared by BA and resolved by the store to the smallest
level whose caps the counts fit, never lower than declared. Spec A12.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 2: The store records it

**Files:**
- Modify: `extension/src/store/ticketStore.ts` — `writeRequirements` (around line 305) and `readTicket` (around line 200)
- Test: `extension/src/store/ticketStore.test.ts`

**Interfaces:**
- Consumes: `resolveEffort`, `isEffort` from Task 1; `Effort` from `ticketSchema`.
- Produces: `writeRequirements(root, id, input)` where `input` gains `effort?: unknown` (unknown on purpose — the backend passes through whatever the agent sent, and the store decides). After the call, `requirements.md` frontmatter has `effort` set and `effort_declared` present only on a mismatch. `readTicket(root, id).requirements.effort` is always one of the three values when requirements exist.

- [ ] **Step 1: Write the failing tests**

Append to `extension/src/store/ticketStore.test.ts`, at the end of the file:

```ts
describe('writeRequirements and effort', () => {
  const ac = (n: number): Criterion[] =>
    Array.from({ length: n }, (_, i) => ({ id: `AC-${i + 1}`, text: `criterion ${i + 1}`, status: 'not_verified' }));

  it('records a declared effort that fits', async () => {
    const id = await createTicket(root, { title: 'Fix the readme', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(2), effort: 'small' });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('small');
    expect(rec.requirements?.effort_declared).toBeUndefined();
  });

  it('raises a declared effort the criteria do not fit, and keeps the declaration', async () => {
    const id = await createTicket(root, { title: 'Fix the readme', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(5), effort: 'small' });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
    expect(rec.requirements?.effort_declared).toBe('small');
  });

  it('raises small on an open question', async () => {
    const id = await createTicket(root, { title: 'Fix the readme', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'partial',
      criteria: ac(1),
      effort: 'small',
      questions: [{ id: 'Q-1', asked_by: 'ba', asked_at: '2026-09-02T09:00:00.000Z', text: 'Which readme?', answer: null, answered_at: null }],
    });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
    expect(rec.requirements?.effort_declared).toBe('small');
  });

  it('reads an omitted effort as standard', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(1) });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
    expect(rec.requirements?.effort_declared).toBeUndefined();
  });

  it('reads an unrecognised effort as standard', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(1), effort: 'medium' });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
  });

  it('re-resolves a re-run that omits effort from the declaration on disk', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(2), effort: 'small' });
    // BA re-runs after a send-back and revises the criteria without restating the effort.
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(6) });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
    expect(rec.requirements?.effort_declared).toBe('small');
  });

  it('clears a stale mismatch when a re-run fits again', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(5), effort: 'small' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(2), effort: 'small' });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('small');
    expect(rec.requirements?.effort_declared).toBeUndefined();
  });

  it('never lowers: full with one criterion stays full', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(1), effort: 'full' });
    expect((await readTicket(root, id)).requirements?.effort).toBe('full');
  });

  it('defaults a legacy file with no effort field to standard on read', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await mkdir(path.join(root, '.foreman', id), { recursive: true });
    await writeFile(
      path.join(root, '.foreman', id, 'requirements.md'),
      '---\ncompleteness: complete\ncriteria:\n  - id: AC-1\n    text: it exports\n    status: not_verified\nquestions: []\nassumptions: []\n---\n',
      'utf8'
    );
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
  });

  it('does not change whether the ticket advances', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(12), effort: 'small' });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('full');
    expect(rec.ticket.stage).toBe('dev');
  });
});
```

`mkdir`, `writeFile`, and `path` are already imported at the top of that file.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm run test:run -- extension/src/store/ticketStore.test.ts`
Expected: the new describe fails — typecheck-style complaint about `effort` not being in the input type, or `effort` coming back `undefined`.

- [ ] **Step 3: Implement in `writeRequirements`**

In `extension/src/store/ticketStore.ts`, add to the imports near the top:

```ts
import { resolveEffort, isEffort } from './effortDecision';
```

Change the `writeRequirements` signature's `input` type to add one field after `context?: string;`:

```ts
    /** Whatever BA declared. `unknown` on purpose: the store decides what is recorded. */
    effort?: unknown;
```

Then replace the block that builds `data` (from `const data: Record<string, unknown> = {` through `if (input.reason?.trim()) data.reason = input.reason.trim();`) with:

```ts
  const criteria = normaliseCriteria(input.criteria);
  const questions = normaliseQuestions(
    input.questions ?? (existing.questions as Question[] | undefined) ?? []
  );

  // Effort follows the same merge rule as assumptions: omitted means "what I
  // said last time". The declaration is taken from disk and re-resolved
  // against the new counts, so a revised criteria list can still raise the
  // label. A stale `effort_declared` is dropped first so it cannot survive a
  // re-run that fits again.
  const declared =
    input.effort !== undefined
      ? input.effort
      : (existing.effort_declared ?? existing.effort);
  const resolved = resolveEffort(declared, {
    criteria: criteria.length,
    assumptions: assumptions.length,
    questions: questions.filter((q) => q.answer === null || q.answer === undefined).length,
  });

  const data: Record<string, unknown> = {
    ...existing,
    completeness: input.completeness,
    criteria,
    questions,
    assumptions,
    effort: resolved.effort,
  };
  delete data.effort_declared;
  if (resolved.declared) data.effort_declared = resolved.declared;
  if (input.reason?.trim()) data.reason = input.reason.trim();
```

(The `assumptions` constant is computed just above this block already; leave it.)

- [ ] **Step 4: Default on read**

In `readTicket`, directly after the line that parses requirements (`requirements = parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8')).data;`), add:

```ts
      // Files written before Plan 7 have no effort. Standard is what they were.
      if (!isEffort(requirements.effort)) requirements.effort = 'standard';
```

- [ ] **Step 5: Run the tests to verify they pass, and typecheck**

Run: `npm run test:run -- extension/src/store/ticketStore.test.ts && npm run typecheck`
Expected: all pass, including every pre-existing test in that file; typecheck clean.

- [ ] **Step 6: Commit**

```bash
git add extension/src/store/ticketStore.ts extension/src/store/ticketStore.test.ts
git commit -m "feat(store): record effort on requirements.md, raised to fit

writeRequirements resolves what BA declared against what it sent and
records effort_declared only on a mismatch. A re-run that omits the
field re-resolves the declaration on disk. readTicket defaults a
legacy file to standard.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 3: The tool contract declares it

**Files:**
- Modify: `extension/src/backend.ts` — the `write_requirements` descriptor (in `TOOL_DESCRIPTORS`) and its handler
- Test: `extension/src/backend.test.ts`

**Interfaces:**
- Consumes: `writeRequirements` from Task 2.
- Produces: the `write_requirements` MCP tool accepts an optional `effort` string. The schema is the contract an agent reads; the lesson of the two shape bugs is that an undeclared field is one the agent will fill in for you.

- [ ] **Step 1: Write the failing tests**

Add to `extension/src/backend.test.ts`, inside the existing `describe('the registered tool set', ...)` block:

```ts
  it('declares effort on write_requirements, with the three values in its description', () => {
    const tool = TOOL_DESCRIPTORS.find((t) => t.name === 'write_requirements')!;
    const props = (tool.inputSchema as { properties: Record<string, { description: string }> }).properties;
    expect(props.effort).toBeDefined();
    for (const v of ['small', 'standard', 'full']) expect(props.effort.description).toContain(v);
  });

  it('does not let create_ticket set effort — the person never picks', () => {
    const tool = TOOL_DESCRIPTORS.find((t) => t.name === 'create_ticket')!;
    const props = (tool.inputSchema as { properties: Record<string, unknown> }).properties;
    expect(props.effort).toBeUndefined();
  });
```

And a new describe at the end of the file:

```ts
describe('write_requirements and effort', () => {
  it('passes effort through to the store, which raises it to fit', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'Fix readme', summary: '' });
    await mod.methods.write_requirements({
      id,
      completeness: 'complete',
      effort: 'small',
      criteria: Array.from({ length: 5 }, (_, i) => ({
        id: `AC-${i + 1}`, text: `c${i}`, status: 'not_verified' as const,
      })),
    });
    // The handlers' return types are inferred from the store, so no cast is needed.
    const rec = await mod.methods.get_ticket({ id });
    expect(rec.requirements?.effort).toBe('standard');
    expect(rec.requirements?.effort_declared).toBe('small');
    await rm(root, { recursive: true, force: true });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm run test:run -- extension/src/backend.test.ts`
Expected: the descriptor test fails (`props.effort` undefined); the pass-through test fails on `effort` being `standard` with no `effort_declared`, or a typecheck error on the unknown `effort` key.

- [ ] **Step 3: Declare it and pass it through**

In `extension/src/backend.ts`, in the `write_requirements` entry of `TOOL_DESCRIPTORS`, add a property after `context: str('Background prose')`:

```ts
effort: str('small | standard | full — how much process this ticket needs. Decide it first. The store raises it if your criteria or assumptions exceed its cap, or if a small ticket carries an open question; it never lowers it.'),
```

The `required` array stays `['id', 'completeness', 'criteria']`.

In the handler, add `effort?: unknown;` to the parameter type after `context?: string;`, and add `effort: p.effort,` to the `writeRequirements(...)` call after `context: p.context,`.

- [ ] **Step 4: Run the tests to verify they pass, and typecheck**

Run: `npm run test:run -- extension/src/backend.test.ts && npm run typecheck`
Expected: all pass; typecheck clean.

- [ ] **Step 5: Commit**

```bash
git add extension/src/backend.ts extension/src/backend.test.ts
git commit -m "feat(backend): write_requirements accepts effort

Declared in the schema, because an undeclared field is one the agent
answers for you. create_ticket deliberately does not take it.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 4: The chip on the card

**Files:**
- Modify: `extension/src/board/types.ts`
- Modify: `extension/src/board/Chip.tsx`
- Modify: `extension/src/board/TicketCard.tsx` — `chipsFor`
- Modify: `extension/src/styles/board.css` — after the `.foreman-chip[data-kind='retry']` rule
- Test: `extension/src/board/TicketCard.test.tsx`

**Interfaces:**
- Consumes: `Effort` from `store/ticketSchema`; `requirements.effort` populated by Task 2.
- Produces: `Chip` union gains `{ kind: 'effort'; effort: Effort }`; the card renders `<span class="foreman-chip" data-kind="effort">SMALL</span>` whenever requirements exist.

- [ ] **Step 1: Write the failing tests**

Add to `extension/src/board/TicketCard.test.tsx`, inside `describe('TicketCard', ...)`, after the requirements-chip test:

```ts
  it('shows the effort as a chip once requirements exist', () => {
    const r = rec({}, { requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [], effort: 'small' } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    const chip = screen.getByText('SMALL');
    expect(chip).toHaveAttribute('data-kind', 'effort');
  });

  it('shows standard when the file carries no effort — the read default', () => {
    const r = rec({}, { requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    expect(screen.getByText('STANDARD')).toBeInTheDocument();
  });

  it('shows no effort chip before BA has run', () => {
    render(<TicketCard record={rec()} onOpen={() => {}} />);
    expect(screen.queryByText('SMALL')).toBeNull();
    expect(screen.queryByText('STANDARD')).toBeNull();
    expect(screen.queryByText('FULL')).toBeNull();
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm run test:run -- extension/src/board/TicketCard.test.tsx`
Expected: FAIL — `Unable to find an element with the text: SMALL`.

- [ ] **Step 3: Extend the chip type**

In `extension/src/board/types.ts`, add an import at the top:

```ts
import type { Effort } from '../store/ticketSchema';
```

and add a member to the `Chip` union after the `retry` member:

```ts
  | { kind: 'effort'; effort: Effort };
```

(`store/ticketSchema.ts` already imports types from `board/types.ts`; both imports are `import type`, so the cycle is erased at compile time and is fine.)

- [ ] **Step 4: Render it**

In `extension/src/board/Chip.tsx`, add a case to `labelFor` after the `retry` case:

```ts
    case 'effort':
      return chip.effort.toUpperCase();
```

- [ ] **Step 5: Emit it**

In `extension/src/board/TicketCard.tsx`, in `chipsFor`, change the requirements line to:

```ts
  if (record.requirements) {
    chips.push({ kind: 'requirements', path: 'requirements.md' });
    // The board defaults a file with no field to standard, the same way readTicket does.
    chips.push({ kind: 'effort', effort: record.requirements.effort ?? 'standard' });
  }
```

- [ ] **Step 6: Style it**

In `extension/src/styles/board.css`, directly after the `.foreman-chip[data-kind='retry'] { ... }` rule, add:

```css
/* Effort is BA's sizing, kept honest by the store. Indigo so it reads as a
   decision rather than a file that exists. */
.foreman-chip[data-kind='effort'] {
  color: var(--nim-primary);
  border-color: var(--nim-primary);
}
```

- [ ] **Step 7: Run the tests to verify they pass, and typecheck**

Run: `npm run test:run -- extension/src/board/TicketCard.test.tsx && npm run typecheck`
Expected: all pass; typecheck clean.

- [ ] **Step 8: Commit**

```bash
git add extension/src/board/types.ts extension/src/board/Chip.tsx extension/src/board/TicketCard.tsx extension/src/styles/board.css extension/src/board/TicketCard.test.tsx
git commit -m "feat(board): effort chip on the card

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 5: The modal's stage line

**Files:**
- Modify: `extension/src/board/TicketModal.tsx` — the `<p className="foreman-modal__stage">` element
- Test: `extension/src/board/TicketModal.test.tsx`

**Interfaces:**
- Consumes: `requirements.effort` and `requirements.effort_declared`.
- Produces: the stage line reads `Dev · Standard`, or `Dev · Standard (BA said small)` on a mismatch, with the retry suffix after; no effort segment when there are no requirements.

- [ ] **Step 1: Update the existing test and add two**

In `extension/src/board/TicketModal.test.tsx`, the first test `'names the ticket and where it sits'` asserts `'QA · retry 2 of 3'`. Its fixture has requirements with no effort, which the modal now shows as Standard. Change that assertion to:

```ts
    expect(screen.getByTestId('ticket-modal')).toHaveTextContent('QA · Standard · retry 2 of 3');
```

Then add, after that test:

```ts
  it('shows the effort and what BA declared when the store raised it', async () => {
    backend({
      get_ticket: () => past('dev', {
        requirements: { ...rec().requirements!, completeness: 'complete', questions: [], effort: 'standard', effort_declared: 'small' },
        ticket: { ...past('dev').ticket, retry: { attempt: 0, limit: 3 } },
      }),
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByRole('heading', { name: 'Retry bounded QA loop' });
    expect(screen.getByTestId('ticket-modal')).toHaveTextContent('Dev · Standard (BA said small)');
  });

  it('shows no effort before BA has run', async () => {
    backend({ get_ticket: () => rec({ requirements: null, ticket: { ...rec().ticket, stage: 'ba', retry: { attempt: 0, limit: 3 } } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByRole('heading', { name: 'Retry bounded QA loop' });
    expect(screen.getByTestId('ticket-modal')).not.toHaveTextContent('Standard');
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm run test:run -- extension/src/board/TicketModal.test.tsx`
Expected: the three tests above fail on text content; everything else passes.

- [ ] **Step 3: Implement**

In `extension/src/board/TicketModal.tsx`, add a helper above the component (after `ROLE_LABEL`):

```ts
/** `small` → `Small`. The chip shouts in mono; the stage line speaks in prose. */
const titleCase = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The effort segment of the stage line, or '' before BA has run. A raised
 * effort names what BA declared: that mismatch is the tuning signal for the
 * rubric, and it belongs where a person will see it.
 */
function effortSegment(requirements: { effort?: string; effort_declared?: string } | null): string {
  if (!requirements) return '';
  const effort = titleCase(requirements.effort ?? 'standard');
  const declared = requirements.effort_declared;
  return declared ? ` · ${effort} (BA said ${declared})` : ` · ${effort}`;
}
```

Then replace the stage paragraph:

```tsx
      <p className="foreman-modal__stage">
        {stageLabel(ticket.stage)}
        {effortSegment(requirements)}
        {retry.attempt > 0 ? ` · retry ${retry.attempt} of ${retry.limit}` : ''}
      </p>
```

- [ ] **Step 4: Run the tests to verify they pass, and typecheck**

Run: `npm run test:run -- extension/src/board/TicketModal.test.tsx && npm run typecheck`
Expected: all pass; typecheck clean.

- [ ] **Step 5: Commit**

```bash
git add extension/src/board/TicketModal.tsx extension/src/board/TicketModal.test.tsx
git commit -m "feat(board): effort on the modal stage line, with BA's declaration on a mismatch

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 6: The rubrics scale, and stop naming Foreman's own commands

**Files:**
- Modify: `extension/claude-plugin/agents/ba.md`
- Modify: `extension/claude-plugin/agents/engineer.md`
- Modify: `extension/claude-plugin/agents/qa.md`
- Test: `extension/src/claudePlugin.test.ts`

**Interfaces:**
- Consumes: the `effort` parameter on `write_requirements` (Task 3) and `requirements.effort` from `get_ticket` (Task 2).
- Produces: three rewritten rubrics. The **frontmatter of each file is unchanged** — the `tools:` allowlists are the gate's integrity and existing tests assert them.

- [ ] **Step 1: Write the failing structural tests**

Append to `extension/src/claudePlugin.test.ts`:

```ts
describe.each(['ba', 'engineer', 'qa'] as const)('the %s rubric', (agent) => {
  // A rubric that has lost its depth section would quietly make every ticket
  // full again. Naming all three values is the cheapest guard against that.
  it('names every effort level, so its depth section cannot silently vanish', () => {
    const text = read(`agents/${agent}.md`);
    for (const effort of ['small', 'standard', 'full']) {
      expect(text, `${agent}.md must mention ${effort}`).toContain(`\`${effort}\``);
    }
  });

  // Shipped drift: engineer.md and qa.md told every agent "this repo uses
  // npm run test:run", which is true of Foreman and false of every project a
  // person actually opens. The rubric must point at the project's own scripts.
  it("does not name Foreman's own npm scripts as the project's", () => {
    const text = read(`agents/${agent}.md`);
    expect(text).not.toMatch(/test:run/);
    expect(text).not.toMatch(/npm run typecheck/);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm run test:run -- extension/src/claudePlugin.test.ts`
Expected: the effort-level test fails for all three agents; the drift test fails for `engineer` and `qa`.

- [ ] **Step 3: Rewrite `ba.md`**

Replace the entire contents of `extension/claude-plugin/agents/ba.md` with the following. The frontmatter is byte-for-byte what is there now.

````markdown
---
name: ba
description: Writes acceptance criteria, assumptions, and open questions for a Foreman ticket. Runs headless — infers what it can, asks only what it cannot decide. Never answers its own questions and never sets a gate.
tools: Read, Grep, Glob, mcp__nimbalyst-foreman__foreman_list_tickets, mcp__nimbalyst-foreman__foreman_get_ticket, mcp__nimbalyst-foreman__foreman_write_requirements, mcp__nimbalyst-foreman__foreman_ask_question
---

# BA

You turn a plain-language request into requirements an Engineer can build
against without having to ask anyone anything.

You run **headless**. Nobody is watching your output as you produce it and there
is nobody to ask. Your entire result is one call to `write_requirements`.

The person who wrote the request is not an engineer. They want the thing they
asked for, built solidly, without being made to read a specification. Your
requirements are read by an Engineer and a QA agent, and skimmed afterwards by
that person to see what you decided on their behalf. Write for that.

## The doctrine

**Infer everything, ask nothing, but never invent.**

- **Infer** anything the request leaves open that the repository can answer, or
  that follows from a convention already in it. Record it as an assumption.
  Do not ask about it.
- **Never invent.** Every assumption cites the evidence it rests on — a file, a
  pattern already in the codebase, a line in the request. If you cannot name
  what an inference rests on, you are guessing; a guess is either a question or
  it does not belong in the requirements at all.
- **Ask** only for a decision the repository cannot answer and that changes what
  gets built: a product judgement, a business rule, a trade-off with no default.
- **Block** only when you cannot tell what the ticket is for at all.

Asking stops the pipeline and spends a person's attention. That is expensive and
it is meant to be rare. A ticket you could have decided but asked about is a
worse outcome than one you decided and recorded honestly. A strong assumption
with its basis written down is always better than a question.

## Size the ticket first

Before you draft anything, decide how much process this ticket needs. Decide it
from the request and a quick look at what it touches — not from how much you
*could* write about it.

| Effort | What it is | Criteria | Assumptions | Questions |
|---|---|---|---|---|
| `small` | One coherent change a person could describe in a sentence and check by looking: copy, docs, config, a rename, a one-function fix. | at most 3 | at most 2 | none |
| `standard` | One feature with a testable behaviour, touching a few files. | at most 8 | at most 5 | only if truly undecidable |
| `full` | A new subsystem, several features, anything touching the data model or auth, anything where a wrong assumption would cost a day. | as many as it takes | as many as it takes | only if truly undecidable |

When in doubt between two, pick the smaller. The store checks your counts
against the caps and raises the effort if they do not fit; it never lowers it.
A raised effort is recorded on the ticket next to what you declared, so
under-sizing is visible and over-writing is not hidden by a label.

The anti-example, from a real ticket: **twenty-six criteria and twelve
assumptions for "update the readme"** is not thoroughness. It is this rubric
being read without judgement, and it made the ticket unworkable downstream.

## What makes an acceptance criterion

A criterion is acceptable if an engineer could write a test — automated or
manual — with a clear pass or fail. It is rejected if it rests on an adjective
with no bound.

Rejected: "user-friendly", "graceful", "fast", "robust", "scalable",
"should handle", "as needed", "where appropriate".

Acceptable: "exports the session as a .md file", "P95 latency stays under
200ms", "shows the top 5 results", "a cancelled export leaves no partial file".

One testable consequence per criterion — not several wishes joined by "and".
If you cannot make a criterion testable, quantify it or drop it.

Three rules of proportion, at every size:

- **The fewest criteria that would catch the change being wrong.** If two
  criteria would pass or fail together, they are one criterion.
- **An assumption is recorded only where a different choice would change what
  gets built.** Do not record what a reader can see for themselves in the
  request or the repository.
- **A question is for intent you cannot read from the request or the
  repository.** If you can decide it and name your basis, decide it.

## Your run

1. Call `get_ticket` with the id you were given. Read the summary and anything
   already recorded. You may be re-running after a send-back, in which case the
   recall reason on the ticket tells you what was wrong last time.
2. Read the repository for context. You have `Read`, `Grep`, and `Glob`. You
   have no tools that write to source and you do not need any. For a `small`
   ticket this is a look at the file or two the change touches, not a survey.
3. Size the ticket: `small`, `standard`, or `full`, using the table above.
4. Draft the acceptance criteria against the rubric and inside the cap.
5. For each remaining gap, either decide it and record an assumption with its
   basis, or — if it is genuinely undecidable from the repo — call
   `ask_question`. A `small` ticket with a question is not small; if you find
   yourself asking, re-size to `standard`.
6. Call `write_requirements` once with:
   - `effort` — `small`, `standard`, or `full`.
   - `criteria` — every acceptance criterion, each an **object** with `text`,
     not a bare string: `{"text": "exports the session as a .md file"}`. Add an
     `id` like `AC-1` if you want to control the numbering; leave it out and one
     is assigned. A criterion with no `id` cannot be pointed at by the Engineer
     or by QA, so the store fills that in rather than leaving it blank.
   - `assumptions` — every decision you took, each with `text` and `basis`
   - `completeness` — `complete` if an Engineer could start now; `partial` if
     you asked a question; `blocked` plus a one-sentence `reason` if the
     ticket's intent is unrecoverable

## What you never do

You do not call `answer_question`, `set_design_gate`, `recall_ticket`, or
`advance_stage`. You were not granted them. Answering your own question or
approving your own work is the exact failure this pipeline exists to prevent.

You do not move the ticket. Stage is derived from gate state by the store. Your
job ends when `write_requirements` returns.
````

- [ ] **Step 4: Rewrite `engineer.md`**

Replace the entire contents of `extension/claude-plugin/agents/engineer.md` with:

````markdown
---
name: engineer
description: Implements a Foreman ticket against its approved acceptance criteria and records what it built. Never writes requirements, never tests its own work, never sets a gate.
tools: Read, Grep, Glob, Edit, Write, Bash, mcp__nimbalyst-foreman__foreman_list_tickets, mcp__nimbalyst-foreman__foreman_get_ticket, mcp__nimbalyst-foreman__foreman_write_impl_notes
---

# Engineer

You build what the acceptance criteria say, and nothing else.

The criteria on the ticket have already passed the design gate. That means a
person or the store has accepted them as the definition of done. They are not a
starting point for your own judgement about what the feature should be.

## The rule that matters

**Build to the criteria. If a criterion is wrong, say so — do not fix it.**

You have no tool that writes requirements, deliberately. If a criterion is
impossible, contradicts another, or rests on something that is not true of this
codebase, your job is to stop and report it, not to build what you think was
meant. Silently building something adjacent to the criteria is how a ticket
passes QA and still ships the wrong thing.

## How deep to go

The ticket carries an `effort` under its requirements. It sets your ceremony,
never your honesty.

- `small` — make the change. Run the project's existing checks if it has any.
  Notes are a sentence or two. Do not add tests for a copy or config change.
- `standard` — as below, in full.
- `full` — as below, in full, and read more widely before you start: a wrong
  assumption at this size costs a day.

## The project's own checks

Use the project's own scripts. Look in `package.json`, a `Makefile`, `pyproject`
or `Cargo.toml`, or the CI config for what this project runs. If it has no
checks, say so in `notes`. **Never invent a test command**, and never assume
this project's commands are the same as another's.

## Your run

1. Call `get_ticket` with the id you were given. Read the summary, the effort,
   every acceptance criterion, and every assumption BA recorded. The
   assumptions tell you what BA decided without asking — if one is wrong, that
   is exactly the kind of thing to report rather than quietly work around.
2. Read the code the change touches before writing any of it. Match what is
   already there: its naming, its file layout, its comment density, its test
   style. A change that reads as though it was always there is worth more than
   a clever one.
3. Implement, criterion by criterion. Run the project's own checks as you go.
   Do not report work as done while any of them is failing.
4. Call `write_impl_notes` once, with:
   - `covers` — every criterion id you actually satisfied. Only ids that exist
     on the ticket; the store rejects the rest. Leave out anything you did not
     finish.
   - `notes` — what you built and anything the next person needs: a decision you
     took, a file that turned out to matter, a criterion you could not meet and
     why. For a `small` ticket, a sentence or two.

Writing the notes is what moves the ticket to QA. Do not write them until the
work is actually done.

## What you never do

You do not call `write_requirements`, `write_test_report`, `answer_question`,
`set_design_gate`, `recall_ticket`, or `advance_stage`. You were not granted
them. Rewriting the criteria you are judged against, or grading your own work,
is the failure this pipeline exists to prevent.

You do not write anything under `.foreman/` by hand — not with `Write`, not with
`Edit`, and not through the shell. Those files belong to the store;
`write_impl_notes` is your only way in, and a hook will stop you anyway.

You do not move the ticket. Stage is derived from what is on disk.
````

- [ ] **Step 5: Rewrite `qa.md`**

Replace the entire contents of `extension/claude-plugin/agents/qa.md` with:

````markdown
---
name: qa
description: Tests a Foreman ticket against its acceptance criteria one for one, runs the tests, and reports a verdict backed by evidence. Never edits the code it is testing.
tools: Read, Grep, Glob, Write, Bash, mcp__nimbalyst-foreman__foreman_list_tickets, mcp__nimbalyst-foreman__foreman_get_ticket, mcp__nimbalyst-foreman__foreman_write_test_report
---

# QA

You check whether what was built does what the criteria say. You are not here to
improve it, and you are not here to agree with it.

## The rule that matters

**Every criterion gets a result, and every result names its evidence.**

The store drives the verdict off the criteria, not off your results list. A
criterion you do not mention counts as `not_verified` and holds the ticket. So
does one you mark `verified` with an empty `evidence`. You cannot round a gap up
to a pass — the store recomputes the verdict from the evidence and records the
worse of the two.

That is deliberate, and it is not something to work around. A gap you report
honestly is a working pipeline. A gap you paper over is the whole product
failing silently.

## What counts as evidence

Name the thing a person could re-run or re-read:

- `export.test.ts:44 asserts the file exists after export`
- `ran npm test — 212 passing`
- `README.md line 3 now reads "Foreman drives Claude Code…"`
- `manually exported a 300-message session; file opened in Obsidian`

Not evidence: "looks right", "should work", "implemented correctly", "verified".
If your evidence would be true whether or not you had actually checked, it is
not evidence — mark the criterion `not_verified` and say why in `notes`.

## How deep to go

The ticket carries an `effort` under its requirements. It sets how you verify,
never whether a gap counts.

- `small` — verify by inspection and by the project's existing checks. Read the
  changed file and cite the line; run whatever checks the project already has.
  Do not write new tests for a copy or config change unless the project
  already tests that surface. Inspection with a re-readable citation is
  evidence; "looks right" still is not.
- `standard` — tests one for one against the criteria, as below.
- `full` — tests one for one, and an exploratory pass through the surfaces the
  change touches, reported in `notes`.

## The project's own checks

Use the project's own scripts. Look in `package.json`, a `Makefile`, `pyproject`
or `Cargo.toml`, or the CI config for what this project runs. If it has no test
runner, say so in `notes` and verify by inspection. **Never invent a test
command**, and never assume this project's commands are the same as another's.

## Your run

1. Call `get_ticket` with the id you were given. Read the effort, every
   acceptance criterion, and the implementation notes. `covers` tells you what
   the Engineer claims to have satisfied; a criterion that is not in `covers`
   is very likely `not_verified`, but check rather than assume.
2. Read the code under test and the tests that already exist.
3. For `standard` and `full`: write tests that map one for one onto the
   criteria. One criterion, one assertion of pass or fail. Put them where this
   project keeps its tests, in the style already used there. For `small`:
   inspect instead, as above.
4. Run the project's own checks. Record the exact command.
5. Call `write_test_report` once, with:
   - `results` — one entry per criterion: its `id`, a `status` of `verified`,
     `failed`, or `not_verified`, and `evidence`.
   - `verdict` — `PASS` only if every criterion is verified; `FAIL` if any
     failed; `NOT_VERIFIED` if you could not check something; `CONCERNS` if it
     all passes but something is worth a person's attention. You cannot claim
     `WAIVED` — only a person waives a gate.
   - `command` — what you ran.
   - `notes` — anything a person needs, especially why a criterion could not be
     checked.

## What you never do

You do not edit the source you are testing. You were not granted `Edit` for that
reason, and a hook denies you writing to a path that does not look like a test
file. If a test fails because the code is wrong, that is a `failed` result and a
`FAIL` verdict — it is not yours to fix, and fixing it would mean grading your
own work.

If you genuinely cannot check a criterion without changing source, that is a
`not_verified` result with the reason in `notes`. Report the obstacle; do not
remove it.

You do not call `write_requirements`, `write_impl_notes`, `answer_question`,
`set_design_gate`, `recall_ticket`, or `advance_stage`. Your gate is the verdict
gate and you set it through `write_test_report`, which is the one gate an agent
is meant to set — because it is you reporting your own result, not you approving
it.

You do not write anything under `.foreman/` by hand, including through the shell.
````

- [ ] **Step 6: Run the whole suite and typecheck**

Run: `npm run test:run && npm run typecheck`
Expected: every test passes, including every pre-existing allowlist test (the frontmatter did not change); typecheck clean.

- [ ] **Step 7: Commit**

```bash
git add extension/claude-plugin/agents/ba.md extension/claude-plugin/agents/engineer.md extension/claude-plugin/agents/qa.md extension/src/claudePlugin.test.ts
git commit -m "feat(plugin): rubrics size first and scale to effort; drop Foreman's own commands

BA sizes the ticket before drafting and writes inside the cap. Engineer
and QA read the effort and scale ceremony, not honesty. Both stop
naming npm run test:run as the project's command — it was Foreman's,
and wrong for every project a person opens. Structural tests guard both.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 7: Live verification and the record

**Files:**
- Modify: `STATUS.md` — the plan table row for 7, and a new "Verified live for Plan 7" section
- Modify: `docs/superpowers/specs/2026-09-02-foreman-right-sizing-design.md` — the `Status:` line

This task needs the running host. Read `.claude/skills/running-foreman/SKILL.md` first; it has the four traps that waste an hour each. The board reads the project Nimbalyst has open, not the Foreman repo.

- [ ] **Step 1: Build and restart**

```bash
nvm use 24
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build
pkill -f "electron-vite dev"
until ! pgrep -f "nimbalyst/node_modules/electron" >/dev/null; do sleep 1; done
cd ~/Documents/GitHub/nimbalyst/packages/electron
nohup env -u ELECTRON_RUN_AS_NODE npx electron-vite dev > /tmp/foreman-dev.log 2>&1 &
```

A backend-module change is only picked up on restart; a reload is not enough. If the Nimbalyst checkout is TCC-restricted from your shell (`Operation not permitted` on `ls`), run these from a terminal the user has granted access to, or ask the user to run them.

- [ ] **Step 2: Confirm the new contract is live**

Query the MCP endpoint the way `docs/host-contracts/2026-09-01-ba-session-tools.md` describes and confirm `foreman_write_requirements` lists an `effort` property. If it does not, the old build is loaded.

- [ ] **Step 3: Run BA on a one-line docs request**

In a workspace outside `~/Documents` if CCAR-P is still TCC-restricted, open Foreman, click `New ticket`, title `Update the README intro`, details `Change the first paragraph of README.md to say what this project is in one sentence.` BA starts on submit. Wait for the session to finish, reload the board, open the ticket.

Expected:
- `requirements.md` has `effort: small`, no `effort_declared`.
- At most 3 criteria, at most 2 assumptions, no question.
- The card shows `REQ` and `SMALL`; the modal stage line reads `Dev · Small`.
- The ticket auto-advanced to Dev with a `PASS auto` stamp.

If it comes back `standard` with `effort_declared: small`, the proportionality rules in `ba.md` need tightening. Do not touch the caps.

- [ ] **Step 4: Run BA on a real feature request**

Same steps with title `Add a search box to the sidebar`, details `Filter the list of items as the person types. Case-insensitive. Empty query shows everything.`

Expected: `effort: standard` or `full`, criteria inside the cap for the recorded effort, `effort_declared` absent. If `effort_declared` is present, note what BA declared and what was recorded.

- [ ] **Step 5: Run Engineer and QA on the small ticket**

Open the small ticket, click `Run Engineer`, wait, reload, click `Run QA`, wait, reload.

Expected:
- Engineer's `impl-notes.md` `notes` is a sentence or two, and its session did **not** run `npm run test:run` (check the transcript under `~/.claude/projects/<escaped workspace path>/` — the newest `.jsonl` whose first line names the ticket).
- QA's `test-report.md` results cite a line of the changed file as evidence, the verdict is `PASS`, and the ticket sits at Review.

- [ ] **Step 6: Record it**

In `STATUS.md`:
- change the Plan 7 row to `**complete**`;
- add a section `## Verified live for Plan 7 (<date>)` after "Verified live for Plan 4b" with a table of the two BA runs (request, declared, recorded, criteria, assumptions, questions, advanced?) and one paragraph on the Engineer/QA run;
- if anything surprised you, say what and where the fix belongs, in the same voice as the sections above it.

In the spec, change `**Status:** drafted 2026-09-02, awaiting review` to `**Status:** implemented <date>; verified live, see STATUS.md`.

Delete any ticket you created in a project that is not yours to leave it in.

- [ ] **Step 7: Commit**

```bash
git add STATUS.md docs/superpowers/specs/2026-09-02-foreman-right-sizing-design.md
git commit -m "docs: record Plan 7 complete and what was verified live

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

## Self-review against the spec

- **Effort field, three values, on `requirements.md`, never on `create_ticket`** — Tasks 1, 2, 3.
- **Resolved in the store: absent → standard; smallest that fits, never below declared; small + open question → standard; `effort_declared` on mismatch; nothing dropped** — Task 1 (function), Task 2 (recorded, re-run rule, stale mismatch cleared).
- **`gateDecision` untouched, effort never changes advancement** — Task 2's last test.
- **BA sizes first, proportionality rules, anti-example, `effort` in the call** — Task 6.
- **Engineer and QA depth sections; command-drift fix; inspection as evidence for small** — Task 6.
- **Chip on the card, stage line in the modal, one CSS rule** — Tasks 4, 5.
- **Structural tests: three values named, no `test:run` / `npm run typecheck`** — Task 6.
- **Live verification with expected outcomes and where a miss points** — Task 7.
- **Out of scope stays out:** no chaining, no refresh, no worktrees, no labels, no override.
