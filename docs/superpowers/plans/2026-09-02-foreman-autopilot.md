# Foreman Autopilot (Plan 8a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A ticket runs itself from `Create ticket` to Review with no further click: roles chain, a QA failure loops back to Engineer within the retry limit, the board refreshes while anything runs, and the ticket shows what its agent is doing.

**Architecture:** The store learns one more fact per role write (`written_at` on impl notes, `attempt` on a failed verdict) and `deriveStage` reads it, so the QA loop is evidence-based. A pure `nextRun` decides what the autopilot may start; a panel-side runner starts it after every board load and refuses to restart a role that left no evidence. Two withheld tools, `prepare_run` and `finish_run`, record runs on the ticket so the board knows what is in flight and the live feed can find the CLI transcript. The feed is a pure resolver over the transcript files the CLI already writes.

**Tech Stack:** TypeScript, React 18, vitest + Testing Library (fake timers for polling), plain markdown agent files.

**Spec:** `docs/superpowers/specs/2026-09-02-foreman-autopilot-design.md` — Plan 8a is everything except the "Worktrees (Plan 8b)" section. Host facts it relies on: `docs/host-contracts/2026-09-02-sendprompt-cwd-and-transcripts.md`.

## Global Constraints

- **Node 24** (`nvm use 24`). `npm run test:run` and `npm run typecheck` must both be clean before every commit; the Stop hook enforces this.
- **Never set `ANTHROPIC_API_KEY`** anywhere. The provider literal stays `'claude-code'`; a test asserts it.
- **Pipeline logic stays out of components** (constraint 5): `transitions.ts`, `stageDecision.ts`, `runLog.ts`, and `autopilot.ts`'s `tick` are pure, no host or React imports.
- **`gateDecision` is untouched.** Effort is untouched.
- **A person's decision is never pre-empted.** The autopilot starts nothing on a ticket held at BA by an open question, a `partial`, or a `blocked`.
- **It cannot spin.** A role is not auto-restarted on a ticket unless the ticket changed after that role's last run ended. Bookkeeping writes (`prepare_run`, `finish_run`) never bump `updated`, or the rule would defeat itself.
- **Loop numbers, verbatim:** `retry.limit` stays 3; `attempt` increments on `FAIL` or `NOT_VERIFIED` only; `CONCERNS` goes to Review; a `run` older than 30 minutes with no `finish_run` is stale; poll every 3 s while anything is in flight, 15 s otherwise; the feed returns the last 60 events.
- **Every CSS selector is scoped under `.foreman-root`.** Motion honours the existing `prefers-reduced-motion` rule.
- **The feed speaks in sentences** ("Editing README.md"), never tool names, except for a tool it does not know.
- **Commit messages end with** `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.
- Never edit anything under `.foreman/` by hand.

---

## File map

| File | Responsibility |
|---|---|
| `extension/src/board/types.ts` | `RoleId` moves here (pure home). |
| `extension/src/store/ticketSchema.ts` | `RunRecord`; `run`, `runs` on `TicketFile`; `written_at` on `ImplNotesFile`. |
| `extension/src/store/stageDecision.ts` | The loop rules. |
| `extension/src/store/ticketStore.ts` | `written_at`, `attempt`, recall resets attempt, `prepareRun`, `finishRun`, `implEvidence`. |
| `extension/src/store/runLog.ts` (new) | Transcript resolution and summaries. Pure over `node:fs/promises`. |
| `extension/src/backend.ts` | `prepare_run`, `finish_run`, `get_run_log`; `WITHHELD_FROM_AGENTS` gains two. |
| `extension/claude-plugin/hooks/guard-store.sh` | Denies the two new withheld tools. |
| `extension/src/board/transitions.ts` | `manualRun`, `nextRun`, `inFlight`, `stalled`. |
| `extension/src/board/agentSession.ts` | Brackets `sendPrompt` with `prepare_run` / `finish_run`; re-run prompt; `onSettled`. |
| `extension/src/board/foremanClient.ts` | `prepareRun`, `finishRun`, `getRunLog`. |
| `extension/src/board/autopilot.ts` (new) | `tick`; the `Auto` setting. |
| `extension/src/board/useAutopilot.ts` (new) | Ticks after every load; exposes the toggle. |
| `extension/src/board/useTickets.ts` | Polling. |
| `extension/src/board/useTicketDetail.ts` | Polling while its ticket is in flight. |
| `extension/src/board/useRunLog.ts` (new) | Polls `get_run_log` for the modal. |
| `extension/src/board/ActivityFeed.tsx` (new) | Renders events. |
| `extension/src/board/TicketModal.tsx` | Activity section; manual button reads `manualRun`; running state from the store. |
| `extension/src/board/TicketCard.tsx` | Running and stalled lines. |
| `extension/src/board/Masthead.tsx`, `BoardPanel.tsx`, `index.tsx` | The `Auto` toggle wired through. |
| `extension/src/styles/board.css` | Pulse, running line, activity list, toggle. |
| `extension/claude-plugin/agents/engineer.md` | "When you are re-run after a FAIL". |
| `STATUS.md` | Plan 8a recorded; live results. |

---

### Task 1: The loop in the store

**Files:**
- Modify: `extension/src/board/types.ts`
- Modify: `extension/src/store/ticketSchema.ts`
- Modify: `extension/src/store/stageDecision.ts`
- Modify: `extension/src/store/ticketStore.ts` — `isImplemented`, `reconcile`, `setDesignGate`, `recallTicket`, `writeImplNotes`, `writeTestReport`
- Test: `extension/src/store/stageDecision.test.ts`, `extension/src/store/ticketStore.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // board/types.ts
  export type RoleId = 'ba' | 'engineer' | 'qa';
  // store/ticketSchema.ts
  export interface RunRecord { role: RoleId; started_at: string; ended_at?: string; session_id?: string }
  // TicketFile gains: run?: RunRecord; runs?: RunRecord[];
  // ImplNotesFile gains: written_at?: string;
  // store/stageDecision.ts
  export interface StageInputs {
    design?: GateRecord; verdict?: GateRecord; implemented: boolean;
    /** `written_at` of impl-notes.md, when it has one. */
    implementedAt?: string;
    retry?: { attempt: number; limit: number };
  }
  ```

- [ ] **Step 1: Types**

In `extension/src/board/types.ts`, after `export type GateId = …;`, add:

```ts
/** The three agent roles. Lives here, not in agentSession, so pure modules can name it. */
export type RoleId = 'ba' | 'engineer' | 'qa';
```

In `extension/src/store/ticketSchema.ts`, change the first import to
`import type { StageId, GateId, GateVerdict, RoleId } from '../board/types';` and add after `GateRecord`:

```ts
/**
 * One agent session on a ticket. `run` is the one in flight; `runs` is the
 * history. Written by `prepare_run` / `finish_run`, never by an agent, and
 * never bumping `updated` — the autopilot's spin guard compares `updated`
 * against `ended_at`, so bookkeeping must not count as a change.
 */
export interface RunRecord {
  role: RoleId;
  started_at: string;
  ended_at?: string;
  /** The Nimbalyst session id, which is also the CLI transcript's file name. */
  session_id?: string;
}
```

In `TicketFile`, after `retry: { attempt: number; limit: number };`, add:

```ts
  run?: RunRecord;
  runs?: RunRecord[];
```

In `ImplNotesFile`, after `branch?: string;`, add:

```ts
  /** Set by the store on every write. `deriveStage` compares it with the verdict's `at`. */
  written_at?: string;
```

- [ ] **Step 2: Failing stage tests**

In `extension/src/store/stageDecision.test.ts`, replace the test `'holds at QA on every verdict that is not a pass'` with these, and add the rest after it:

```ts
  it('sends CONCERNS to Review — everything passed; a person reads the concern there', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: true, verdict: gate('CONCERNS', 'qa') }))
      .toBe('review');
  });

  it('sends a failed verdict back to Dev while attempts remain', () => {
    for (const v of ['FAIL', 'NOT_VERIFIED'] as const) {
      expect(deriveStage({
        design: gate('PASS'), implemented: true, verdict: gate(v, 'qa'),
        retry: { attempt: 1, limit: 3 },
      })).toBe('dev');
    }
  });

  it('treats a missing retry record as attempts remaining', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: true, verdict: gate('FAIL', 'qa') }))
      .toBe('dev');
  });

  it('holds at QA once attempts are exhausted', () => {
    expect(deriveStage({
      design: gate('PASS'), implemented: true, verdict: gate('FAIL', 'qa'),
      retry: { attempt: 3, limit: 3 },
    })).toBe('qa');
  });

  // Engineer re-worked after the failure: the notes are newer than the verdict,
  // so it is QA's turn again, regardless of attempts.
  it('sends a ticket re-worked after a failure back to QA', () => {
    const verdict = { ...gate('FAIL', 'qa'), at: '2026-09-02T10:00:00.000Z' };
    expect(deriveStage({
      design: gate('PASS'), implemented: true, implementedAt: '2026-09-02T10:05:00.000Z',
      verdict, retry: { attempt: 1, limit: 3 },
    })).toBe('qa');
  });

  it('does not count notes older than the verdict as re-work', () => {
    const verdict = { ...gate('FAIL', 'qa'), at: '2026-09-02T10:00:00.000Z' };
    expect(deriveStage({
      design: gate('PASS'), implemented: true, implementedAt: '2026-09-02T09:55:00.000Z',
      verdict, retry: { attempt: 1, limit: 3 },
    })).toBe('dev');
  });
```

- [ ] **Step 3: Failing store tests**

Append to `extension/src/store/ticketStore.test.ts`:

```ts
describe('the QA loop', () => {
  const criteria: Criterion[] = [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }];
  const pass = { id: 'AC-1', status: 'verified' as const, evidence: 'export.test.ts:4' };
  const fail = { id: 'AC-1', status: 'failed' as const, evidence: 'export.test.ts:4 threw' };

  async function implemented(): Promise<string> {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria, effort: 'small' });
    await writeImplNotes(root, id, { covers: ['AC-1'], notes: 'built' });
    return id;
  }

  it('stamps impl notes with when they were written', async () => {
    const id = await implemented();
    const rec = await readTicket(root, id);
    expect(rec.implNotes?.written_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('counts an attempt on FAIL and sends the ticket back to Dev', async () => {
    const id = await implemented();
    await writeTestReport(root, id, { verdict: 'FAIL', results: [fail] });
    const rec = await readTicket(root, id);
    expect(rec.ticket.retry.attempt).toBe(1);
    expect(rec.ticket.stage).toBe('dev');
  });

  it('counts an attempt on NOT_VERIFIED too', async () => {
    const id = await implemented();
    await writeTestReport(root, id, { verdict: 'PASS', results: [] });
    const rec = await readTicket(root, id);
    expect(rec.ticket.gates.verdict?.verdict).toBe('NOT_VERIFIED');
    expect(rec.ticket.retry.attempt).toBe(1);
    expect(rec.ticket.stage).toBe('dev');
  });

  it('does not count an attempt on PASS or CONCERNS', async () => {
    const id = await implemented();
    await writeTestReport(root, id, { verdict: 'CONCERNS', results: [pass] });
    const rec = await readTicket(root, id);
    expect(rec.ticket.retry.attempt).toBe(0);
    expect(rec.ticket.stage).toBe('review');
  });

  it('returns to QA once Engineer writes new notes after a failure', async () => {
    const id = await implemented();
    await writeTestReport(root, id, { verdict: 'FAIL', results: [fail] });
    // The clock has to move: written_at must be strictly after the verdict's at.
    await new Promise((r) => setTimeout(r, 5));
    await writeImplNotes(root, id, { covers: ['AC-1'], notes: 'fixed' });
    expect((await readTicket(root, id)).ticket.stage).toBe('qa');
  });

  it('holds at QA when the limit is reached', async () => {
    const id = await implemented();
    for (let i = 0; i < 3; i++) {
      await writeTestReport(root, id, { verdict: 'FAIL', results: [fail] });
      await new Promise((r) => setTimeout(r, 5));
      await writeImplNotes(root, id, { covers: ['AC-1'], notes: `try ${i}` });
    }
    await writeTestReport(root, id, { verdict: 'FAIL', results: [fail] });
    const rec = await readTicket(root, id);
    expect(rec.ticket.retry.attempt).toBe(4);
    expect(rec.ticket.stage).toBe('qa');
  });

  it('resets the attempt count when a person sends the ticket back to BA', async () => {
    const id = await implemented();
    await writeTestReport(root, id, { verdict: 'FAIL', results: [fail] });
    await recallTicket(root, id, 'criteria were wrong');
    expect((await readTicket(root, id)).ticket.retry.attempt).toBe(0);
  });
});
```

Note the exhausted test: the fourth `FAIL` lands with `attempt` already 3, so
the increment makes it 4 and the stage holds. That is the intended semantics —
`attempt` counts failures, and the limit bounds re-runs.

- [ ] **Step 4: Run both files; expect failures**

Run: `npm run test:run -- extension/src/store/stageDecision.test.ts extension/src/store/ticketStore.test.ts`
Expected: the new stage tests fail (CONCERNS → `qa`, FAIL → `qa`); the loop tests fail on `written_at` undefined and `attempt` 0.

- [ ] **Step 5: `deriveStage`**

Replace the body of `extension/src/store/stageDecision.ts` from `export interface StageInputs` to the end with:

```ts
export interface StageInputs {
  design?: GateRecord;
  verdict?: GateRecord;
  /** Whether impl-notes.md exists and names at least one criterion. */
  implemented: boolean;
  /** `written_at` of impl-notes.md, when it has one. */
  implementedAt?: string;
  retry?: { attempt: number; limit: number };
}

/**
 * The pipeline's stage, derived entirely from evidence on disk.
 *
 * Every clause asks what the previous step left behind, so a ticket that loses
 * a gate or a file walks back to the stage that produces it rather than sitting
 * downstream with nothing behind it. Nothing here consults the stage currently
 * recorded on the ticket — that is the point. Stage is derived, never
 * commanded.
 *
 * The QA loop (spec A13) is the last three clauses. A failed verdict sends the
 * ticket to Dev while attempts remain; impl notes newer than that verdict mean
 * Engineer has re-worked, so it is QA's turn again; an exhausted ticket holds
 * at QA where the red retry chip surfaces it. CONCERNS reaches Review: every
 * criterion passed, and the concern is for a person to read there.
 */
export function deriveStage({
  design, verdict, implemented, implementedAt, retry,
}: StageInputs): StageId {
  if (!design || !PASSING.has(design.verdict)) return 'ba';
  if (!implemented) return 'dev';
  if (!verdict) return 'qa';
  if (PASSING.has(verdict.verdict) || verdict.verdict === 'CONCERNS') return 'review';
  if (implementedAt && implementedAt > verdict.at) return 'qa';
  const attempt = retry?.attempt ?? 0;
  const limit = retry?.limit ?? DEFAULT_RETRY_LIMIT;
  return attempt < limit ? 'dev' : 'qa';
}
```

and change the import line to `import type { GateVerdict, StageId } from '../board/types';` plus `import { DEFAULT_RETRY_LIMIT } from '../board/types';`.

- [ ] **Step 6: The store**

In `extension/src/store/ticketStore.ts`:

Replace `isImplemented` with:

```ts
/** What impl-notes.md proves: that it exists and names a criterion, and when it was written. */
async function implEvidence(dir: string): Promise<{ implemented: boolean; implementedAt?: string }> {
  const notes = await readRoleFile<ImplNotesFile>(dir, IMPL_NOTES);
  const implemented = notes !== null && notes !== 'unparseable'
    && Array.isArray(notes.covers) && notes.covers.length > 0;
  const implementedAt =
    implemented && typeof (notes as ImplNotesFile).written_at === 'string'
      ? (notes as ImplNotesFile).written_at
      : undefined;
  return { implemented, implementedAt };
}

async function isImplemented(dir: string): Promise<boolean> {
  return (await implEvidence(dir)).implemented;
}
```

In `reconcile`, replace the `ticket.stage = deriveStage({ … })` call with:

```ts
  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    ...(await implEvidence(dir)),
    retry: ticket.retry,
  });
```

Make the same replacement in `setDesignGate` (it currently passes `implemented: await isImplemented(dir)`).

In `writeImplNotes`, change the `data` construction to stamp the time, and the stage call:

```ts
  const writtenAt = now();
  const data: Record<string, unknown> = {
    ...(existing && existing !== 'unparseable' ? existing : {}),
    covers: input.covers,
    written_at: writtenAt,
  };
  if (input.branch?.trim()) data.branch = input.branch.trim();

  await writeAtomic(
    path.join(dir, IMPL_NOTES),
    serializeFrontmatter(data, input.notes ? `\n${input.notes}\n` : '')
  );

  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    implemented: true,
    implementedAt: writtenAt,
    retry: ticket.retry,
  });
```

In `writeTestReport`, replace the last block (from `ticket.gates.verdict = …` to the stage call) with:

```ts
  ticket.gates.verdict = { verdict, at: now(), by: 'qa' };
  // A failure that Engineer will be asked to fix is an attempt. CONCERNS is not:
  // everything passed. The count is what bounds the loop.
  if (verdict === 'FAIL' || verdict === 'NOT_VERIFIED') {
    const retry = ticket.retry ?? { attempt: 0, limit: 3 };
    ticket.retry = { ...retry, attempt: retry.attempt + 1 };
  }
  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    ...(await implEvidence(dir)),
    retry: ticket.retry,
  });
```

In `recallTicket`, after `ticket.recall_reason = reason.trim();`, add:

```ts
  // A person re-opening the requirements starts the loop over.
  ticket.retry = { ...(ticket.retry ?? { attempt: 0, limit: 3 }), attempt: 0 };
```

- [ ] **Step 7: Run, typecheck, commit**

Run: `npm run test:run && npm run typecheck`
Expected: all pass. (The `writeTestReport` reading `implEvidence` after the notes were written is fine: the notes' `written_at` predates this verdict's `at`.)

```bash
git add extension/src/board/types.ts extension/src/store/ticketSchema.ts extension/src/store/stageDecision.ts extension/src/store/stageDecision.test.ts extension/src/store/ticketStore.ts extension/src/store/ticketStore.test.ts
git commit -m "feat(store): the QA loop, derived from evidence

A FAIL or NOT_VERIFIED verdict counts an attempt and sends the ticket
to Dev; impl notes written after the verdict send it back to QA; an
exhausted ticket holds at QA; CONCERNS reaches Review. Send back to BA
resets the count. Spec A13.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 2: `manualRun`, `nextRun`, `inFlight`, `stalled` — pure

**Files:**
- Modify: `extension/src/board/transitions.ts`
- Modify: `extension/src/board/TicketModal.tsx` (use `manualRun`; drop the inline `nextRole`)
- Test: `extension/src/board/transitions.test.ts`

**Interfaces:**
- Consumes: `RoleId` from `./types`; `TicketRecord`, `RunRecord` from `../store/ticketSchema`.
- Produces:
  ```ts
  export const STALE_RUN_MS = 30 * 60 * 1000;
  export function inFlight(record: TicketRecord, nowMs?: number): boolean;   // a fresh `run` on the ticket
  export function stalled(record: TicketRecord): boolean;                    // last run was this role, ended, ticket unchanged since
  export function manualRun(record: TicketRecord): RoleId | null;            // what a person may start from the modal
  export function nextRun(record: TicketRecord, nowMs?: number): RoleId | null; // what the autopilot may start
  ```

- [ ] **Step 1: Failing tests**

Append to `extension/src/board/transitions.test.ts`:

```ts
import { inFlight, manualRun, nextRun, stalled } from './transitions';
import type { TicketRecord } from '../store/ticketSchema';

function record(over: Partial<TicketRecord['ticket']> = {}, extra: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-001', title: 'Add export', stage: 'dev',
      created: '2026-09-02T09:00:00.000Z', updated: '2026-09-02T09:00:00.000Z',
      gates: { design: { verdict: 'PASS', at: '2026-09-02T09:00:00.000Z', by: 'auto' } },
      retry: { attempt: 0, limit: 3 }, ...over,
    },
    summary: '', implNotes: null, testReport: null,
    requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] },
    ...extra,
  };
}
const NOW = Date.parse('2026-09-02T12:00:00.000Z');

describe('manualRun', () => {
  it('follows the stage alone', () => {
    expect(manualRun(record({ stage: 'intake' }))).toBe('ba');
    expect(manualRun(record({ stage: 'ba' }))).toBe('ba');
    expect(manualRun(record({ stage: 'dev' }))).toBe('engineer');
    expect(manualRun(record({ stage: 'qa' }))).toBe('qa');
    expect(manualRun(record({ stage: 'review' }))).toBeNull();
  });
  it('offers nothing on a malformed ticket', () => {
    expect(manualRun(record({}, { malformed: { file: 'x', reason: 'y' } }))).toBeNull();
  });
});

describe('inFlight', () => {
  it('is true for a fresh run and false for none', () => {
    expect(inFlight(record({ run: { role: 'engineer', started_at: '2026-09-02T11:50:00.000Z' } }), NOW)).toBe(true);
    expect(inFlight(record(), NOW)).toBe(false);
  });
  it('treats a run older than thirty minutes as stale', () => {
    expect(inFlight(record({ run: { role: 'engineer', started_at: '2026-09-02T11:00:00.000Z' } }), NOW)).toBe(false);
  });
});

describe('stalled', () => {
  const ended = { role: 'engineer' as const, started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' };
  it('is true when the last run was this role and the ticket did not change after it ended', () => {
    expect(stalled(record({ updated: '2026-09-02T09:00:00.000Z', runs: [ended] }))).toBe(true);
  });
  it('is false when the ticket changed after the run ended — a person or another role acted', () => {
    expect(stalled(record({ updated: '2026-09-02T09:30:00.000Z', runs: [ended] }))).toBe(false);
  });
  it('is false when the last run was a different role', () => {
    expect(stalled(record({ updated: '2026-09-02T09:00:00.000Z', runs: [{ ...ended, role: 'qa' }] }))).toBe(false);
  });
  it('is false with no runs at all', () => {
    expect(stalled(record())).toBe(false);
  });
});

describe('nextRun', () => {
  it('starts BA on a new ticket', () => {
    expect(nextRun(record({ stage: 'intake', gates: {} }, { requirements: null }), NOW)).toBe('ba');
  });
  it('starts Engineer at Dev and QA at QA', () => {
    expect(nextRun(record({ stage: 'dev' }), NOW)).toBe('engineer');
    expect(nextRun(record({ stage: 'qa' }), NOW)).toBe('qa');
  });
  it('starts nothing at Review', () => {
    expect(nextRun(record({ stage: 'review' }), NOW)).toBeNull();
  });
  it('never pre-empts a person: an open question holds', () => {
    const held = record({ stage: 'ba', gates: {} }, {
      requirements: {
        completeness: 'partial', criteria: [], assumptions: [],
        questions: [{ id: 'Q-1', asked_by: 'ba', asked_at: '', text: '?', answer: null, answered_at: null }],
      },
    });
    expect(nextRun(held, NOW)).toBeNull();
  });
  it('never pre-empts a person: a blocked ticket holds', () => {
    const blocked = record({ stage: 'ba', gates: {} }, {
      requirements: { completeness: 'blocked', reason: 'no intent', criteria: [], questions: [], assumptions: [] },
    });
    expect(nextRun(blocked, NOW)).toBeNull();
  });
  it('re-runs BA on a ticket a person sent back', () => {
    const recalled = record({ stage: 'ba', gates: {}, recall_reason: 'wrong scope' }, {
      requirements: { completeness: 'partial', criteria: [], questions: [], assumptions: [] },
    });
    expect(nextRun(recalled, NOW)).toBe('ba');
  });
  it('starts nothing while a run is in flight', () => {
    expect(nextRun(record({ run: { role: 'engineer', started_at: '2026-09-02T11:55:00.000Z' } }), NOW)).toBeNull();
  });
  it('starts nothing on a stalled ticket', () => {
    const r = record({
      updated: '2026-09-02T09:00:00.000Z',
      runs: [{ role: 'engineer', started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' }],
    });
    expect(nextRun(r, NOW)).toBeNull();
  });
  it('starts nothing once retries are exhausted', () => {
    expect(nextRun(record({ stage: 'qa', retry: { attempt: 3, limit: 3 } }), NOW)).toBeNull();
  });
  it('starts nothing on a malformed ticket', () => {
    expect(nextRun(record({}, { malformed: { file: 'x', reason: 'y' } }), NOW)).toBeNull();
  });
});
```

Move the two new `import` lines to the top of the file with the existing imports.

- [ ] **Step 2: Run; expect import failures**

Run: `npm run test:run -- extension/src/board/transitions.test.ts`
Expected: FAIL — `manualRun` is not exported.

- [ ] **Step 3: Implement**

Append to `extension/src/board/transitions.ts` (and add `import type { RoleId } from './types';` and `import type { TicketRecord } from '../store/ticketSchema';` plus `DEFAULT_RETRY_LIMIT` to the existing `./types` import):

```ts
/** A `run` this old with no `finish_run` is a session that died. Shown as stalled, not running. */
export const STALE_RUN_MS = 30 * 60 * 1000;

/** Whether the store says a session is on this ticket right now. */
export function inFlight(record: TicketRecord, nowMs: number = Date.now()): boolean {
  const run = record.ticket.run;
  if (!run) return false;
  const started = Date.parse(run.started_at);
  return Number.isFinite(started) && nowMs - started < STALE_RUN_MS;
}

/** The role a person may start by hand from the modal. Follows the stage alone. */
export function manualRun(record: TicketRecord): RoleId | null {
  if (record.malformed) return null;
  switch (record.ticket.stage) {
    case 'intake':
    case 'ba':
      return 'ba';
    case 'dev':
      return 'engineer';
    case 'qa':
      return 'qa';
    default:
      return null;
  }
}

/**
 * The spin guard. The role due next already ran, that run ended, and the
 * ticket has not changed since — the session left no evidence (crashed,
 * refused, or was denied its tools). Restarting it would produce the same
 * nothing. Bookkeeping writes never bump `updated`, so this only clears when
 * a person acts or another role writes.
 */
export function stalled(record: TicketRecord): boolean {
  const role = manualRun(record);
  if (!role) return false;
  const runs = record.ticket.runs ?? [];
  const last = runs[runs.length - 1];
  if (!last || last.role !== role || !last.ended_at) return false;
  return record.ticket.updated <= last.ended_at;
}

/**
 * What the autopilot may start on its own. Never pre-empts a person: a ticket
 * held at BA by a question, a partial, or a block waits for them. A ticket a
 * person sent back is the one case where BA re-runs on existing requirements.
 */
export function nextRun(record: TicketRecord, nowMs: number = Date.now()): RoleId | null {
  const role = manualRun(record);
  if (!role) return null;
  if (inFlight(record, nowMs) || stalled(record)) return null;

  const retry = record.ticket.retry ?? { attempt: 0, limit: DEFAULT_RETRY_LIMIT };
  if (retry.attempt > 0 && retry.attempt >= retry.limit) return null;

  const requirements = record.requirements;
  if (role === 'ba' && requirements !== null) {
    if (requirements.completeness === 'blocked') return null;
    const open = (requirements.questions ?? []).some((q) => q.answer === null || q.answer === undefined);
    if (open) return null;
  }
  return role;
}
```

- [ ] **Step 4: The modal uses `manualRun`**

In `extension/src/board/TicketModal.tsx`, import `manualRun` from `./transitions`, delete the inline `const nextRole: RoleId | null = malformed ? null : …` expression, and replace it with:

```ts
  const nextRole = manualRun(record);
```

(The variable name stays so the rest of the component is untouched.)

- [ ] **Step 5: Run, typecheck, commit**

Run: `npm run test:run -- extension/src/board/transitions.test.ts extension/src/board/TicketModal.test.tsx && npm run typecheck`
Expected: all pass.

```bash
git add extension/src/board/transitions.ts extension/src/board/transitions.test.ts extension/src/board/TicketModal.tsx
git commit -m "feat(board): nextRun — what the autopilot may start, and why it may not

manualRun follows the stage; nextRun refuses a ticket waiting on a
person, one in flight, one stalled, or one out of retries.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 3: `prepare_run` and `finish_run`

**Files:**
- Modify: `extension/src/store/ticketStore.ts` — `writeTicketFile`, new `prepareRun`, `finishRun`
- Modify: `extension/src/backend.ts` — two descriptors, two handlers, `WITHHELD_FROM_AGENTS`
- Modify: `extension/claude-plugin/hooks/guard-store.sh` — the withheld `case`
- Test: `extension/src/store/ticketStore.test.ts`, `extension/src/backend.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export async function prepareRun(root: string, id: string, role: RoleId): Promise<{ cwd: string }>;
  export async function finishRun(root: string, id: string, sessionId?: string): Promise<void>;
  // backend tools: prepare_run { id, role } → { cwd }; finish_run { id, session_id? } → { ok: true }
  // WITHHELD_FROM_AGENTS = [...four, 'prepare_run', 'finish_run']
  ```
  `cwd` is the workspace in 8a; 8b returns the worktree for Engineer and QA.

- [ ] **Step 1: Failing store tests**

Append to `extension/src/store/ticketStore.test.ts`:

```ts
describe('prepareRun and finishRun', () => {
  it('records the run in flight without touching updated', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    const before = (await readTicket(root, id)).ticket.updated;
    const { cwd } = await prepareRun(root, id, 'ba');
    const rec = await readTicket(root, id);
    expect(cwd).toBe(root);
    expect(rec.ticket.run).toMatchObject({ role: 'ba' });
    expect(rec.ticket.run?.started_at).toMatch(/^\d{4}-/);
    expect(rec.ticket.updated).toBe(before);
  });

  it('moves the run into history on finish, with the session id, without touching updated', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    const before = (await readTicket(root, id)).ticket.updated;
    await prepareRun(root, id, 'engineer');
    await finishRun(root, id, 'sess-9');
    const rec = await readTicket(root, id);
    expect(rec.ticket.run).toBeUndefined();
    expect(rec.ticket.runs).toHaveLength(1);
    expect(rec.ticket.runs?.[0]).toMatchObject({ role: 'engineer', session_id: 'sess-9' });
    expect(rec.ticket.runs?.[0].ended_at).toMatch(/^\d{4}-/);
    expect(rec.ticket.updated).toBe(before);
  });

  it('finishes cleanly when nothing was in flight', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await expect(finishRun(root, id)).resolves.toBeUndefined();
    expect((await readTicket(root, id)).ticket.runs ?? []).toHaveLength(0);
  });

  it('keeps only the last twenty runs', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    for (let i = 0; i < 22; i++) {
      await prepareRun(root, id, 'qa');
      await finishRun(root, id, `s${i}`);
    }
    const runs = (await readTicket(root, id)).ticket.runs ?? [];
    expect(runs).toHaveLength(20);
    expect(runs[19].session_id).toBe('s21');
  });

  it('rejects a role it does not know', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await expect(prepareRun(root, id, 'tester' as never)).rejects.toThrow(/role/);
  });
});
```

Add `prepareRun, finishRun` to the import from `./ticketStore` at the top of that file.

- [ ] **Step 2: Failing backend tests**

In `extension/src/backend.test.ts`, change the withheld assertion to:

```ts
  it('withholds the four human decisions and the two run bookkeeping tools', () => {
    expect([...WITHHELD_FROM_AGENTS]).toEqual([
      'answer_question', 'set_design_gate', 'recall_ticket', 'advance_stage',
      'prepare_run', 'finish_run',
    ]);
  });
```

and add at the end of the file:

```ts
describe('run bookkeeping tools', () => {
  it('prepare_run answers where the role works and finish_run closes it', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'Fix readme', summary: '' });
    const prepared = await mod.methods.prepare_run({ id, role: 'engineer' });
    expect(prepared).toEqual({ cwd: root });
    expect((await mod.methods.get_ticket({ id })).ticket.run?.role).toBe('engineer');
    await mod.methods.finish_run({ id, session_id: 'sess-1' });
    const rec = await mod.methods.get_ticket({ id });
    expect(rec.ticket.run).toBeUndefined();
    expect(rec.ticket.runs?.[0].session_id).toBe('sess-1');
    await rm(root, { recursive: true, force: true });
  });

  it('prepare_run requires a role', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'x', summary: '' });
    await expect(mod.methods.prepare_run({ id })).rejects.toThrow(/role/);
    await rm(root, { recursive: true, force: true });
  });
});
```

`claudePlugin.test.ts` needs no change: it iterates `WITHHELD_FROM_AGENTS` and will now demand the guard names both new tools and that no allowlist grants them.

- [ ] **Step 3: Run; expect failures**

Run: `npm run test:run -- extension/src/store/ticketStore.test.ts extension/src/backend.test.ts extension/src/claudePlugin.test.ts`
Expected: store tests fail on missing exports; backend fails on the withheld list; `claudePlugin` fails on the guard not naming `prepare_run`.

- [ ] **Step 4: The store**

In `extension/src/store/ticketStore.ts`, replace `writeTicketFile` with:

```ts
async function writeTicketFile(
  root: string, id: string, data: TicketFile, body: string,
  opts: { touch?: boolean } = {}
): Promise<void> {
  // Bookkeeping writes (run / runs) leave `updated` alone: the autopilot's spin
  // guard compares it with a run's `ended_at`, and a write that bumped it on
  // finish would make every stalled ticket look freshly changed.
  if (opts.touch !== false) data.updated = now();
  await writeAtomic(path.join(ticketDir(root, id), TICKET), serializeFrontmatter(data, body));
}
```

Add after `recallTicket`:

```ts
const ROLES: ReadonlySet<string> = new Set(['ba', 'engineer', 'qa']);
const RUN_HISTORY = 20;

/**
 * Record that a role's session is starting and say where it works. In Plan 8a
 * that is always the workspace; Plan 8b answers with the ticket's worktree for
 * Engineer and QA. Withheld from agents: an agent that could mark itself
 * running could also hide itself.
 */
export async function prepareRun(root: string, id: string, role: RoleId): Promise<{ cwd: string }> {
  if (!ROLES.has(role)) throw new Error(`Unknown role: ${String(role)}`);
  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );
  ticket.run = { role, started_at: now() };
  await writeTicketFile(root, id, ticket, body, { touch: false });
  return { cwd: root };
}

/** Close the run in flight, keeping it in `runs` with the session that ran it. */
export async function finishRun(root: string, id: string, sessionId?: string): Promise<void> {
  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );
  const run = ticket.run;
  if (!run) return;
  const closed: RunRecord = { ...run, ended_at: now() };
  if (sessionId) closed.session_id = sessionId;
  ticket.runs = [...(ticket.runs ?? []), closed].slice(-RUN_HISTORY);
  delete ticket.run;
  await writeTicketFile(root, id, ticket, body, { touch: false });
}
```

Add `RunRecord` to the type import from `./ticketSchema` and `import type { RoleId } from '../board/types';` (extend the existing `../board/types` import).

- [ ] **Step 5: The backend and the guard**

In `extension/src/backend.ts`:

- import `prepareRun, finishRun` from `./store/ticketStore` and `type RoleId` from `./board/types`;
- add two descriptors to `TOOL_DESCRIPTORS` after `advance_stage`:

```ts
  { name: 'prepare_run', description: 'Record that a role is starting on a ticket and return where it works. Bookkeeping for the board, not for agents.', inputSchema: obj({ id: str('Ticket id'), role: str('ba | engineer | qa') }, ['id', 'role']) },
  { name: 'finish_run', description: 'Record that the run in flight on a ticket has ended.', inputSchema: obj({ id: str('Ticket id'), session_id: str('The session that ran it') }, ['id']) },
```

- extend `WITHHELD_FROM_AGENTS` with `'prepare_run', 'finish_run'` (after `'advance_stage'`);
- add two handlers after `advance_stage`:

```ts
      prepare_run: async (p: { id?: string; role?: string }) => {
        if (!p?.id) throw new Error('id is required');
        if (!p.role) throw new Error('role is required');
        return await prepareRun(workspacePath, p.id, p.role as RoleId);
      },

      finish_run: async (p: { id?: string; session_id?: string }) => {
        if (!p?.id) throw new Error('id is required');
        await finishRun(workspacePath, p.id, p.session_id);
        return { ok: true };
      },
```

In `extension/claude-plugin/hooks/guard-store.sh`, change the withheld `case` pattern from

```
  *answer_question|*set_design_gate|*recall_ticket|*advance_stage)
```

to

```
  *answer_question|*set_design_gate|*recall_ticket|*advance_stage|*prepare_run|*finish_run)
```

and extend its reason sentence with: `Marking a run as started or finished is the board's bookkeeping, not an agent's.`

- [ ] **Step 6: Run, typecheck, commit**

Run: `npm run test:run && npm run typecheck`
Expected: all pass.

```bash
git add extension/src/store/ticketStore.ts extension/src/store/ticketStore.test.ts extension/src/backend.ts extension/src/backend.test.ts extension/claude-plugin/hooks/guard-store.sh
git commit -m "feat(store): prepare_run and finish_run — a durable record of what is in flight

Written without bumping updated so the spin guard can tell a stalled
run from a changed ticket. Withheld from agents and denied by the guard.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 4: The runner brackets every session

**Files:**
- Modify: `extension/src/board/foremanClient.ts`
- Modify: `extension/src/board/agentSession.ts`
- Modify: `extension/src/board/IntakeDialog.tsx`, `extension/src/board/TicketModal.tsx` (pass `onSettled`)
- Test: `extension/src/board/agentSession.test.ts`

**Interfaces:**
- Consumes: `prepare_run` / `finish_run` tools from Task 3.
- Produces:
  ```ts
  // foremanClient.ts
  export async function prepareRun(id: string, role: RoleId): Promise<{ cwd: string }>;
  export async function finishRun(id: string, sessionId?: string): Promise<void>;
  // agentSession.ts
  export type { RoleId } from './types';
  export interface RunOptions { attempt?: number; limit?: number; onSettled?: () => void }
  export async function runRole(role: RoleId, ticketId: string, opts?: RunOptions): Promise<string>;
  export function startRole(role: RoleId, ticketId: string, onError: (m: string) => void, opts?: RunOptions): boolean;
  export function anyRoleRunning(): boolean;
  export function roleRunningFor(ticketId: string): RoleId | null;
  ```
  `onSettled` fires after the run ends however it ends — it is how a finished session reloads the board and continues the chain.

- [ ] **Step 1: Failing tests**

Append to `extension/src/board/agentSession.test.ts`:

```ts
describe('run bookkeeping around a session', () => {
  function withStore() {
    const calls: Array<[string, Record<string, unknown>]> = [];
    const callBackendTool = vi.fn(async (name: string, args: Record<string, unknown> = {}) => {
      calls.push([name, args]);
      return name.endsWith('prepare_run') ? { cwd: '/ws' } : { ok: true };
    });
    const sendPrompt = vi.fn(async (_o: PromptOptions) => ({ sessionId: 'sess-7', response: '' }));
    setForemanServices({ ai: { callBackendTool, sendPrompt } });
    return { calls, sendPrompt };
  }

  it('records the run before the session and closes it with the session id after', async () => {
    const { calls, sendPrompt } = withStore();
    await runRole('engineer', 'FM-001');
    expect(calls[0]).toEqual(['foreman.prepare_run', { id: 'FM-001', role: 'engineer' }]);
    expect(sendPrompt).toHaveBeenCalledTimes(1);
    expect(calls[1]).toEqual(['foreman.finish_run', { id: 'FM-001', session_id: 'sess-7' }]);
  });

  it('closes the run even when the session throws', async () => {
    const calls: string[] = [];
    setForemanServices({
      ai: {
        callBackendTool: async (name: string) => { calls.push(name); return {}; },
        sendPrompt: async (_o: PromptOptions) => { throw new Error('no session'); },
      },
    });
    await expect(runRole('qa', 'FM-002')).rejects.toThrow('no session');
    expect(calls).toEqual(['foreman.prepare_run', 'foreman.finish_run']);
  });

  it('names the failure in the prompt when Engineer is re-run after a FAIL', async () => {
    const { sendPrompt } = withStore();
    await runRole('engineer', 'FM-003', { attempt: 1, limit: 3 });
    const { prompt } = sendPrompt.mock.calls[0][0];
    expect(prompt).toContain('QA failed Foreman ticket FM-003 on attempt 1 of 3');
    expect(prompt).toContain('foreman:engineer');
  });

  it('calls onSettled after the run ends, on success and on failure', async () => {
    const { sendPrompt } = withStore();
    const settled = vi.fn();
    startRole('ba', 'FM-020', () => {}, { onSettled: settled });
    await vi.waitFor(() => expect(settled).toHaveBeenCalledTimes(1));
    expect(sendPrompt).toHaveBeenCalledTimes(1);

    setForemanServices({
      ai: {
        callBackendTool: async () => ({}),
        sendPrompt: async (_o: PromptOptions) => { throw new Error('boom'); },
      },
    });
    const settledAgain = vi.fn();
    startRole('ba', 'FM-021', () => {}, { onSettled: settledAgain });
    await vi.waitFor(() => expect(settledAgain).toHaveBeenCalledTimes(1));
  });

  it('reports which role is running for a ticket', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => { release = r; });
    setForemanServices({
      ai: {
        callBackendTool: async () => ({}),
        sendPrompt: async (_o: PromptOptions) => { await gate; return { sessionId: 's', response: '' }; },
      },
    });
    expect(anyRoleRunning()).toBe(false);
    startRole('qa', 'FM-030', () => {});
    expect(roleRunningFor('FM-030')).toBe('qa');
    expect(roleRunningFor('FM-031')).toBeNull();
    expect(anyRoleRunning()).toBe(true);
    release!();
    await vi.waitFor(() => expect(anyRoleRunning()).toBe(false));
  });
});
```

Add `anyRoleRunning, roleRunningFor` to the import from `./agentSession`.

- [ ] **Step 2: Run; expect failures**

Run: `npm run test:run -- extension/src/board/agentSession.test.ts`
Expected: FAIL — `anyRoleRunning` not exported; the bookkeeping test sees no `prepare_run` call.

- [ ] **Step 3: The client**

Append to `extension/src/board/foremanClient.ts` (and add `import type { RoleId } from './types';`):

```ts
export async function prepareRun(id: string, role: RoleId): Promise<{ cwd: string }> {
  const res = await call<{ cwd?: string }>('prepare_run', { id, role });
  return { cwd: typeof res?.cwd === 'string' ? res.cwd : '' };
}

export async function finishRun(id: string, sessionId?: string): Promise<void> {
  await call('finish_run', { id, ...(sessionId ? { session_id: sessionId } : {}) });
}
```

- [ ] **Step 4: The runner**

In `extension/src/board/agentSession.ts`:

Replace `export type RoleId = 'ba' | 'engineer' | 'qa';` with:

```ts
import type { RoleId } from './types';
import { prepareRun, finishRun } from './foremanClient';
export type { RoleId };

export interface RunOptions {
  /** Set when Engineer is re-run after a failed verdict; names the failure in the prompt. */
  attempt?: number;
  limit?: number;
  /** Fires after the run ends however it ends. How a finished session reloads the board. */
  onSettled?: () => void;
}

/** The sentence that summons a role. The re-run form names the failure so Engineer reads the report first. */
function promptFor(role: RoleId, ticketId: string, opts: RunOptions): string {
  const { agent, verb } = ROLES[role];
  if (role === 'engineer' && opts.attempt && opts.attempt > 0) {
    const limit = opts.limit ?? 3;
    return `QA failed Foreman ticket ${ticketId} on attempt ${opts.attempt} of ${limit}. Use the ${agent} subagent to fix it.`;
  }
  return `Use the ${agent} subagent to ${verb} Foreman ticket ${ticketId}.`;
}
```

Replace `runRole` with:

```ts
export async function runRole(role: RoleId, ticketId: string, opts: RunOptions = {}): Promise<string> {
  const ai = getForemanServices()?.ai;
  if (!ai?.sendPrompt) throw new ForemanBackendUnavailable();

  // The store's record of the run in flight. If this throws the store is down
  // and the session could not work either, so the throw is the right outcome.
  await prepareRun(ticketId, role);

  let sessionId: string | undefined;
  try {
    ({ sessionId } = await ai.sendPrompt({
      prompt: promptFor(role, ticketId, opts),
      sessionName: `${ROLES[role].label} · ${ticketId}`,
      provider: PROVIDER,
    }));
    return sessionId;
  } finally {
    // Closing the record must not mask the session's own failure.
    await finishRun(ticketId, sessionId).catch(() => undefined);
  }
}
```

Replace `startRole` and add the two queries:

```ts
export function startRole(
  role: RoleId,
  ticketId: string,
  onError: (message: string) => void,
  opts: RunOptions = {}
): boolean {
  const k = key(role, ticketId);
  if (inFlight.has(k)) return false;
  inFlight.add(k);
  void runRole(role, ticketId, opts)
    .catch((err) => onError((err as Error).message))
    .finally(() => {
      inFlight.delete(k);
      opts.onSettled?.();
    });
  return true;
}

/** Whether any role is running on any ticket. The board polls faster while this is true. */
export function anyRoleRunning(): boolean {
  return inFlight.size > 0;
}

/** The role running on this ticket, if one is. */
export function roleRunningFor(ticketId: string): RoleId | null {
  for (const k of inFlight) {
    const [role, id] = k.split(':') as [RoleId, string];
    if (id === ticketId) return role;
  }
  return null;
}
```

Keep `runBA` / `isBARunning` / `startBA` as they are, but `startBA` gains a pass-through: `(ticketId, onError, opts?: RunOptions) => startRole('ba', ticketId, onError, opts)`.

- [ ] **Step 5: Callers continue the chain**

In `extension/src/board/IntakeDialog.tsx`, change the `startBA(...)` call to:

```ts
      startBA(newId, (message) => setError(`BA did not start: ${message}`), { onSettled: onCreated });
```

In `extension/src/board/TicketModal.tsx`, change the `startRole(...)` call in the `Run X` button to:

```ts
              const started = startRole(nextRole, ticket.id, (message) => {
                setRunError(message);
                setRunning(null);
              }, {
                attempt: retry.attempt,
                limit: retry.limit,
                onSettled: () => { setRunning(null); onChanged(); },
              });
```

- [ ] **Step 6: Run, typecheck, commit**

Run: `npm run test:run && npm run typecheck`
Expected: all pass. (`TicketModal.test.tsx`'s `call` mock returns a record for every tool, including `prepare_run`; the client tolerates that.)

```bash
git add extension/src/board/foremanClient.ts extension/src/board/agentSession.ts extension/src/board/agentSession.test.ts extension/src/board/IntakeDialog.tsx extension/src/board/TicketModal.tsx
git commit -m "feat(board): every session is bracketed by prepare_run and finish_run

The re-run prompt names the failed attempt. onSettled reloads the
board when a session ends, which is what continues the chain.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 5: The autopilot

**Files:**
- Create: `extension/src/board/autopilot.ts`, `extension/src/board/autopilot.test.ts`
- Create: `extension/src/board/useAutopilot.ts`, `extension/src/board/useAutopilot.test.ts`
- Modify: `extension/src/board/Masthead.tsx`, `extension/src/board/BoardPanel.tsx`, `extension/src/index.tsx`
- Modify: `extension/src/styles/board.css`

**Interfaces:**
- Consumes: `nextRun` (Task 2); `startRole`, `RunOptions` (Task 4); `ForemanHost.storage` (`get` is synchronous, `set` returns a promise — `host.d.ts`).
- Produces:
  ```ts
  // autopilot.ts — pure
  export const AUTO_KEY = 'foreman.autopilot';
  export interface Started { id: string; role: RoleId }
  export function tick(records: TicketRecord[], start: (role: RoleId, id: string, opts: RunOptions) => boolean, nowMs?: number): Started[];
  export function readAuto(storage: ForemanStorage): boolean;      // default true
  export function writeAuto(storage: ForemanStorage, on: boolean): Promise<void>;
  // useAutopilot.ts
  export function useAutopilot(host: ForemanHost, tickets: TicketRecord[], reload: () => void): { auto: boolean; setAuto: (on: boolean) => void };
  ```

- [ ] **Step 1: Failing tests for `tick`**

Create `extension/src/board/autopilot.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';
import { tick, readAuto, writeAuto, AUTO_KEY } from './autopilot';
import type { TicketRecord } from '../store/ticketSchema';
import type { ForemanStorage } from '../host';

function record(id: string, over: Partial<TicketRecord['ticket']> = {}, extra: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id, title: id, stage: 'dev',
      created: '2026-09-02T09:00:00.000Z', updated: '2026-09-02T09:00:00.000Z',
      gates: { design: { verdict: 'PASS', at: '2026-09-02T09:00:00.000Z', by: 'auto' } },
      retry: { attempt: 0, limit: 3 }, ...over,
    },
    summary: '', implNotes: null, testReport: null,
    requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] },
    ...extra,
  };
}
const NOW = Date.parse('2026-09-02T12:00:00.000Z');

describe('tick', () => {
  it('starts the next role on every eligible ticket, once each', () => {
    const start = vi.fn(() => true);
    const started = tick([record('FM-001'), record('FM-002', { stage: 'qa' })], start, NOW);
    expect(started).toEqual([{ id: 'FM-001', role: 'engineer' }, { id: 'FM-002', role: 'qa' }]);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('passes the retry count so a re-run names the failure', () => {
    const start = vi.fn(() => true);
    tick([record('FM-003', { retry: { attempt: 1, limit: 3 } })], start, NOW);
    expect(start.mock.calls[0][2]).toMatchObject({ attempt: 1, limit: 3 });
  });

  it('starts nothing on a ticket waiting on a person', () => {
    const start = vi.fn(() => true);
    const held = record('FM-004', { stage: 'ba', gates: {} }, {
      requirements: {
        completeness: 'partial', criteria: [], assumptions: [],
        questions: [{ id: 'Q-1', asked_by: 'ba', asked_at: '', text: '?', answer: null, answered_at: null }],
      },
    });
    expect(tick([held], start, NOW)).toEqual([]);
    expect(start).not.toHaveBeenCalled();
  });

  it('starts nothing on a ticket in flight or stalled', () => {
    const start = vi.fn(() => true);
    const running = record('FM-005', { run: { role: 'engineer', started_at: '2026-09-02T11:59:00.000Z' } });
    const stalledOne = record('FM-006', {
      runs: [{ role: 'engineer', started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' }],
    });
    expect(tick([running, stalledOne], start, NOW)).toEqual([]);
  });

  it('reports only what actually started — a refused start is not a start', () => {
    const start = vi.fn((_r: unknown, id: string) => id !== 'FM-001');
    expect(tick([record('FM-001'), record('FM-002')], start, NOW)).toEqual([{ id: 'FM-002', role: 'engineer' }]);
  });
});

describe('the Auto setting', () => {
  function storage(initial: Record<string, unknown> = {}): ForemanStorage & { data: Record<string, unknown> } {
    const data = { ...initial };
    return {
      data,
      get: <T,>(key: string) => data[key] as T | undefined,
      set: async <T,>(key: string, value: T) => { data[key] = value; },
    };
  }

  it('defaults to on — the default is unattended', () => {
    expect(readAuto(storage())).toBe(true);
  });

  it('reads an explicit off', () => {
    expect(readAuto(storage({ [AUTO_KEY]: false }))).toBe(false);
  });

  it('writes the choice under its key', async () => {
    const s = storage();
    await writeAuto(s, false);
    expect(s.data[AUTO_KEY]).toBe(false);
  });
});
```

- [ ] **Step 2: Implement `autopilot.ts`**

```ts
import { nextRun } from './transitions';
import type { RoleId } from './types';
import type { RunOptions } from './agentSession';
import type { TicketRecord } from '../store/ticketSchema';
import type { ForemanStorage } from '../host';

/**
 * The autopilot: after every board load, start whatever `nextRun` allows.
 *
 * It is a pure walk. Everything that makes it safe — never pre-empting a
 * person, never restarting a role that left no evidence, never doubling a
 * run — is decided in `nextRun` and in `startRole`'s in-flight guard, both
 * tested on their own. This function only asks and reports.
 */

export const AUTO_KEY = 'foreman.autopilot';

export interface Started {
  id: string;
  role: RoleId;
}

export function tick(
  records: TicketRecord[],
  start: (role: RoleId, id: string, opts: RunOptions) => boolean,
  nowMs: number = Date.now()
): Started[] {
  const started: Started[] = [];
  for (const record of records) {
    const role = nextRun(record, nowMs);
    if (!role) continue;
    const retry = record.ticket.retry ?? { attempt: 0, limit: 3 };
    if (start(role, record.ticket.id, { attempt: retry.attempt, limit: retry.limit })) {
      started.push({ id: record.ticket.id, role });
    }
  }
  return started;
}

/** On unless a person turned it off. A11: the default is unattended. */
export function readAuto(storage: ForemanStorage): boolean {
  return storage.get<boolean>(AUTO_KEY) !== false;
}

export function writeAuto(storage: ForemanStorage, on: boolean): Promise<void> {
  return storage.set(AUTO_KEY, on);
}
```

Run: `npm run test:run -- extension/src/board/autopilot.test.ts` — expected: all pass.

- [ ] **Step 3: Failing hook test**

Create `extension/src/board/useAutopilot.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useAutopilot } from './useAutopilot';
import { setForemanServices } from './foremanClient';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../store/ticketSchema';

beforeEach(() => setForemanServices(null));

function host(initial: Record<string, unknown> = {}): ForemanHost {
  const data = { ...initial };
  return {
    workspacePath: '/tmp/project',
    storage: {
      get: <T,>(key: string) => data[key] as T | undefined,
      set: async <T,>(key: string, value: T) => { data[key] = value; },
    },
  } as unknown as ForemanHost;
}

function dev(id: string): TicketRecord {
  return {
    ticket: {
      id, title: id, stage: 'dev', created: '', updated: '2026-09-02T09:00:00.000Z',
      gates: { design: { verdict: 'PASS', at: '', by: 'auto' } }, retry: { attempt: 0, limit: 3 },
    },
    summary: '', implNotes: null, testReport: null,
    requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] },
  };
}

function withAI() {
  const sendPrompt = vi.fn(async () => ({ sessionId: 's', response: '' }));
  setForemanServices({ ai: { callBackendTool: async () => ({}), sendPrompt } });
  return sendPrompt;
}

describe('useAutopilot', () => {
  it('starts the next role when tickets load', async () => {
    const sendPrompt = withAI();
    renderHook(() => useAutopilot(host(), [dev('FM-101')], () => {}));
    await vi.waitFor(() => expect(sendPrompt).toHaveBeenCalledTimes(1));
    expect(sendPrompt.mock.calls[0][0].prompt).toContain('foreman:engineer');
  });

  it('starts nothing when Auto is off', async () => {
    const sendPrompt = withAI();
    renderHook(() => useAutopilot(host({ 'foreman.autopilot': false }), [dev('FM-102')], () => {}));
    await new Promise((r) => setTimeout(r, 20));
    expect(sendPrompt).not.toHaveBeenCalled();
  });

  it('reloads the board when a run settles', async () => {
    withAI();
    const reload = vi.fn();
    renderHook(() => useAutopilot(host(), [dev('FM-103')], reload));
    await vi.waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it('exposes and persists the toggle', async () => {
    withAI();
    const h = host();
    const { result } = renderHook(() => useAutopilot(h, [], () => {}));
    expect(result.current.auto).toBe(true);
    await act(async () => { result.current.setAuto(false); });
    expect(result.current.auto).toBe(false);
    expect(h.storage.get<boolean>('foreman.autopilot')).toBe(false);
  });
});
```

- [ ] **Step 4: Implement `useAutopilot.ts`**

```ts
import { useCallback, useEffect, useRef, useState } from 'react';
import { tick, readAuto, writeAuto } from './autopilot';
import { startRole } from './agentSession';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../store/ticketSchema';

/**
 * Ticks the autopilot after every load of the board, and owns the Auto toggle.
 *
 * Lives in the panel because only the panel can reach `sendPrompt`. While the
 * panel is mounted a finished session reloads the board, the reload ticks,
 * and the tick starts the next role. When the panel is not mounted the chain
 * pauses at the next role and resumes on the next mount.
 */
export function useAutopilot(
  host: ForemanHost,
  tickets: TicketRecord[],
  reload: () => void
): { auto: boolean; setAuto: (on: boolean) => void } {
  const [auto, setAutoState] = useState(() => readAuto(host.storage));

  const reloadRef = useRef(reload);
  reloadRef.current = reload;

  useEffect(() => {
    if (!auto) return;
    tick(tickets, (role, id, opts) =>
      startRole(role, id, () => reloadRef.current(), { ...opts, onSettled: () => reloadRef.current() })
    );
  }, [auto, tickets]);

  const setAuto = useCallback(
    (on: boolean) => {
      setAutoState(on);
      void writeAuto(host.storage, on);
    },
    [host]
  );

  return { auto, setAuto };
}
```

A failed spawn reloads the board too, so the error the store recorded (if any) is shown; the modal's own `Run X` still surfaces spawn errors as text.

- [ ] **Step 5: Wire the toggle**

`extension/src/board/Masthead.tsx` — add two props and a button before `New ticket`:

```tsx
export function Masthead({
  workspaceName, open, blocked, auto, onToggleAuto, onNewTicket,
}: {
  workspaceName: string;
  open: number;
  blocked: number;
  auto: boolean;
  onToggleAuto: (on: boolean) => void;
  onNewTicket: () => void;
}) {
  return (
    <header className="foreman-masthead">
      <span className="foreman-masthead__mark">Foreman</span>
      <span className="foreman-masthead__project">{workspaceName}</span>
      <span className="foreman-masthead__tally">
        {open} open · {blocked} at a gate
      </span>
      <button
        type="button"
        className="foreman-button foreman-masthead__auto"
        aria-pressed={auto}
        title={auto ? 'Foreman runs each stage on its own. Click to pause.' : 'Paused. Click to let Foreman run each stage on its own.'}
        onClick={() => onToggleAuto(!auto)}
      >
        {auto ? 'Auto' : 'Paused'}
      </button>
      <button type="button" className="foreman-button" onClick={onNewTicket}>
        New ticket
      </button>
    </header>
  );
}
```

`extension/src/board/BoardPanel.tsx` — add `auto: boolean; onToggleAuto: (on: boolean) => void;` to the props (with a default of `auto = true, onToggleAuto = () => {}` in the destructuring so existing tests need no change) and pass them to `Masthead`.

`extension/src/index.tsx` — `ForemanBoard` becomes:

```tsx
function ForemanBoard({ host }: ForemanPanelProps) {
  const { tickets, error, reload } = useTickets(host);
  const { auto, setAuto } = useAutopilot(host, tickets, reload);
  return (
    <BoardPanel host={host} tickets={tickets} error={error} onRetry={reload} auto={auto} onToggleAuto={setAuto} />
  );
}
```

with `import { useAutopilot } from './board/useAutopilot';`.

`extension/src/styles/board.css` — after the `.foreman-masthead__tally` rule:

```css
.foreman-masthead__auto[aria-pressed='true'] {
  color: var(--nim-primary);
  border-color: var(--nim-primary);
}
```

- [ ] **Step 6: Run, typecheck, commit**

Run: `npm run test:run && npm run typecheck`
Expected: all pass.

```bash
git add extension/src/board/autopilot.ts extension/src/board/autopilot.test.ts extension/src/board/useAutopilot.ts extension/src/board/useAutopilot.test.ts extension/src/board/Masthead.tsx extension/src/board/BoardPanel.tsx extension/src/index.tsx extension/src/styles/board.css
git commit -m "feat(board): the autopilot — roles chain after every board load

On by default, paused from the masthead. Starts only what nextRun
allows, so it cannot pre-empt a person or spin on a dead session.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 6: The board refreshes itself

**Files:**
- Modify: `extension/src/board/useTickets.ts`
- Modify: `extension/src/board/useTicketDetail.ts`
- Test: `extension/src/board/useTickets.test.ts`, `extension/src/board/useTicketDetail.test.ts`

**Interfaces:**
- Consumes: `inFlight` (Task 2); `anyRoleRunning`, `roleRunningFor` (Task 4).
- Produces: `export const BUSY_MS = 3000; export const IDLE_MS = 15000; export function pollInterval(records: TicketRecord[], nowMs?: number): number;` in `useTickets.ts`.

- [ ] **Step 1: Failing tests**

Append to `extension/src/board/useTickets.test.ts`:

```ts
import { pollInterval, BUSY_MS, IDLE_MS } from './useTickets';

const running = (id: string) => ({
  ...rec(id),
  ticket: { ...rec(id).ticket, run: { role: 'engineer', started_at: new Date().toISOString() } },
});

describe('polling', () => {
  it('polls fast while a ticket is in flight and slowly otherwise', () => {
    expect(pollInterval([rec('FM-001') as never])).toBe(IDLE_MS);
    expect(pollInterval([running('FM-001') as never])).toBe(BUSY_MS);
  });

  it('re-reads the store on its own', async () => {
    vi.useFakeTimers();
    try {
      const call = withBackend(async () => ({ tickets: [running('FM-001')] }));
      renderHook(() => useTickets(host));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(call).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(BUSY_MS); });
      expect(call).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-reads when the window regains focus', async () => {
    const call = withBackend(async () => ({ tickets: [] }));
    renderHook(() => useTickets(host));
    await waitFor(() => expect(call).toHaveBeenCalledTimes(1));
    act(() => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(call).toHaveBeenCalledTimes(2));
  });
});
```

Append to `extension/src/board/useTicketDetail.test.ts`:

```ts
describe('polling while in flight', () => {
  it('re-reads its ticket every three seconds while a run is recorded on it', async () => {
    vi.useFakeTimers();
    try {
      const live = rec({ ticket: { ...rec().ticket, run: { role: 'ba', started_at: new Date().toISOString() } } });
      const call = backend({ get_ticket: () => live });
      renderHook(() => useTicketDetail('FM-003', () => {}));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      expect(call).toHaveBeenCalledTimes(1);
      await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
      expect(call).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not poll a ticket with nothing running', async () => {
    vi.useFakeTimers();
    try {
      const call = backend({ get_ticket: () => rec() });
      renderHook(() => useTicketDetail('FM-003', () => {}));
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
      expect(call).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
```

- [ ] **Step 2: Run; expect failures**

Run: `npm run test:run -- extension/src/board/useTickets.test.ts extension/src/board/useTicketDetail.test.ts`
Expected: `pollInterval` not exported; the polling tests see one call where two are expected.

- [ ] **Step 3: `useTickets`**

Replace the file's body with:

```ts
import { useCallback, useEffect, useState } from 'react';
import { listTickets } from './foremanClient';
import { inFlight } from './transitions';
import { anyRoleRunning } from './agentSession';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../store/ticketSchema';

export const BUSY_MS = 3000;
export const IDLE_MS = 15000;

/** Fast while anything is running — by the store's record or this panel's — slow otherwise. */
export function pollInterval(records: TicketRecord[], nowMs: number = Date.now()): number {
  return anyRoleRunning() || records.some((r) => inFlight(r, nowMs)) ? BUSY_MS : IDLE_MS;
}

/**
 * Tickets come from `.foreman/` via the backend module. There is no local copy:
 * the files are the source of truth, so the board never has state the store
 * disagrees with. Agents write those files from outside the panel, so the
 * board re-reads on a timer — fast while anything is running — and on focus.
 */
export function useTickets(host: ForemanHost) {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const schedule = (ms: number) => {
      timer = setTimeout(() => { void load(); }, ms);
    };
    const load = async () => {
      try {
        const next = await listTickets();
        if (cancelled) return;
        setTickets(next);
        setError(null);
        schedule(pollInterval(next));
      } catch (err) {
        if (cancelled) return;
        setTickets([]);
        setError((err as Error).message);
        schedule(IDLE_MS);
      }
    };
    const onFocus = () => {
      if (timer) clearTimeout(timer);
      void load();
    };

    void load();
    window.addEventListener('focus', onFocus);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [host, nonce]);

  return { tickets, error, reload };
}
```

- [ ] **Step 4: `useTicketDetail`**

In the load effect of `extension/src/board/useTicketDetail.ts`, replace the `useEffect(() => { … }, [id]);` block with:

```ts
  useEffect(() => {
    setActionError(null);
    if (!id) {
      setRecord(null);
      setError(null);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setLoading(true);
    const load = async () => {
      try {
        const next = await getTicket(id);
        if (cancelled) return;
        setRecord(next);
        setError(null);
        // While a session is on this ticket, what the modal shows goes stale
        // in seconds. Re-read quietly — no loading state, no flicker.
        if (inFlight(next) || roleRunningFor(id)) {
          timer = setTimeout(() => { void load(); }, DETAIL_POLL_MS);
        }
      } catch (err) {
        if (cancelled) return;
        setRecord(null);
        setError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id]);
```

with, near the top of the file:

```ts
import { inFlight } from './transitions';
import { roleRunningFor } from './agentSession';

const DETAIL_POLL_MS = 3000;
```

- [ ] **Step 5: Run, typecheck, commit**

Run: `npm run test:run && npm run typecheck`
Expected: all pass, including every pre-existing hook test.

```bash
git add extension/src/board/useTickets.ts extension/src/board/useTickets.test.ts extension/src/board/useTicketDetail.ts extension/src/board/useTicketDetail.test.ts
git commit -m "feat(board): the board re-reads the store on its own

Three seconds while anything runs, fifteen otherwise, and on focus.
The modal polls its own ticket while a session is on it.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 7: The live feed's source — `runLog.ts` and `get_run_log`

**Files:**
- Create: `extension/src/store/runLog.ts`, `extension/src/store/runLog.test.ts`
- Modify: `extension/src/backend.ts` — one descriptor, one handler
- Test: `extension/src/backend.test.ts`

**Interfaces:**
- Consumes: the transcript layout in `docs/host-contracts/2026-09-02-sendprompt-cwd-and-transcripts.md`; `RunRecord` (Task 1).
- Produces:
  ```ts
  export interface RunEvent { at: string; kind: 'text' | 'tool'; summary: string }
  export const FEED_LIMIT = 60;
  export function projectDirName(cwd: string): string;
  export function summarise(name: string, input: Record<string, unknown>, base: string): string;
  export function eventsFromLines(lines: string[], base: string): RunEvent[];
  export interface RunLogSource { configDir: string; workspacePath: string; ticketId: string; role: RoleId | null; sessionId?: string }
  export async function readRunLog(src: RunLogSource): Promise<RunEvent[]>;
  // backend: get_run_log { id } → { role: RoleId | null; running: boolean; events: RunEvent[] }
  ```
  `get_run_log` is registered and not withheld; no agent allowlist grants it.

- [ ] **Step 1: Failing tests**

Create `extension/src/store/runLog.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { projectDirName, summarise, eventsFromLines, readRunLog } from './runLog';

const WS = '/Users/x/Documents/GitHub/notes-app';

describe('projectDirName', () => {
  it('replaces every non-alphanumeric character with a dash, as the CLI does', () => {
    expect(projectDirName(WS)).toBe('-Users-x-Documents-GitHub-notes-app');
    expect(projectDirName('/private/tmp/a.b_c')).toBe('-private-tmp-a-b-c');
  });
});

describe('summarise', () => {
  it('speaks in sentences with workspace-relative paths', () => {
    expect(summarise('Read', { file_path: `${WS}/src/sidebar.js` }, WS)).toBe('Reading src/sidebar.js');
    expect(summarise('Edit', { file_path: `${WS}/README.md` }, WS)).toBe('Editing README.md');
    expect(summarise('Write', { file_path: `${WS}/src/search.js` }, WS)).toBe('Writing src/search.js');
    expect(summarise('Glob', { pattern: '**/*.test.js' }, WS)).toBe('Looking for **/*.test.js');
    expect(summarise('Grep', { pattern: 'renderSidebar' }, WS)).toBe('Searching for "renderSidebar"');
  });

  it('uses a shell command\'s description when it has one, else the command', () => {
    expect(summarise('Bash', { command: 'npm test', description: 'Run the tests' }, WS)).toBe('Run the tests');
    expect(summarise('Bash', { command: 'git diff README.md' }, WS)).toBe('Running git diff README.md');
    expect(summarise('Bash', { command: 'x'.repeat(100) }, WS)).toBe(`Running ${'x'.repeat(60)}…`);
  });

  it('names what a Foreman tool does', () => {
    expect(summarise('mcp__nimbalyst-foreman__foreman_get_ticket', { id: 'FM-1' }, WS)).toBe('Reading the ticket');
    expect(summarise('mcp__nimbalyst-foreman__foreman_write_requirements', {}, WS)).toBe('Recording the requirements');
    expect(summarise('mcp__nimbalyst-foreman__foreman_write_impl_notes', {}, WS)).toBe('Recording what was built');
    expect(summarise('mcp__nimbalyst-foreman__foreman_write_test_report', {}, WS)).toBe('Recording the test results');
    expect(summarise('mcp__nimbalyst-foreman__foreman_ask_question', {}, WS)).toBe('Asking you a question');
  });

  it('names the role a task is handed to', () => {
    expect(summarise('Task', { subagent_type: 'foreman:engineer' }, WS)).toBe('Handing to Engineer');
    expect(summarise('Agent', { subagent_type: 'foreman:qa' }, WS)).toBe('Handing to QA');
  });

  it('falls back to the tool name for one it does not know', () => {
    expect(summarise('ToolSearch', { query: 'x' }, WS)).toBe('ToolSearch');
  });
});

const line = (o: unknown) => JSON.stringify(o);
const assistant = (ts: string, content: unknown[]) =>
  line({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content } });

describe('eventsFromLines', () => {
  it('turns assistant tool calls and text into events, in file order', () => {
    const lines = [
      line({ type: 'queue-operation', operation: 'enqueue', content: 'Use the foreman:engineer subagent…' }),
      assistant('2026-09-02T10:00:00.000Z', [{ type: 'text', text: 'Reading the ticket first.\nThen the code.' }]),
      line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result' }] } }),
      assistant('2026-09-02T10:00:05.000Z', [{ type: 'tool_use', name: 'Edit', input: { file_path: `${WS}/README.md` } }]),
      'not json at all',
      '',
    ];
    expect(eventsFromLines(lines, WS)).toEqual([
      { at: '2026-09-02T10:00:00.000Z', kind: 'text', summary: 'Reading the ticket first.' },
      { at: '2026-09-02T10:00:05.000Z', kind: 'tool', summary: 'Editing README.md' },
    ]);
  });

  it('skips empty text and caps a line at 120 characters', () => {
    const long = 'y'.repeat(200);
    const events = eventsFromLines([
      assistant('2026-09-02T10:00:00.000Z', [{ type: 'text', text: '   ' }]),
      assistant('2026-09-02T10:00:01.000Z', [{ type: 'text', text: long }]),
    ], WS);
    expect(events).toHaveLength(1);
    expect(events[0].summary).toBe(`${'y'.repeat(120)}…`);
  });
});

describe('readRunLog', () => {
  let configDir: string;
  let projects: string;
  const ws = '/tmp/some/project';

  beforeEach(async () => {
    configDir = await mkdtemp(path.join(tmpdir(), 'foreman-cfg-'));
    projects = path.join(configDir, 'projects', projectDirName(ws));
    await mkdir(projects, { recursive: true });
  });
  afterEach(async () => { await rm(configDir, { recursive: true, force: true }); });

  async function session(id: string, prompt: string, mainEvents: string[], subEvents: string[] = [], mtime?: Date) {
    const main = path.join(projects, `${id}.jsonl`);
    await writeFile(main, [
      line({ type: 'queue-operation', operation: 'enqueue', sessionId: id, content: prompt }),
      ...mainEvents,
    ].join('\n') + '\n');
    if (subEvents.length) {
      const sub = path.join(projects, id, 'subagents');
      await mkdir(sub, { recursive: true });
      await writeFile(path.join(sub, 'agent-abc.jsonl'), subEvents.join('\n') + '\n');
    }
    if (mtime) await utimes(main, mtime, mtime);
  }

  it('finds the session by id when the ticket records one, and merges the subagent file', async () => {
    await session('sess-1', 'Use the foreman:engineer subagent to implement Foreman ticket FM-001.',
      [assistant('2026-09-02T10:00:00.000Z', [{ type: 'tool_use', name: 'Task', input: { subagent_type: 'foreman:engineer' } }])],
      [assistant('2026-09-02T10:00:03.000Z', [{ type: 'tool_use', name: 'Edit', input: { file_path: `${ws}/README.md` } }])]
    );
    const events = await readRunLog({ configDir, workspacePath: ws, ticketId: 'FM-001', role: 'engineer', sessionId: 'sess-1' });
    expect(events.map((e) => e.summary)).toEqual(['Handing to Engineer', 'Editing README.md']);
  });

  it('finds the newest transcript naming the ticket and role when there is no session id', async () => {
    const old = new Date('2026-09-01T00:00:00.000Z');
    await session('sess-old', 'Use the foreman:engineer subagent to implement Foreman ticket FM-001.',
      [assistant('2026-09-01T00:00:01.000Z', [{ type: 'text', text: 'old run' }])], [], old);
    await session('sess-other', 'Use the foreman:engineer subagent to implement Foreman ticket FM-002.',
      [assistant('2026-09-02T00:00:01.000Z', [{ type: 'text', text: 'other ticket' }])]);
    await session('sess-new', 'QA failed Foreman ticket FM-001 on attempt 1 of 3. Use the foreman:engineer subagent to fix it.',
      [assistant('2026-09-02T09:00:01.000Z', [{ type: 'text', text: 'new run' }])]);
    const events = await readRunLog({ configDir, workspacePath: ws, ticketId: 'FM-001', role: 'engineer' });
    expect(events.map((e) => e.summary)).toEqual(['new run']);
  });

  it('returns nothing when the project has no transcripts', async () => {
    expect(await readRunLog({ configDir, workspacePath: '/nowhere', ticketId: 'FM-001', role: 'ba' })).toEqual([]);
  });

  it('keeps only the last sixty events', async () => {
    const many = Array.from({ length: 70 }, (_, i) =>
      assistant(`2026-09-02T10:${String(i).padStart(2, '0')}:00.000Z`, [{ type: 'text', text: `step ${i}` }]));
    await session('sess-2', 'Use the foreman:qa subagent to test Foreman ticket FM-003.', many);
    const events = await readRunLog({ configDir, workspacePath: ws, ticketId: 'FM-003', role: 'qa', sessionId: 'sess-2' });
    expect(events).toHaveLength(60);
    expect(events[59].summary).toBe('step 69');
  });
});
```

Timestamps in `many` go `10:00` … `10:69`; minutes past 59 are not valid clock times but sort correctly as strings, which is all the test needs.

Append to `extension/src/backend.test.ts`:

```ts
describe('get_run_log', () => {
  it('is registered, reports no run and no events for a fresh ticket, and is not withheld', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'x', summary: '' });
    const log = await mod.methods.get_run_log({ id });
    expect(log).toEqual({ role: null, running: false, events: [] });
    expect(WITHHELD_FROM_AGENTS).not.toContain('get_run_log');
    await rm(root, { recursive: true, force: true });
  });
});
```

- [ ] **Step 2: Run; expect failures**

Run: `npm run test:run -- extension/src/store/runLog.test.ts extension/src/backend.test.ts`
Expected: `runLog` cannot be resolved; `get_run_log` is not a method.

- [ ] **Step 3: Implement `runLog.ts`**

```ts
import { open, readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { RoleId } from '../board/types';

/**
 * The live feed's source: the transcript the Claude CLI writes for every
 * session Foreman starts. Nothing the agent does is needed; this reads what
 * is already on disk. Layout and naming are from
 * docs/host-contracts/2026-09-02-sendprompt-cwd-and-transcripts.md — the
 * delegating session is in `<id>.jsonl` and the role's real work is in
 * `<id>/subagents/*.jsonl` beside it.
 */

export interface RunEvent {
  at: string;
  kind: 'text' | 'tool';
  summary: string;
}

export const FEED_LIMIT = 60;
const TEXT_LIMIT = 120;
const COMMAND_LIMIT = 60;

/** How the CLI names a project directory: every non-alphanumeric character becomes a dash. */
export function projectDirName(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

const ROLE_WORD: Record<string, string> = { ba: 'BA', engineer: 'Engineer', qa: 'QA' };

const FOREMAN_TOOL_WORDS: Record<string, string> = {
  get_ticket: 'Reading the ticket',
  list_tickets: 'Listing the tickets',
  write_requirements: 'Recording the requirements',
  write_impl_notes: 'Recording what was built',
  write_test_report: 'Recording the test results',
  ask_question: 'Asking you a question',
};

function relative(p: unknown, base: string): string {
  if (typeof p !== 'string') return '';
  return p.startsWith(`${base}/`) ? p.slice(base.length + 1) : p;
}

function clip(s: string, limit: number): string {
  return s.length > limit ? `${s.slice(0, limit)}…` : s;
}

/** One tool call as a sentence a person would say. Tool names never leak except for a tool this does not know. */
export function summarise(name: string, input: Record<string, unknown>, base: string): string {
  const foreman = /__foreman_([a-z_]+)$/.exec(name);
  if (foreman) return FOREMAN_TOOL_WORDS[foreman[1]] ?? foreman[1].replace(/_/g, ' ');

  switch (name) {
    case 'Read':
      return `Reading ${relative(input.file_path, base)}`;
    case 'Edit':
    case 'NotebookEdit':
      return `Editing ${relative(input.file_path ?? input.notebook_path, base)}`;
    case 'Write':
      return `Writing ${relative(input.file_path, base)}`;
    case 'Glob':
      return `Looking for ${String(input.pattern ?? '')}`;
    case 'Grep':
      return `Searching for "${String(input.pattern ?? '')}"`;
    case 'Bash': {
      const description = typeof input.description === 'string' ? input.description.trim() : '';
      if (description) return description;
      return `Running ${clip(String(input.command ?? '').trim(), COMMAND_LIMIT)}`;
    }
    case 'Task':
    case 'Agent': {
      const role = String(input.subagent_type ?? '').replace(/^foreman:/, '');
      return role ? `Handing to ${ROLE_WORD[role] ?? role}` : 'Handing to a subagent';
    }
    default:
      return name;
  }
}

interface AssistantLine {
  type?: string;
  timestamp?: string;
  message?: { content?: Array<{ type?: string; text?: string; name?: string; input?: unknown }> };
}

/** Assistant lines become events; everything else — tool results, hooks, queue noise — is ignored. */
export function eventsFromLines(lines: string[], base: string): RunEvent[] {
  const out: RunEvent[] = [];
  for (const raw of lines) {
    if (!raw.trim()) continue;
    let parsed: AssistantLine;
    try {
      parsed = JSON.parse(raw) as AssistantLine;
    } catch {
      continue;
    }
    if (parsed.type !== 'assistant' || !Array.isArray(parsed.message?.content)) continue;
    const at = typeof parsed.timestamp === 'string' ? parsed.timestamp : '';
    for (const part of parsed.message!.content!) {
      if (part.type === 'tool_use' && typeof part.name === 'string') {
        const input = typeof part.input === 'object' && part.input !== null
          ? (part.input as Record<string, unknown>)
          : {};
        out.push({ at, kind: 'tool', summary: summarise(part.name, input, base) });
      } else if (part.type === 'text' && typeof part.text === 'string') {
        const first = part.text.split('\n').find((l) => l.trim())?.trim() ?? '';
        if (first) out.push({ at, kind: 'text', summary: clip(first, TEXT_LIMIT) });
      }
    }
  }
  return out;
}

export interface RunLogSource {
  configDir: string;
  workspacePath: string;
  ticketId: string;
  role: RoleId | null;
  /** Known after the run, from `runs[]`. During a run the prompt is the match. */
  sessionId?: string;
}

/** The first line of a file without reading all of it — transcripts run to megabytes. */
async function firstLine(file: string): Promise<string> {
  const handle = await open(file, 'r');
  try {
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    return buf.toString('utf8', 0, bytesRead).split('\n')[0] ?? '';
  } finally {
    await handle.close();
  }
}

async function findTranscript(dir: string, src: RunLogSource): Promise<string | undefined> {
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith('.jsonl'));
  } catch {
    return undefined;
  }
  if (src.sessionId && names.includes(`${src.sessionId}.jsonl`)) return `${src.sessionId}.jsonl`;

  const candidates: Array<{ name: string; mtime: number }> = [];
  for (const name of names) {
    const file = path.join(dir, name);
    let head: string;
    try {
      head = await firstLine(file);
    } catch {
      continue;
    }
    const namesTicket = head.includes(`Foreman ticket ${src.ticketId}`);
    const namesRole = src.role === null || head.includes(`foreman:${src.role}`);
    if (!namesTicket || !namesRole) continue;
    candidates.push({ name, mtime: (await stat(file)).mtimeMs });
  }
  candidates.sort((a, b) => b.mtime - a.mtime);
  return candidates[0]?.name;
}

export async function readRunLog(src: RunLogSource): Promise<RunEvent[]> {
  const dir = path.join(src.configDir, 'projects', projectDirName(src.workspacePath));
  const name = await findTranscript(dir, src);
  if (!name) return [];

  const lines = (await readFile(path.join(dir, name), 'utf8')).split('\n');
  const subagents = path.join(dir, name.slice(0, -'.jsonl'.length), 'subagents');
  try {
    for (const sub of await readdir(subagents)) {
      if (!sub.endsWith('.jsonl')) continue;
      lines.push(...(await readFile(path.join(subagents, sub), 'utf8')).split('\n'));
    }
  } catch {
    // No subagent directory: the main session did the work itself.
  }

  return eventsFromLines(lines, src.workspacePath)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .slice(-FEED_LIMIT);
}
```

- [ ] **Step 4: The backend tool**

In `extension/src/backend.ts`: `import os from 'node:os'; import path from 'node:path'; import { readRunLog } from './store/runLog';`. Add the descriptor after `finish_run`:

```ts
  { name: 'get_run_log', description: 'What the agent on a ticket is doing, read from its session transcript. For the board.', inputSchema: obj({ id: str('Ticket id') }, ['id']) },
```

and the handler:

```ts
      get_run_log: async (p: { id?: string }) => {
        if (!p?.id) throw new Error('id is required');
        const rec = await readTicket(workspacePath, p.id);
        const runs = rec.ticket.runs ?? [];
        const current = rec.ticket.run ?? runs[runs.length - 1];
        if (!current) return { role: null, running: false, events: [] };
        const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
        const events = await readRunLog({
          configDir,
          workspacePath,
          ticketId: p.id,
          role: current.role,
          sessionId: rec.ticket.run ? undefined : current.session_id,
        });
        return { role: current.role, running: Boolean(rec.ticket.run), events };
      },
```

- [ ] **Step 5: Run, typecheck, commit**

Run: `npm run test:run && npm run typecheck`
Expected: all pass. `claudePlugin.test.ts`'s role-boundary test needs nothing: `get_run_log` is in no allowlist.

```bash
git add extension/src/store/runLog.ts extension/src/store/runLog.test.ts extension/src/backend.ts extension/src/backend.test.ts
git commit -m "feat(store): get_run_log — the live feed, read from the CLI transcript

Finds the session by id after a run and by prompt during one, merges
the subagent file where the real work is, and speaks in sentences.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 8: What the person sees

**Files:**
- Create: `extension/src/board/useRunLog.ts`, `extension/src/board/ActivityFeed.tsx`, `extension/src/board/ActivityFeed.test.tsx`
- Modify: `extension/src/board/foremanClient.ts`, `extension/src/board/TicketModal.tsx`, `extension/src/board/TicketCard.tsx`, `extension/src/styles/board.css`
- Test: `extension/src/board/TicketCard.test.tsx`, `extension/src/board/TicketModal.test.tsx`

**Interfaces:**
- Consumes: `get_run_log` (Task 7); `inFlight`, `stalled` (Task 2); `roleRunningFor` (Task 4).
- Produces:
  ```ts
  // foremanClient.ts
  export interface RunLog { role: RoleId | null; running: boolean; events: RunEvent[] }
  export async function getRunLog(id: string): Promise<RunLog>;
  // useRunLog.ts
  export function useRunLog(id: string, live: boolean, wanted: boolean): RunLog | null;
  // ActivityFeed.tsx
  export function ago(iso: string, nowMs?: number): string;   // '4s', '2m', '1h'
  export function ActivityFeed({ log, nowMs }: { log: RunLog; nowMs?: number }): JSX.Element;
  ```
  Deviation from the spec, recorded: the card shows role and elapsed time, not the last action. Showing the last action on every running card would mean a transcript read per card per poll; the modal has the feed.

- [ ] **Step 1: Failing tests**

Create `extension/src/board/ActivityFeed.test.tsx`:

```tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ActivityFeed, ago } from './ActivityFeed';

const NOW = Date.parse('2026-09-02T12:00:00.000Z');

describe('ago', () => {
  it('reads as seconds, minutes, hours', () => {
    expect(ago('2026-09-02T11:59:56.000Z', NOW)).toBe('4s');
    expect(ago('2026-09-02T11:58:00.000Z', NOW)).toBe('2m');
    expect(ago('2026-09-02T10:30:00.000Z', NOW)).toBe('1h');
    expect(ago('', NOW)).toBe('');
  });
});

describe('ActivityFeed', () => {
  const events = [
    { at: '2026-09-02T11:58:00.000Z', kind: 'tool' as const, summary: 'Reading the ticket' },
    { at: '2026-09-02T11:59:00.000Z', kind: 'tool' as const, summary: 'Editing README.md' },
    { at: '2026-09-02T11:59:30.000Z', kind: 'text' as const, summary: 'Done. Recording notes.' },
    { at: '2026-09-02T11:59:50.000Z', kind: 'tool' as const, summary: 'Recording what was built' },
  ];

  it('names the role and shows every event while running, newest last', () => {
    render(<ActivityFeed log={{ role: 'engineer', running: true, events }} nowMs={NOW} />);
    expect(screen.getByTestId('activity')).toHaveTextContent('Engineer is working');
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toContain('Reading the ticket');
    expect(rows[3]).toContain('Recording what was built');
    expect(rows[3]).toContain('10s');
  });

  it('shows only the last three once the run is over', () => {
    render(<ActivityFeed log={{ role: 'engineer', running: false, events }} nowMs={NOW} />);
    expect(screen.getByTestId('activity')).toHaveTextContent('Engineer finished');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('says so when a run has produced nothing yet', () => {
    render(<ActivityFeed log={{ role: 'ba', running: true, events: [] }} nowMs={NOW} />);
    expect(screen.getByTestId('activity')).toHaveTextContent('BA is starting');
  });
});
```

Append to `extension/src/board/TicketCard.test.tsx`:

```tsx
describe('a card with a session on it', () => {
  it('says which role is working and for how long', () => {
    const started = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const r = rec({ run: { role: 'engineer', started_at: started } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    expect(card).toHaveAttribute('data-running', 'true');
    expect(card).toHaveTextContent('Engineer working · 2m');
  });

  it('says when a role stopped without leaving a result', () => {
    const r = rec({
      stage: 'dev',
      updated: '2026-09-02T09:00:00.000Z',
      gates: { design: { verdict: 'PASS', at: '', by: 'auto' } },
      runs: [{ role: 'engineer', started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' }],
    }, { requirements: { completeness: 'complete', criteria: [], questions: [], assumptions: [] } });
    render(<TicketCard record={r} onOpen={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    expect(card).toHaveAttribute('data-stalled', 'true');
    expect(card).toHaveTextContent('Engineer stopped without a result');
  });

  it('shows neither line on a quiet ticket', () => {
    render(<TicketCard record={rec()} onOpen={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    expect(card).toHaveAttribute('data-running', 'false');
    expect(card).toHaveAttribute('data-stalled', 'false');
  });
});
```

Append to `extension/src/board/TicketModal.test.tsx`:

```tsx
describe('the activity section', () => {
  it('shows what the agent is doing while a run is on the ticket', async () => {
    const live = past('dev', { ticket: { ...past('dev').ticket, run: { role: 'engineer', started_at: new Date().toISOString() } } });
    backend({
      get_ticket: () => live,
      get_run_log: () => ({ role: 'engineer', running: true, events: [
        { at: new Date().toISOString(), kind: 'tool', summary: 'Editing README.md' },
      ] }),
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('activity')).toHaveTextContent('Editing README.md');
    expect(screen.getByRole('button', { name: 'Engineer running…' })).toBeDisabled();
  });

  it('shows no activity section on a ticket nothing has run on', async () => {
    backend({ get_ticket: () => rec() });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByRole('heading', { name: 'Retry bounded QA loop' });
    expect(screen.queryByTestId('activity')).toBeNull();
  });
});
```

- [ ] **Step 2: Run; expect failures**

Run: `npm run test:run -- extension/src/board/ActivityFeed.test.tsx extension/src/board/TicketCard.test.tsx extension/src/board/TicketModal.test.tsx`
Expected: `ActivityFeed` cannot be resolved; card lacks `data-running`; modal lacks `activity`.

- [ ] **Step 3: Client and hook**

Append to `extension/src/board/foremanClient.ts` (add `import type { RunEvent } from '../store/runLog';`):

```ts
export interface RunLog {
  role: RoleId | null;
  running: boolean;
  events: RunEvent[];
}

export async function getRunLog(id: string): Promise<RunLog> {
  const res = await call<Partial<RunLog>>('get_run_log', { id });
  return {
    role: res?.role ?? null,
    running: Boolean(res?.running),
    events: Array.isArray(res?.events) ? res!.events! : [],
  };
}
```

Create `extension/src/board/useRunLog.ts`:

```ts
import { useEffect, useState } from 'react';
import { getRunLog, type RunLog } from './foremanClient';

const LIVE_MS = 3000;

/**
 * The feed for one ticket. `wanted` is whether a run has ever been recorded
 * on the ticket — without one there is nothing to read and no call is made.
 * `live` polls while a session is on the ticket. A failed read keeps the
 * last log rather than blanking the section: the transcript can be
 * mid-write.
 */
export function useRunLog(id: string, live: boolean, wanted: boolean): RunLog | null {
  const [log, setLog] = useState<RunLog | null>(null);

  useEffect(() => {
    if (!wanted) {
      setLog(null);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const next = await getRunLog(id);
        if (!cancelled) setLog(next);
      } catch {
        /* keep the last log */
      }
      if (!cancelled && live) timer = setTimeout(() => { void load(); }, LIVE_MS);
    };
    void load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id, live, wanted]);

  return log;
}
```

- [ ] **Step 4: `ActivityFeed.tsx`**

```tsx
import type { RunLog } from './foremanClient';

const ROLE_WORD = { ba: 'BA', engineer: 'Engineer', qa: 'QA' } as const;
const SHOW_WHILE_RUNNING = 60;
const SHOW_AFTER = 3;

/** Relative age in one unit: 4s, 2m, 1h. Empty for an empty timestamp. */
export function ago(iso: string, nowMs: number = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((nowMs - t) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.round(m / 60)}h`;
}

/**
 * What the agent on this ticket is doing, in sentences. While a run is on,
 * every event; afterwards, the last three — enough to see how it ended
 * without the section outgrowing the ticket.
 */
export function ActivityFeed({ log, nowMs = Date.now() }: { log: RunLog; nowMs?: number }) {
  const role = log.role ? ROLE_WORD[log.role] : 'Foreman';
  const heading = log.running
    ? log.events.length === 0 ? `${role} is starting` : `${role} is working`
    : `${role} finished`;
  const shown = log.events.slice(-(log.running ? SHOW_WHILE_RUNNING : SHOW_AFTER));

  return (
    <section className="foreman-modal__section foreman-activity" data-testid="activity" data-running={log.running ? 'true' : 'false'}>
      <h3 className="foreman-modal__section-name">
        Activity
        <span className="foreman-modal__count">{heading}</span>
      </h3>
      {shown.length > 0 ? (
        <ul className="foreman-modal__list foreman-activity__list">
          {shown.map((e, i) => (
            <li key={`${e.at}-${i}`} className="foreman-activity__row" data-kind={e.kind}>
              <span className="foreman-activity__time">{ago(e.at, nowMs)}</span>
              <span className="foreman-activity__text">{e.summary}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
```

- [ ] **Step 5: The modal**

In `extension/src/board/TicketModal.tsx`:

- import `ActivityFeed` from `./ActivityFeed`, `useRunLog` from `./useRunLog`, `inFlight` from `./transitions`, and `roleRunningFor` from `./agentSession`;
- after `const nextRole = manualRun(record);` add:

```ts
  // Running is what the store or this panel says, not what a button remembers:
  // the autopilot starts sessions the modal never clicked.
  const live = inFlight(record) || roleRunningFor(ticket.id) !== null;
  const hasRuns = Boolean(ticket.run) || (ticket.runs?.length ?? 0) > 0;
  const runLog = useRunLog(ticket.id, live, hasRuns);
```

  **Hooks cannot sit below an early return.** The two early returns (`loading`, `!record`) are above this point, so move the `useRunLog` call up: place `const runLog = useRunLog(id, liveFlag, wantedFlag)` right after the `useState` calls, computing `liveFlag`/`wantedFlag` from `record` with `record ? … : false`. Then use `runLog` below.

- change the button's disabled and label logic to use `live`:

```tsx
            disabled={live}
          >
            {live ? `${ROLE_LABEL[nextRole]} running…` : `Run ${ROLE_LABEL[nextRole]}`}
```

  and delete the `running` state and `setRunning` calls, since `live` replaces them (keep `runError`).

- render the section first inside `.foreman-modal__body`, before the blocked-reason paragraph:

```tsx
            {runLog ? <ActivityFeed log={runLog} /> : null}
```

- [ ] **Step 6: The card**

In `extension/src/board/TicketCard.tsx`, import `inFlight, stalled` from `./transitions` and `ago` from `./ActivityFeed`, and inside the component:

```ts
  const running = inFlight(record);
  const stalledRun = !running && stalled(record);
  const ROLE_WORD = { ba: 'BA', engineer: 'Engineer', qa: 'QA' } as const;
  const lastRole = record.ticket.run?.role ?? record.ticket.runs?.[record.ticket.runs.length - 1]?.role;
```

Add `data-running={running ? 'true' : 'false'}` and `data-stalled={stalledRun ? 'true' : 'false'}` to the `<article>`, and after the title (inside the non-malformed branch):

```tsx
          {running && record.ticket.run ? (
            <p className="foreman-ticket__running">
              {ROLE_WORD[record.ticket.run.role]} working · {ago(record.ticket.run.started_at)}
            </p>
          ) : null}
          {stalledRun && lastRole ? (
            <p className="foreman-ticket__stalled">{ROLE_WORD[lastRole]} stopped without a result</p>
          ) : null}
```

- [ ] **Step 7: CSS**

Append to `extension/src/styles/board.css`:

```css
/* A session is on this ticket: the rail breathes. Reduced motion stills it
   (the rule at the top of this file), leaving the indigo rail as the signal. */
.foreman-ticket[data-running='true'] {
  border-left-color: var(--nim-primary);
  animation: foreman-breathe 2.4s ease-in-out infinite;
}
@keyframes foreman-breathe {
  0%, 100% { border-left-color: var(--nim-primary); }
  50% { border-left-color: color-mix(in srgb, var(--nim-primary) 35%, var(--nim-bg-secondary)); }
}
.foreman-ticket__running {
  margin: 0;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-primary);
}
.foreman-ticket[data-stalled='true'] { border-left-color: var(--nim-warning); }
.foreman-ticket__stalled {
  margin: 0;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-warning);
}

.foreman-activity__list { gap: var(--fm-gap-hair); }
.foreman-activity__row {
  display: flex;
  gap: var(--fm-gap-tight);
  align-items: baseline;
  font-size: 0.8125rem;
}
.foreman-activity__time {
  flex: 0 0 3ch;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-text-faint);
  text-align: right;
}
.foreman-activity__row[data-kind='text'] .foreman-activity__text { color: var(--nim-text-muted); font-style: italic; }
```

- [ ] **Step 8: Run, typecheck, commit**

Run: `npm run test:run && npm run typecheck`
Expected: all pass. If a `TicketModal` test that stubs only `get_ticket` now fails on `unexpected tool foreman.get_run_log`, that fixture has runs on it; the `useRunLog` hook swallows the error and keeps `null`, so check the test's `backend()` map rather than the hook.

```bash
git add extension/src/board/useRunLog.ts extension/src/board/ActivityFeed.tsx extension/src/board/ActivityFeed.test.tsx extension/src/board/foremanClient.ts extension/src/board/TicketModal.tsx extension/src/board/TicketModal.test.tsx extension/src/board/TicketCard.tsx extension/src/board/TicketCard.test.tsx extension/src/styles/board.css
git commit -m "feat(board): the live feed in the modal, a working line on the card

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 9: The re-run rubric, the record, and the live run

**Files:**
- Modify: `extension/claude-plugin/agents/engineer.md`
- Modify: `STATUS.md`, `docs/superpowers/specs/2026-09-02-foreman-autopilot-design.md`

- [ ] **Step 1: Engineer's re-run section**

In `extension/claude-plugin/agents/engineer.md`, insert before `## The project's own checks`:

```markdown
## When you are re-run after a FAIL

The prompt will say so: *"QA failed Foreman ticket FM-003 on attempt 1 of 3."*
Then:

1. Read the test report on the ticket before anything else. It names which
   criteria failed and the evidence.
2. Fix what failed. Do not touch what passed, and do not widen the change.
3. Run the project's own checks again.
4. Call `write_impl_notes` again with the full `covers` list — every criterion
   the branch now satisfies — and say in `notes` what changed since the last
   attempt and why it failed before.

Writing the notes again is what sends the ticket back to QA. Three failed
attempts hold the ticket for a person; do not try to get around that.
```

Run: `npm run test:run -- extension/src/claudePlugin.test.ts` — expected: pass (the effort words and the command-drift guard are unaffected).

- [ ] **Step 2: Build and launch**

Follow `.claude/skills/running-foreman/SKILL.md`. If the Electron package is TCC-blocked from your shell, launch through Terminal.app as recorded in `STATUS.md` ("An Electron dev instance…"). Open `~/foreman-demo` in Nimbalyst, or any small project outside `~/Documents`.

- [ ] **Step 3: One ticket, no clicks**

`New ticket`, title `Add a footer`, details `Add a footer to index.html with the text "Made with Notesboard".` Then do nothing.

Expected, watching the board:
- the card shows `BA working · …` within a few seconds and the rail breathes;
- BA finishes, the card moves to Dev with `PASS auto`, and within ~5 s reads `Engineer working`;
- opening the card shows `Activity` with sentences such as `Reading index.html`, `Editing index.html`, `Recording what was built`;
- Engineer finishes, the card moves to QA, `QA working` appears;
- the ticket lands at Review with `PASS by qa`. Total: a few minutes, zero clicks after `Create ticket`.

If a stage does not start on its own, check `Auto` in the masthead, then the ticket's `runs[]` for a stalled run (the card will say so).

- [ ] **Step 4: One deliberate failure**

Create `Rename the app` with details `Change every visible "Notesboard" to "Noteboard" — in index.html, README.md, and package.json.` While Engineer runs, watch for it to finish; then before QA runs, pause `Auto`, open the ticket and use `Send back to BA`? No — that resets the loop. Instead let it run: on a project this small QA will usually pass. To force the loop, seed the project with a test that asserts the old name (`src/name.test.js` asserting `'Notesboard'`) before creating the ticket. Expected: QA `FAIL`, `RETRY 1/3` on the card, the ticket back at Dev, `Engineer working` again within seconds with the re-run prompt (check the newest transcript's first line for `on attempt 1 of 3`), then QA again, then Review — or, if the test genuinely cannot pass, the loop stopping at `RETRY 3/3` in red with the ticket held at QA.

- [ ] **Step 5: Record it**

In `STATUS.md`: Plan 8 row → `8a **complete**, 8b not started`; add `## Verified live for Plan 8a (<date>)` after the Plan 7 section with what you saw at each stage, the elapsed times, the exact activity lines, how the failure loop behaved, and anything that surprised you. Update the "The board does not watch the filesystem" bullets under Known constraints and Still to do: it polls now. In the spec, set `**Status:** 8a implemented <date>; 8b not started`.

Delete any ticket you created in a project that is not yours to leave it in.

- [ ] **Step 6: Commit**

```bash
git add extension/claude-plugin/agents/engineer.md STATUS.md docs/superpowers/specs/2026-09-02-foreman-autopilot-design.md
git commit -m "docs: record Plan 8a complete and what was verified live

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

## Self-review against the spec

- **`nextRun` table, every row** — Task 2 tests each row, including the held-at-BA and recalled cases.
- **Cannot spin: `updated` vs `ended_at`; bookkeeping never bumps `updated`** — Task 2 (`stalled`), Task 3 (`touch: false`, tested).
- **On by default, pausable, per-workspace storage** — Task 5.
- **Lives in the panel; limit recorded** — Task 5's hook comment; the spec already records it.
- **`prepare_run` / `finish_run`, withheld, `runs[]` history, 30-minute staleness** — Tasks 2 and 3.
- **Polling 3 s / 15 s / focus; modal polls while in flight** — Task 6.
- **Feed: path formula, session id after / prompt during, subagent files, last 60, the summary table** — Task 7. `list_tickets` summary and the `Task` role word are covered; `NotebookEdit` maps to Editing.
- **On screen: card line and pulse; modal Activity section; last three after** — Task 8, with the card deviation recorded in its interface block.
- **QA loop: `written_at`, `attempt` on FAIL/NOT_VERIFIED, the stage table including CONCERNS, recall resets** — Task 1.
- **Re-run prompt names the failure; `engineer.md` section** — Tasks 4 and 9.
- **Structural: new withheld tools in no allowlist and named in the guard** — Task 3 (existing `claudePlugin.test.ts` loops over `WITHHELD_FROM_AGENTS`).
- **Live verification, including the deliberate failure** — Task 9.
- **Out of scope stays out:** no worktrees, no git, no labels, no host patch.
