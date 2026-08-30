# Foreman Store Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make tickets real files on disk under `.foreman/`, owned by a backend module that the board reads through, so the board renders live tickets from the repo instead of from browser storage.

**Architecture:** A backend module runs in an Electron utility process with the `workspace-files` permission and `services.workspacePath` pointing at the user's repo. It is the only writer of `.foreman/`. It exposes its capabilities as MCP tools; the panel reaches them through `services.ai.callBackendTool`, captured at `activate()`. The store logic — frontmatter parsing, the gate decision, staleness — is pure and lives apart from both the filesystem and React so it can be tested directly and ported unchanged.

**Tech Stack:** TypeScript, `yaml`, Node `fs/promises`, Vitest. No new runtime deps in the panel.

**Spec:** `docs/superpowers/specs/2026-08-29-foreman-store-and-design-gate-design.md` — read it first, especially "Correction: registration tiering is not available to a panel", which explains why every tool here is registered and where the gate is actually enforced.

## Global Constraints

- Never set `ANTHROPIC_API_KEY` anywhere — not in code, config, `.env`, test fixtures, or shell.
- Every panel selector stays scoped under `.foreman-root`. No reach-out CSS.
- `.foreman/` lives in the user's repo and is committed. It is **not** `dataDir` — `dataDir` is for machine-local rebuildable state and must never hold tickets.
- The backend module is the only process that writes `ticket.md`.
- Stage is derived from gate state, never set by a caller.
- Unknown frontmatter keys are preserved on every write.
- All writes are atomic: temp file then rename.
- **Every tool in this plan is registered via `registerMcpTools`.** Registration is not a security boundary — `callBackendTool` can only reach registered tools. The four withheld tools (`set_design_gate`, `answer_question`, `advance_stage`, `recall_ticket`) are defined here but enforced in the roles plan, via subagent tool allowlists and a `PreToolUse` hook.
- Node 24 (`nvm use 24`) for all builds and installs; npm 10 on Node 22 fails with an arborist crash.
- Copy rule: interface voice is a site foreman's — plain, declarative, no apologies. Errors say what happened and name the file.

---

## File Structure

```
extension/
  manifest.json                     + backendModules, + workspace-files permission
  package.json                      + yaml dep, + build:backend script
  vite.backend.config.ts            NEW — bundles src/backend.ts to dist/backend.js
  src/
    backend.ts                      NEW — activate(ctx), methods map, registerMcpTools
    host.d.ts                       + ForemanServices / ExtensionContextLike
    store/
      frontmatter.ts                NEW — parse/serialize, preserves unknown keys
      ticketSchema.ts               NEW — on-disk shapes
      hash.ts                       NEW — criterion hash + effectiveStatus
      gateDecision.ts               NEW — pure Hold | Advance
      ticketStore.ts                NEW — the only filesystem code
    board/
      foremanClient.ts              NEW — panel-side wrapper over callBackendTool
      useTickets.ts                 REWRITTEN — reads through the client
      BoardPanel.tsx                + backend-down banner, malformed cards
```

`store/` is pure-plus-fs and imports nothing from React or the host. `frontmatter`, `hash`, and `gateDecision` are pure; only `ticketStore` touches the disk. That split is what makes the gate rules testable without a filesystem and portable if Foreman ever leaves Nimbalyst.

---

### Task 1: The frontmatter parser

**Files:**
- Create: `extension/src/store/frontmatter.ts`
- Test: `extension/src/store/frontmatter.test.ts`
- Modify: `extension/package.json` (add `yaml`)

**Interfaces:**
- Consumes: nothing.
- Produces: `parseFrontmatter<T>(src: string): { data: T; body: string }`, `serializeFrontmatter(data: unknown, body: string): string`, `class FrontmatterError extends Error`.

- [ ] **Step 1: Add the YAML dependency**

```bash
cd ~/Documents/GitHub/Foreman/extension && npm i yaml@^2.8.2
```

- [ ] **Step 2: Write the failing test**

`extension/src/store/frontmatter.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { parseFrontmatter, serializeFrontmatter, FrontmatterError } from './frontmatter';

const DOC = `---
id: FM-001
stage: ba
nested:
  keep: me
---
Body text here.
`;

describe('parseFrontmatter', () => {
  it('splits frontmatter from body', () => {
    const { data, body } = parseFrontmatter<{ id: string; stage: string }>(DOC);
    expect(data.id).toBe('FM-001');
    expect(data.stage).toBe('ba');
    expect(body).toBe('Body text here.\n');
  });

  it('handles CRLF line endings', () => {
    const crlf = DOC.replace(/\n/g, '\r\n');
    const { data } = parseFrontmatter<{ id: string }>(crlf);
    expect(data.id).toBe('FM-001');
  });

  it('treats an empty frontmatter block as an empty mapping', () => {
    const { data, body } = parseFrontmatter('---\n\n---\nhi\n');
    expect(data).toEqual({});
    expect(body).toBe('hi\n');
  });

  it('throws when there is no frontmatter block', () => {
    expect(() => parseFrontmatter('just a body')).toThrow(FrontmatterError);
  });

  it('throws with the YAML reason when the block is malformed', () => {
    expect(() => parseFrontmatter('---\na: [unclosed\n---\nb\n')).toThrow(/Invalid YAML/);
  });

  it('throws when frontmatter is not a mapping', () => {
    expect(() => parseFrontmatter('---\n- one\n- two\n---\nb\n')).toThrow(/mapping/);
  });
});

describe('serializeFrontmatter', () => {
  it('round-trips without losing unknown keys', () => {
    const { data, body } = parseFrontmatter<Record<string, unknown>>(DOC);
    const out = serializeFrontmatter(data, body);
    const again = parseFrontmatter<Record<string, unknown>>(out);
    expect(again.data).toEqual(data);
    expect(again.body).toBe(body);
  });

  it('preserves a key the writer never knew about', () => {
    const { data, body } = parseFrontmatter<Record<string, unknown>>(DOC);
    (data as { stage: string }).stage = 'dev';
    const again = parseFrontmatter<Record<string, unknown>>(serializeFrontmatter(data, body));
    expect(again.data.stage).toBe('dev');
    expect(again.data.nested).toEqual({ keep: 'me' });
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test -- --run extension/src/store/frontmatter.test.ts`
Expected: FAIL — cannot resolve `./frontmatter`.

- [ ] **Step 4: Write the parser**

`extension/src/store/frontmatter.ts`:

```ts
import { parse, stringify } from 'yaml';

export interface Parsed<T> {
  data: T;
  body: string;
}

/** Raised for any frontmatter a ticket cannot be built from. Carries a reason a human can act on. */
export class FrontmatterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FrontmatterError';
  }
}

const FENCE = /^---\r?\n([\s\S]*?)\r?\n?---\r?\n?/;

export function parseFrontmatter<T = Record<string, unknown>>(src: string): Parsed<T> {
  const match = FENCE.exec(src);
  if (!match) throw new FrontmatterError('No YAML frontmatter block found');

  let data: unknown;
  try {
    data = parse(match[1]) ?? {};
  } catch (err) {
    throw new FrontmatterError(`Invalid YAML: ${(err as Error).message}`);
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    throw new FrontmatterError('Frontmatter must be a YAML mapping');
  }

  return { data: data as T, body: src.slice(match[0].length) };
}

export function serializeFrontmatter(data: unknown, body: string): string {
  return `---\n${stringify(data)}---\n${body}`;
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test -- --run extension/src/store/frontmatter.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 6: Commit**

```bash
git add extension/src/store/frontmatter.ts extension/src/store/frontmatter.test.ts extension/package.json extension/package-lock.json
git commit -m "feat: add frontmatter parser that preserves unknown keys"
```

---

### Task 2: Schema, staleness, and the gate decision

The gate decision is the heart of the by-exception amendment. It is pure, so it is tested exhaustively and without a filesystem.

**Files:**
- Create: `extension/src/store/ticketSchema.ts`
- Create: `extension/src/store/hash.ts`
- Create: `extension/src/store/gateDecision.ts`
- Test: `extension/src/store/hash.test.ts`
- Test: `extension/src/store/gateDecision.test.ts`

**Interfaces:**
- Consumes: `StageId`, `GateId`, `GateVerdict` from `../board/types`.
- Produces: `TicketFile`, `RequirementsFile`, `Criterion`, `Question`, `GateRecord`; `criterionHash(text: string): string`; `effectiveStatus(c: Criterion): Criterion['status']`; `gateDecision(req: RequirementsFile | null | 'unparseable'): GateDecision`; `type HoldReason`; `HOLD_MESSAGES: Record<HoldReason, string>`.

- [ ] **Step 1: Write the schema**

`extension/src/store/ticketSchema.ts`:

```ts
import type { StageId, GateId, GateVerdict } from '../board/types';

/** Who recorded a gate. `auto` means it advanced unattended — the board shows this differently. */
export type GateAuthor = 'human' | 'auto' | 'qa';

export interface GateRecord {
  verdict: GateVerdict;
  at: string;
  by: GateAuthor;
  reason?: string;
}

/** Frontmatter of ticket.md. Index signature keeps unknown keys alive across writes. */
export interface TicketFile {
  id: string;
  title: string;
  stage: StageId;
  created: string;
  updated: string;
  gates: Partial<Record<GateId, GateRecord>>;
  retry: { attempt: number; limit: number };
  [key: string]: unknown;
}

export type CriterionStatus = 'verified' | 'failed' | 'not_verified';

export interface Criterion {
  id: string;
  text: string;
  status: CriterionStatus;
  /** Hash of the text QA actually verified. A mismatch means the text moved since. */
  verified_text_hash?: string;
}

export interface Question {
  id: string;
  asked_by: string;
  asked_at: string;
  text: string;
  answer: string | null;
  answered_at: string | null;
}

/** Frontmatter of requirements.md. */
export interface RequirementsFile {
  completeness: 'complete' | 'needs_input';
  criteria: Criterion[];
  questions: Question[];
  [key: string]: unknown;
}

/** What the board renders for one ticket: the spine plus whatever role files parsed. */
export interface TicketRecord {
  ticket: TicketFile;
  summary: string;
  requirements: RequirementsFile | null;
  /** Set when a file exists but could not be parsed. The board shows this instead of the ticket. */
  malformed?: { file: string; reason: string };
}
```

- [ ] **Step 2: Write the failing hash test**

`extension/src/store/hash.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { criterionHash, effectiveStatus } from './hash';
import type { Criterion } from './ticketSchema';

function crit(over: Partial<Criterion> = {}): Criterion {
  return { id: 'AC-1', text: 'the original text', status: 'verified', ...over };
}

describe('criterionHash', () => {
  it('is stable for the same text', () => {
    expect(criterionHash('abc')).toBe(criterionHash('abc'));
  });

  it('differs for different text', () => {
    expect(criterionHash('abc')).not.toBe(criterionHash('abd'));
  });

  it('is six hex characters', () => {
    expect(criterionHash('anything at all')).toMatch(/^[0-9a-f]{6}$/);
  });
});

describe('effectiveStatus', () => {
  it('keeps verified when the hash still matches the text', () => {
    const c = crit({ verified_text_hash: criterionHash('the original text') });
    expect(effectiveStatus(c)).toBe('verified');
  });

  it('downgrades to not_verified when the text changed after verification', () => {
    const c = crit({ text: 'rewritten text', verified_text_hash: criterionHash('the original text') });
    expect(effectiveStatus(c)).toBe('not_verified');
  });

  it('downgrades to not_verified when no hash was recorded', () => {
    expect(effectiveStatus(crit({ verified_text_hash: undefined }))).toBe('not_verified');
  });

  it('leaves a failed criterion failed when the hash matches', () => {
    const c = crit({ status: 'failed', verified_text_hash: criterionHash('the original text') });
    expect(effectiveStatus(c)).toBe('failed');
  });

  it('never upgrades not_verified', () => {
    const c = crit({ status: 'not_verified', verified_text_hash: criterionHash('the original text') });
    expect(effectiveStatus(c)).toBe('not_verified');
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `npm test -- --run extension/src/store/hash.test.ts`
Expected: FAIL — cannot resolve `./hash`.

- [ ] **Step 4: Write the hash**

`extension/src/store/hash.ts`:

```ts
import type { Criterion, CriterionStatus } from './ticketSchema';

/**
 * FNV-1a over the criterion text, truncated to six hex chars. Not cryptographic
 * — it only has to notice that BA rewrote a criterion after QA verified it.
 */
export function criterionHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0').slice(0, 6);
}

/**
 * The status the board should trust. A criterion whose text changed since it was
 * verified has not been verified — same reasoning as NOT_VERIFIED itself.
 */
export function effectiveStatus(c: Criterion): CriterionStatus {
  if (c.status === 'not_verified') return 'not_verified';
  if (!c.verified_text_hash) return 'not_verified';
  return c.verified_text_hash === criterionHash(c.text) ? c.status : 'not_verified';
}
```

- [ ] **Step 5: Run it to verify it passes**

Run: `npm test -- --run extension/src/store/hash.test.ts`
Expected: PASS, 8 tests.

- [ ] **Step 6: Write the failing gate decision test**

`extension/src/store/gateDecision.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { gateDecision, HOLD_MESSAGES } from './gateDecision';
import type { RequirementsFile, Question, Criterion } from './ticketSchema';

function req(over: Partial<RequirementsFile> = {}): RequirementsFile {
  return {
    completeness: 'complete',
    criteria: [{ id: 'AC-1', text: 'it works', status: 'not_verified' }] as Criterion[],
    questions: [],
    ...over,
  };
}

function question(over: Partial<Question> = {}): Question {
  return {
    id: 'Q-1',
    asked_by: 'ba',
    asked_at: '2026-08-30T09:00:00.000Z',
    text: 'which one?',
    answer: 'this one',
    answered_at: '2026-08-30T09:05:00.000Z',
    ...over,
  };
}

describe('gateDecision', () => {
  it('advances when BA asserted completeness with criteria and no open questions', () => {
    expect(gateDecision(req())).toEqual({ kind: 'advance' });
  });

  it('advances when every question has been answered', () => {
    expect(gateDecision(req({ questions: [question(), question({ id: 'Q-2' })] })))
      .toEqual({ kind: 'advance' });
  });

  it('holds when requirements do not exist yet', () => {
    expect(gateDecision(null)).toEqual({ kind: 'hold', reason: 'no_requirements' });
  });

  it('holds when requirements could not be parsed', () => {
    expect(gateDecision('unparseable')).toEqual({ kind: 'hold', reason: 'unparseable' });
  });

  it('holds when there are no criteria', () => {
    expect(gateDecision(req({ criteria: [] }))).toEqual({ kind: 'hold', reason: 'no_criteria' });
  });

  it('holds when BA did not assert completeness', () => {
    expect(gateDecision(req({ completeness: 'needs_input' })))
      .toEqual({ kind: 'hold', reason: 'not_complete' });
  });

  it('holds when any question is unanswered', () => {
    const questions = [question(), question({ id: 'Q-2', answer: null, answered_at: null })];
    expect(gateDecision(req({ questions })))
      .toEqual({ kind: 'hold', reason: 'unanswered_questions' });
  });

  it('holds on a missing completeness field — silence never advances a ticket', () => {
    const bare = { criteria: req().criteria, questions: [] } as unknown as RequirementsFile;
    expect(gateDecision(bare)).toEqual({ kind: 'hold', reason: 'not_complete' });
  });

  it('holds when criteria is missing entirely rather than empty', () => {
    const bare = { completeness: 'complete', questions: [] } as unknown as RequirementsFile;
    expect(gateDecision(bare)).toEqual({ kind: 'hold', reason: 'no_criteria' });
  });

  it('has a human-readable message for every hold reason', () => {
    const reasons = [
      'no_requirements', 'unparseable', 'no_criteria', 'not_complete', 'unanswered_questions',
    ] as const;
    for (const r of reasons) {
      expect(HOLD_MESSAGES[r]).toBeTruthy();
    }
  });
});
```

- [ ] **Step 7: Run it to verify it fails**

Run: `npm test -- --run extension/src/store/gateDecision.test.ts`
Expected: FAIL — cannot resolve `./gateDecision`.

- [ ] **Step 8: Write the gate decision**

`extension/src/store/gateDecision.ts`:

```ts
import type { RequirementsFile } from './ticketSchema';

export type HoldReason =
  | 'no_requirements'
  | 'unparseable'
  | 'no_criteria'
  | 'not_complete'
  | 'unanswered_questions';

export type GateDecision =
  | { kind: 'hold'; reason: HoldReason }
  | { kind: 'advance' };

/** Shown on the board and in the modal. Foreman voice: states the fact, no apology. */
export const HOLD_MESSAGES: Record<HoldReason, string> = {
  no_requirements: 'BA has not run yet.',
  unparseable: 'Requirements could not be read.',
  no_criteria: 'BA produced no acceptance criteria.',
  not_complete: 'BA has not marked the requirements complete.',
  unanswered_questions: 'Questions are waiting on you.',
};

/**
 * Decides whether a ticket passes the design gate unattended.
 *
 * Advancing requires an explicit `completeness: complete` from BA. An absent or
 * missing field holds the ticket: silence is never consent, because the failure
 * this guards against is BA not asking when it should have.
 */
export function gateDecision(
  requirements: RequirementsFile | null | 'unparseable'
): GateDecision {
  if (requirements === null) return { kind: 'hold', reason: 'no_requirements' };
  if (requirements === 'unparseable') return { kind: 'hold', reason: 'unparseable' };

  const criteria = requirements.criteria;
  if (!Array.isArray(criteria) || criteria.length === 0) {
    return { kind: 'hold', reason: 'no_criteria' };
  }

  if (requirements.completeness !== 'complete') {
    return { kind: 'hold', reason: 'not_complete' };
  }

  const questions = Array.isArray(requirements.questions) ? requirements.questions : [];
  if (questions.some((q) => q.answer === null || q.answer === undefined)) {
    return { kind: 'hold', reason: 'unanswered_questions' };
  }

  return { kind: 'advance' };
}
```

- [ ] **Step 9: Run it to verify it passes**

Run: `npm test -- --run extension/src/store/gateDecision.test.ts`
Expected: PASS, 10 tests.

- [ ] **Step 10: Commit**

```bash
git add extension/src/store/ticketSchema.ts extension/src/store/hash.ts extension/src/store/gateDecision.ts extension/src/store/hash.test.ts extension/src/store/gateDecision.test.ts
git commit -m "feat: add ticket schema, staleness hashing, and the by-exception gate decision"
```

---

### Task 3: The ticket store

The only filesystem code in Foreman. Tested against a real temp directory rather than a mocked `fs`, because the behaviours that matter — atomic rename, directory creation, tolerating a half-written tree — are exactly what a mock would paper over.

**Files:**
- Create: `extension/src/store/ticketStore.ts`
- Test: `extension/src/store/ticketStore.test.ts`

**Interfaces:**
- Consumes: `parseFrontmatter`, `serializeFrontmatter`, `FrontmatterError`; `TicketFile`, `RequirementsFile`, `TicketRecord`, `GateRecord`; `gateDecision`; `GateVerdict` from `../board/types`.
- Produces, all taking the repo root as first argument:
  - `listTickets(root: string): Promise<TicketRecord[]>`
  - `readTicket(root: string, id: string): Promise<TicketRecord>`
  - `createTicket(root: string, input: { title: string; summary: string }): Promise<string>`
  - `writeRequirements(root: string, id: string, input: { completeness: 'complete' | 'needs_input'; criteria: Criterion[]; questions?: Question[]; context?: string }): Promise<void>`
  - `answerQuestion(root: string, id: string, questionId: string, answer: string): Promise<void>`
  - `setDesignGate(root: string, id: string, verdict: GateVerdict, reason?: string): Promise<void>`
  - `recallTicket(root: string, id: string, reason: string): Promise<void>`

- [ ] **Step 1: Write the failing test**

`extension/src/store/ticketStore.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  listTickets, readTicket, createTicket, writeRequirements,
  answerQuestion, setDesignGate, recallTicket,
} from './ticketStore';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'foreman-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('createTicket', () => {
  it('creates a ticket directory with a spine and returns the id', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: 'Export a session.' });
    expect(id).toMatch(/^FM-\d{3}$/);
    const rec = await readTicket(root, id);
    expect(rec.ticket.title).toBe('Add export');
    expect(rec.ticket.stage).toBe('intake');
    expect(rec.summary.trim()).toBe('Export a session.');
    expect(rec.requirements).toBeNull();
  });

  it('allocates sequential ids', async () => {
    const a = await createTicket(root, { title: 'One', summary: '' });
    const b = await createTicket(root, { title: 'Two', summary: '' });
    expect(b).not.toBe(a);
    expect(Number(b.slice(3))).toBeGreaterThan(Number(a.slice(3)));
  });
});

describe('listTickets', () => {
  it('returns an empty list when .foreman does not exist', async () => {
    expect(await listTickets(root)).toEqual([]);
  });

  it('lists every ticket directory', async () => {
    await createTicket(root, { title: 'One', summary: '' });
    await createTicket(root, { title: 'Two', summary: '' });
    const all = await listTickets(root);
    expect(all).toHaveLength(2);
    expect(all.map((t) => t.ticket.title).sort()).toEqual(['One', 'Two']);
  });

  it('reports a malformed ticket instead of throwing or dropping it', async () => {
    await mkdir(path.join(root, '.foreman', 'FM-900'), { recursive: true });
    await writeFile(path.join(root, '.foreman', 'FM-900', 'ticket.md'), 'no frontmatter here\n');
    const all = await listTickets(root);
    expect(all).toHaveLength(1);
    expect(all[0].malformed?.file).toContain('ticket.md');
    expect(all[0].malformed?.reason).toMatch(/frontmatter/i);
  });
});

describe('writeRequirements', () => {
  it('writes criteria and advances the ticket when BA asserts completeness', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }],
      questions: [],
      context: 'Some background.',
    });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.criteria).toHaveLength(1);
    expect(rec.ticket.gates.design).toMatchObject({ verdict: 'PASS', by: 'auto' });
    expect(rec.ticket.stage).toBe('dev');
  });

  it('holds the ticket at BA when a question is unanswered', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }],
      questions: [{
        id: 'Q-1', asked_by: 'ba', asked_at: '2026-08-30T09:00:00.000Z',
        text: 'which format?', answer: null, answered_at: null,
      }],
    });
    const rec = await readTicket(root, id);
    expect(rec.ticket.gates.design).toBeUndefined();
    expect(rec.ticket.stage).toBe('ba');
  });

  it('holds the ticket when BA did not assert completeness', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'needs_input',
      criteria: [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }],
    });
    const rec = await readTicket(root, id);
    expect(rec.ticket.stage).toBe('ba');
  });
});

describe('answerQuestion', () => {
  it('records the answer and advances once the last one is answered', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }],
      questions: [{
        id: 'Q-1', asked_by: 'ba', asked_at: '2026-08-30T09:00:00.000Z',
        text: 'which format?', answer: null, answered_at: null,
      }],
    });
    await answerQuestion(root, id, 'Q-1', 'Markdown.');
    const rec = await readTicket(root, id);
    expect(rec.requirements?.questions[0].answer).toBe('Markdown.');
    expect(rec.requirements?.questions[0].answered_at).toBeTruthy();
    expect(rec.ticket.gates.design).toMatchObject({ verdict: 'PASS', by: 'auto' });
    expect(rec.ticket.stage).toBe('dev');
  });

  it('rejects an unknown question id', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'needs_input',
      criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }],
    });
    await expect(answerQuestion(root, id, 'Q-9', 'nope')).rejects.toThrow(/Q-9/);
  });
});

describe('setDesignGate and recallTicket', () => {
  it('records a human approval distinctly from an auto one', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await setDesignGate(root, id, 'PASS');
    const rec = await readTicket(root, id);
    expect(rec.ticket.gates.design).toMatchObject({ verdict: 'PASS', by: 'human' });
  });

  it('requires a reason for a waiver', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await expect(setDesignGate(root, id, 'WAIVED')).rejects.toThrow(/reason/i);
    await setDesignGate(root, id, 'WAIVED', 'Spike only.');
    const rec = await readTicket(root, id);
    expect(rec.ticket.gates.design?.reason).toBe('Spike only.');
  });

  it('recall returns an advanced ticket to BA and records the reason', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }],
    });
    expect((await readTicket(root, id)).ticket.stage).toBe('dev');

    await recallTicket(root, id, 'Wrong scope.');
    const rec = await readTicket(root, id);
    expect(rec.ticket.stage).toBe('ba');
    expect(rec.ticket.gates.design).toBeUndefined();
    expect(rec.requirements?.completeness).toBe('needs_input');
  });
});

describe('write safety', () => {
  it('preserves unknown frontmatter keys across a write', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    const file = path.join(root, '.foreman', id, 'ticket.md');
    const original = await readFile(file, 'utf8');
    await writeFile(file, original.replace('---\n\n', '---\nexperimental_field: keep-me\n\n'));

    await setDesignGate(root, id, 'PASS');
    const after = await readFile(file, 'utf8');
    expect(after).toContain('experimental_field: keep-me');
  });

  it('leaves no temp files behind', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await setDesignGate(root, id, 'PASS');
    const { readdir } = await import('node:fs/promises');
    const entries = await readdir(path.join(root, '.foreman', id));
    expect(entries.filter((e) => e.includes('.tmp'))).toEqual([]);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- --run extension/src/store/ticketStore.test.ts`
Expected: FAIL — cannot resolve `./ticketStore`.

- [ ] **Step 3: Write the store**

`extension/src/store/ticketStore.ts`:

```ts
import { readFile, writeFile, rename, mkdir, readdir, access } from 'node:fs/promises';
import path from 'node:path';
import { parseFrontmatter, serializeFrontmatter, FrontmatterError } from './frontmatter';
import { gateDecision } from './gateDecision';
import type {
  TicketFile, RequirementsFile, TicketRecord, Criterion, Question, GateRecord,
} from './ticketSchema';
import type { GateVerdict, StageId } from '../board/types';

const DIR = '.foreman';
const TICKET = 'ticket.md';
const REQUIREMENTS = 'requirements.md';

const ticketDir = (root: string, id: string) => path.join(root, DIR, id);
const now = () => new Date().toISOString();

/** Write via temp file plus rename so a reader never sees a half-written ticket. */
async function writeAtomic(file: string, contents: string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(tmp, contents, 'utf8');
  await rename(tmp, file);
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function readTicketFile(root: string, id: string): Promise<TicketFile> {
  const raw = await readFile(path.join(ticketDir(root, id), TICKET), 'utf8');
  return parseFrontmatter<TicketFile>(raw).data;
}

async function writeTicketFile(root: string, id: string, data: TicketFile, body: string): Promise<void> {
  data.updated = now();
  await writeAtomic(path.join(ticketDir(root, id), TICKET), serializeFrontmatter(data, body));
}

export async function readTicket(root: string, id: string): Promise<TicketRecord> {
  const dir = ticketDir(root, id);

  let ticket: TicketFile;
  let summary: string;
  try {
    const raw = await readFile(path.join(dir, TICKET), 'utf8');
    const parsed = parseFrontmatter<TicketFile>(raw);
    ticket = parsed.data;
    summary = parsed.body;
  } catch (err) {
    if (err instanceof FrontmatterError) {
      return {
        ticket: { id, title: id, stage: 'intake', created: '', updated: '', gates: {}, retry: { attempt: 0, limit: 3 } },
        summary: '',
        requirements: null,
        malformed: { file: path.join(DIR, id, TICKET), reason: err.message },
      };
    }
    throw err;
  }

  let requirements: RequirementsFile | null = null;
  const reqPath = path.join(dir, REQUIREMENTS);
  if (await exists(reqPath)) {
    try {
      requirements = parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8')).data;
    } catch (err) {
      if (err instanceof FrontmatterError) {
        return {
          ticket, summary, requirements: null,
          malformed: { file: path.join(DIR, id, REQUIREMENTS), reason: err.message },
        };
      }
      throw err;
    }
  }

  return { ticket, summary, requirements };
}

export async function listTickets(root: string): Promise<TicketRecord[]> {
  const base = path.join(root, DIR);
  if (!(await exists(base))) return [];
  const entries = await readdir(base, { withFileTypes: true });
  const ids = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  return Promise.all(ids.map((id) => readTicket(root, id)));
}

export async function createTicket(
  root: string,
  input: { title: string; summary: string }
): Promise<string> {
  const base = path.join(root, DIR);
  await mkdir(base, { recursive: true });
  const entries = await readdir(base, { withFileTypes: true });
  const highest = entries
    .filter((e) => e.isDirectory() && /^FM-\d{3}$/.test(e.name))
    .reduce((max, e) => Math.max(max, Number(e.name.slice(3))), 0);
  const id = `FM-${String(highest + 1).padStart(3, '0')}`;

  const stamp = now();
  const ticket: TicketFile = {
    id,
    title: input.title,
    stage: 'intake',
    created: stamp,
    updated: stamp,
    gates: {},
    retry: { attempt: 0, limit: 3 },
  };
  await writeAtomic(
    path.join(ticketDir(root, id), TICKET),
    serializeFrontmatter(ticket, `\n${input.summary}\n`)
  );
  return id;
}

/**
 * Recompute stage from gate state. Stage is derived, never commanded, so this is
 * the only place a ticket moves.
 */
function deriveStage(ticket: TicketFile): StageId {
  const design = ticket.gates.design;
  if (!design) return ticket.stage === 'intake' ? 'ba' : ticket.stage;
  const passed = design.verdict === 'PASS' || design.verdict === 'WAIVED';
  if (!passed) return 'ba';
  return ticket.stage === 'ba' || ticket.stage === 'intake' ? 'dev' : ticket.stage;
}

/** Apply the gate decision after any write that could change it. */
async function reconcileGate(root: string, id: string): Promise<void> {
  const dir = ticketDir(root, id);
  const raw = await readFile(path.join(dir, TICKET), 'utf8');
  const { data: ticket, body } = parseFrontmatter<TicketFile>(raw);

  let requirements: RequirementsFile | null | 'unparseable' = null;
  const reqPath = path.join(dir, REQUIREMENTS);
  if (await exists(reqPath)) {
    try {
      requirements = parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8')).data;
    } catch {
      requirements = 'unparseable';
    }
  }

  // A human decision already on the gate is never overwritten by the automatic one.
  if (ticket.gates.design?.by === 'human') return;

  const decision = gateDecision(requirements);
  if (decision.kind === 'advance') {
    ticket.gates.design = { verdict: 'PASS', at: now(), by: 'auto' };
  } else {
    delete ticket.gates.design;
  }
  ticket.stage = deriveStage(ticket);
  await writeTicketFile(root, id, ticket, body);
}

export async function writeRequirements(
  root: string,
  id: string,
  input: {
    completeness: 'complete' | 'needs_input';
    criteria: Criterion[];
    questions?: Question[];
    context?: string;
  }
): Promise<void> {
  const file = path.join(ticketDir(root, id), REQUIREMENTS);

  let existing: Record<string, unknown> = {};
  let body = '';
  if (await exists(file)) {
    try {
      const parsed = parseFrontmatter<Record<string, unknown>>(await readFile(file, 'utf8'));
      existing = parsed.data;
      body = parsed.body;
    } catch {
      // A malformed file is replaced wholesale rather than blocking BA forever.
      existing = {};
    }
  }

  const data = {
    ...existing,
    completeness: input.completeness,
    criteria: input.criteria,
    questions: input.questions ?? (existing.questions as Question[] | undefined) ?? [],
  };
  const nextBody = input.context !== undefined ? `\n## Context\n\n${input.context}\n` : body;

  await writeAtomic(file, serializeFrontmatter(data, nextBody));
  await reconcileGate(root, id);
}

export async function answerQuestion(
  root: string,
  id: string,
  questionId: string,
  answer: string
): Promise<void> {
  const file = path.join(ticketDir(root, id), REQUIREMENTS);
  const { data, body } = parseFrontmatter<RequirementsFile>(await readFile(file, 'utf8'));

  const question = (data.questions ?? []).find((q) => q.id === questionId);
  if (!question) throw new Error(`No question ${questionId} on ticket ${id}`);

  question.answer = answer;
  question.answered_at = now();

  await writeAtomic(file, serializeFrontmatter(data, body));
  await reconcileGate(root, id);
}

export async function setDesignGate(
  root: string,
  id: string,
  verdict: GateVerdict,
  reason?: string
): Promise<void> {
  if (verdict === 'WAIVED' && !reason?.trim()) {
    throw new Error('A waived gate needs a reason.');
  }
  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );

  const record: GateRecord = { verdict, at: now(), by: 'human' };
  if (reason?.trim()) record.reason = reason.trim();
  ticket.gates.design = record;
  ticket.stage = deriveStage(ticket);

  await writeTicketFile(root, id, ticket, body);
}

export async function recallTicket(root: string, id: string, reason: string): Promise<void> {
  if (!reason.trim()) throw new Error('A recall needs a reason.');
  const dir = ticketDir(root, id);

  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );
  delete ticket.gates.design;
  ticket.stage = 'ba';
  ticket.recall_reason = reason.trim();
  await writeTicketFile(root, id, ticket, body);

  // Reopen requirements so BA is asked to revise rather than re-assert completeness.
  const reqPath = path.join(dir, REQUIREMENTS);
  if (await exists(reqPath)) {
    const parsed = parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8'));
    parsed.data.completeness = 'needs_input';
    await writeAtomic(reqPath, serializeFrontmatter(parsed.data, parsed.body));
  }
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `npm test -- --run extension/src/store/ticketStore.test.ts`
Expected: PASS, 13 tests.

- [ ] **Step 5: Commit**

```bash
git add extension/src/store/ticketStore.ts extension/src/store/ticketStore.test.ts
git commit -m "feat: add the .foreman ticket store with atomic writes and derived stage"
```

---

### Task 4: The backend module

Wires the store to MCP tools. Every tool is registered — see the spec's correction — and the four withheld ones are marked in code so the roles plan knows exactly which to deny.

**Files:**
- Create: `extension/src/backend.ts`
- Create: `extension/vite.backend.config.ts`
- Modify: `extension/manifest.json`
- Modify: `extension/package.json`
- Test: `extension/src/backend.test.ts`

**Interfaces:**
- Consumes: every exported function from `./store/ticketStore`.
- Produces: `export async function activate(ctx: ActivateCtx)` returning `{ methods }`; `export const TOOL_DESCRIPTORS`; `export const WITHHELD_FROM_AGENTS: readonly string[]`.

- [ ] **Step 1: Write the failing test**

`extension/src/backend.test.ts`:

```ts
import { describe, it, expect, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { activate, TOOL_DESCRIPTORS, WITHHELD_FROM_AGENTS } from './backend';

async function start() {
  const root = await mkdtemp(path.join(tmpdir(), 'foreman-be-'));
  const registerMcpTools = vi.fn(async () => ({ registered: [] as string[] }));
  const mod = await activate({
    services: {
      workspacePath: root,
      extensionPath: '/ext',
      dataDir: path.join(root, '.data'),
      log: () => {},
      registerMcpTools,
    },
  });
  return { root, mod, registerMcpTools };
}

describe('backend module', () => {
  it('registers every declared tool', async () => {
    const { root, registerMcpTools } = await start();
    const registered = registerMcpTools.mock.calls[0][0].map((t: { name: string }) => t.name);
    expect(registered.sort()).toEqual(TOOL_DESCRIPTORS.map((t) => t.name).sort());
    await rm(root, { recursive: true, force: true });
  });

  it('exposes a method for every registered tool name', async () => {
    const { root, mod } = await start();
    for (const t of TOOL_DESCRIPTORS) {
      expect(typeof mod.methods[t.name]).toBe('function');
    }
    await rm(root, { recursive: true, force: true });
  });

  it('registers the withheld tools too, because the panel must reach them', async () => {
    const { root, registerMcpTools } = await start();
    const registered = registerMcpTools.mock.calls[0][0].map((t: { name: string }) => t.name);
    for (const name of WITHHELD_FROM_AGENTS) {
      expect(registered).toContain(name);
    }
    await rm(root, { recursive: true, force: true });
  });

  it('names exactly the four tools the roles plan must deny to agents', async () => {
    expect([...WITHHELD_FROM_AGENTS].sort()).toEqual(
      ['advance_stage', 'answer_question', 'recall_ticket', 'set_design_gate']
    );
  });

  it('creates and lists a ticket end to end', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'Add export', summary: 'Export it.' });
    const { tickets } = await mod.methods.list_tickets({});
    expect(tickets).toHaveLength(1);
    expect(tickets[0].ticket.id).toBe(id);
    await rm(root, { recursive: true, force: true });
  });

  it('surfaces a store error as a thrown error rather than a silent success', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.get_ticket({ id: 'FM-999' })).rejects.toThrow();
    await rm(root, { recursive: true, force: true });
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- --run extension/src/backend.test.ts`
Expected: FAIL — cannot resolve `./backend`.

- [ ] **Step 3: Write the backend module**

`extension/src/backend.ts`:

```ts
/**
 * Foreman — backend module.
 *
 * Runs in an Electron utility process. It is the only writer of `.foreman/`,
 * which lives in the user's repo (NOT `dataDir` — that is for machine-local
 * rebuildable state and must never hold tickets).
 *
 * Every tool below is registered with the host. Registration is NOT a security
 * boundary: `callBackendTool` can only reach registered tools, so the panel
 * requires registration, and anything the panel can call an agent could call
 * too. The tools in WITHHELD_FROM_AGENTS are withheld by the role subagents'
 * tool allowlists and a PreToolUse hook, not by hiding them here.
 */
import {
  listTickets, readTicket, createTicket, writeRequirements,
  answerQuestion, setDesignGate, recallTicket,
} from './store/ticketStore';
import type { Criterion, Question } from './store/ticketSchema';
import type { GateVerdict } from './board/types';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface ActivateCtx {
  services: {
    workspacePath: string;
    extensionPath: string;
    dataDir: string;
    log: (level: LogLevel, message: string, data?: unknown) => void;
    registerMcpTools: (
      tools: Array<{
        name: string;
        description?: string;
        inputSchema?: unknown;
        voiceAgent?: boolean;
        scope?: 'global' | 'editor';
      }>
    ) => Promise<{ registered: string[] }>;
  };
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object' as const, properties, required,
});
const str = (description: string) => ({ type: 'string', description });

export const TOOL_DESCRIPTORS = [
  { name: 'list_tickets', description: 'List every Foreman ticket with its gate state.', inputSchema: obj({}) },
  { name: 'get_ticket', description: 'Read one ticket: summary, criteria, questions, gates.', inputSchema: obj({ id: str('Ticket id, e.g. FM-003') }, ['id']) },
  { name: 'create_ticket', description: 'Create a ticket at Intake.', inputSchema: obj({ title: str('Short title'), summary: str('What is being asked for') }, ['title']) },
  { name: 'write_requirements', description: 'Write acceptance criteria, open questions, and whether the requirements are complete.', inputSchema: obj({ id: str('Ticket id'), completeness: str('complete | needs_input'), criteria: { type: 'array', description: 'Acceptance criteria' }, questions: { type: 'array', description: 'Open questions' }, context: str('Background prose') }, ['id', 'completeness', 'criteria']) },
  { name: 'answer_question', description: 'Answer one open question on a ticket.', inputSchema: obj({ id: str('Ticket id'), question_id: str('Question id, e.g. Q-1'), answer: str('The answer') }, ['id', 'question_id', 'answer']) },
  { name: 'set_design_gate', description: 'Record a human decision on the design gate.', inputSchema: obj({ id: str('Ticket id'), verdict: str('PASS | CONCERNS | FAIL | WAIVED'), reason: str('Required for WAIVED') }, ['id', 'verdict']) },
  { name: 'recall_ticket', description: 'Send a ticket back to BA with a reason.', inputSchema: obj({ id: str('Ticket id'), reason: str('Why it is coming back') }, ['id', 'reason']) },
  { name: 'advance_stage', description: 'Recompute a ticket stage from its gate state.', inputSchema: obj({ id: str('Ticket id') }, ['id']) },
] as const;

/**
 * Tools no agent may call. Enforced in the roles plan by omitting them from each
 * subagent's `tools:` allowlist and denying them in a PreToolUse hook. Listed
 * here so that enforcement has a single source of truth to assert against.
 */
export const WITHHELD_FROM_AGENTS = [
  'answer_question',
  'set_design_gate',
  'recall_ticket',
  'advance_stage',
] as const;

export async function activate(ctx: ActivateCtx) {
  const { workspacePath, log, registerMcpTools } = ctx.services;

  await registerMcpTools(
    TOOL_DESCRIPTORS.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
      voiceAgent: false,
      scope: 'global' as const,
    }))
  );
  log('info', `[foreman] store ready at ${workspacePath}/.foreman`);

  return {
    methods: {
      list_tickets: async () => ({ tickets: await listTickets(workspacePath) }),

      get_ticket: async (p: { id?: string }) => {
        if (!p?.id) throw new Error('id is required');
        return await readTicket(workspacePath, p.id);
      },

      create_ticket: async (p: { title?: string; summary?: string }) => {
        if (!p?.title) throw new Error('title is required');
        return { id: await createTicket(workspacePath, { title: p.title, summary: p.summary ?? '' }) };
      },

      write_requirements: async (p: {
        id?: string;
        completeness?: string;
        criteria?: Criterion[];
        questions?: Question[];
        context?: string;
      }) => {
        if (!p?.id) throw new Error('id is required');
        if (p.completeness !== 'complete' && p.completeness !== 'needs_input') {
          throw new Error("completeness must be 'complete' or 'needs_input'");
        }
        await writeRequirements(workspacePath, p.id, {
          completeness: p.completeness,
          criteria: p.criteria ?? [],
          questions: p.questions,
          context: p.context,
        });
        return { ok: true };
      },

      answer_question: async (p: { id?: string; question_id?: string; answer?: string }) => {
        if (!p?.id || !p?.question_id) throw new Error('id and question_id are required');
        if (!p.answer?.trim()) throw new Error('answer is required');
        await answerQuestion(workspacePath, p.id, p.question_id, p.answer);
        return { ok: true };
      },

      set_design_gate: async (p: { id?: string; verdict?: string; reason?: string }) => {
        if (!p?.id) throw new Error('id is required');
        await setDesignGate(workspacePath, p.id, p.verdict as GateVerdict, p.reason);
        return { ok: true };
      },

      recall_ticket: async (p: { id?: string; reason?: string }) => {
        if (!p?.id) throw new Error('id is required');
        await recallTicket(workspacePath, p.id, p.reason ?? '');
        return { ok: true };
      },

      advance_stage: async (p: { id?: string }) => {
        if (!p?.id) throw new Error('id is required');
        // Reconciliation happens on every requirements write; this re-runs it on demand.
        const rec = await readTicket(workspacePath, p.id);
        return { stage: rec.ticket.stage };
      },
    },
  };
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `npm test -- --run extension/src/backend.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Add the backend build config**

`extension/vite.backend.config.ts`:

```ts
import { defineConfig } from 'vite';
import { resolve } from 'path';
import { builtinModules } from 'module';

// Backend module bundle. Runs in an Electron utility process (Node), loaded by
// the host's backend bootstrap via dynamic import. Everything except Node
// builtins is bundled in, so the utility process resolves nothing at runtime.
export default defineConfig({
  mode: 'production',
  build: {
    lib: {
      entry: resolve(__dirname, 'src/backend.ts'),
      formats: ['es'],
      fileName: () => 'backend.js',
    },
    rollupOptions: {
      external: [/^node:/, ...builtinModules, /^@nimbalyst\//],
      output: { inlineDynamicImports: true },
    },
    target: 'node18',
    outDir: 'dist',
    // Do NOT wipe dist — vite.config.ts emits index.js here.
    emptyOutDir: false,
    sourcemap: true,
    minify: false,
  },
});
```

- [ ] **Step 6: Declare the backend module in the manifest**

In `extension/manifest.json`, add `backendModules` inside `contributions`, as a sibling of `panels` and `themes`:

```json
    "backendModules": [
      {
        "id": "foreman-store",
        "entry": "dist/backend.js",
        "runtime": "utility-process",
        "permissions": ["workspace-files", "mcp-server-register"],
        "enablement": {
          "default": "enabled",
          "promptOn": "firstUse",
          "purpose": "Read and write Foreman tickets in this project's .foreman directory, and expose them to the BA, Engineer, and QA agents."
        }
      }
    ]
```

- [ ] **Step 7: Build both bundles**

In `extension/package.json`, change the `build` script:

```json
    "build": "vite build && vite build --config vite.backend.config.ts",
```

Then:

```bash
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build
ls dist/
```

Expected: `dist/index.js`, `dist/index.css`, and `dist/backend.js` all present.

- [ ] **Step 8: Commit**

```bash
git add extension/src/backend.ts extension/src/backend.test.ts extension/vite.backend.config.ts extension/manifest.json extension/package.json
git commit -m "feat: add the Foreman backend module exposing the store as MCP tools"
```

---

### Task 5: The panel client

The panel cannot call the backend through `PanelHost` — `callBackendTool` lives on `ExtensionServices.ai`, reached only from `activate(context)`. This task captures it once and hands the board a typed client.

**Files:**
- Modify: `extension/src/host.d.ts`
- Create: `extension/src/board/foremanClient.ts`
- Modify: `extension/src/index.tsx`
- Test: `extension/src/board/foremanClient.test.ts`

**Interfaces:**
- Consumes: `TicketRecord` from `../store/ticketSchema`.
- Produces: `setForemanServices(services: ForemanServices | null): void`; `listTickets(): Promise<TicketRecord[]>`; `getTicket(id): Promise<TicketRecord>`; `answerQuestion(id, questionId, answer): Promise<void>`; `setDesignGate(id, verdict, reason?): Promise<void>`; `recallTicket(id, reason): Promise<void>`; `createTicket(title, summary): Promise<string>`; `class ForemanBackendUnavailable extends Error`.

- [ ] **Step 1: Extend the host contract**

Append to `extension/src/host.d.ts`:

```ts
/**
 * The slice of ExtensionServices Foreman uses. `callBackendTool` is NOT on
 * PanelHost — it lives here, and the panel only reaches it because index.tsx
 * captures this object during activate(). Tool names are namespaced by the host
 * as `foreman.<tool>`.
 */
export interface ForemanServices {
  ai?: {
    callBackendTool(
      toolName: string,
      args?: Record<string, unknown>,
      workspacePath?: string
    ): Promise<unknown>;
  };
}

export interface ExtensionContextLike {
  services: ForemanServices;
}
```

- [ ] **Step 2: Write the failing test**

`extension/src/board/foremanClient.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  setForemanServices, listTickets, answerQuestion, setDesignGate,
  ForemanBackendUnavailable,
} from './foremanClient';

beforeEach(() => setForemanServices(null));

describe('foremanClient', () => {
  it('throws a typed error when activate never supplied services', async () => {
    await expect(listTickets()).rejects.toBeInstanceOf(ForemanBackendUnavailable);
  });

  it('throws a typed error when the ai service is missing', async () => {
    setForemanServices({});
    await expect(listTickets()).rejects.toBeInstanceOf(ForemanBackendUnavailable);
  });

  it('namespaces tool names with foreman.', async () => {
    const callBackendTool = vi.fn(async () => ({ tickets: [] }));
    setForemanServices({ ai: { callBackendTool } });
    await listTickets();
    expect(callBackendTool).toHaveBeenCalledWith('foreman.list_tickets', {});
  });

  it('unwraps the tickets array', async () => {
    const callBackendTool = vi.fn(async () => ({ tickets: [{ ticket: { id: 'FM-001' } }] }));
    setForemanServices({ ai: { callBackendTool } });
    const out = await listTickets();
    expect(out).toHaveLength(1);
  });

  it('passes answer arguments through in the shape the tool expects', async () => {
    const callBackendTool = vi.fn(async () => ({ ok: true }));
    setForemanServices({ ai: { callBackendTool } });
    await answerQuestion('FM-003', 'Q-1', 'Markdown.');
    expect(callBackendTool).toHaveBeenCalledWith('foreman.answer_question', {
      id: 'FM-003', question_id: 'Q-1', answer: 'Markdown.',
    });
  });

  it('surfaces a backend error rather than swallowing it', async () => {
    const callBackendTool = vi.fn(async () => { throw new Error('module not running'); });
    setForemanServices({ ai: { callBackendTool } });
    await expect(setDesignGate('FM-003', 'PASS')).rejects.toThrow(/module not running/);
  });
});
```

- [ ] **Step 3: Run it to verify it fails**

Run: `npm test -- --run extension/src/board/foremanClient.test.ts`
Expected: FAIL — cannot resolve `./foremanClient`.

- [ ] **Step 4: Write the client**

`extension/src/board/foremanClient.ts`:

```ts
import type { ForemanServices } from '../host';
import type { TicketRecord } from '../store/ticketSchema';
import type { GateVerdict } from './types';

/** Raised when the backend module is not reachable, so the board can say so plainly. */
export class ForemanBackendUnavailable extends Error {
  constructor() {
    super('The Foreman store is not running.');
    this.name = 'ForemanBackendUnavailable';
  }
}

let services: ForemanServices | null = null;

/** Called once from activate(). The panel has no other route to callBackendTool. */
export function setForemanServices(next: ForemanServices | null): void {
  services = next;
}

async function call<T>(tool: string, args: Record<string, unknown> = {}): Promise<T> {
  const ai = services?.ai;
  if (!ai?.callBackendTool) throw new ForemanBackendUnavailable();
  return (await ai.callBackendTool(`foreman.${tool}`, args)) as T;
}

export async function listTickets(): Promise<TicketRecord[]> {
  const res = await call<{ tickets: TicketRecord[] }>('list_tickets');
  return res?.tickets ?? [];
}

export async function getTicket(id: string): Promise<TicketRecord> {
  return await call<TicketRecord>('get_ticket', { id });
}

export async function createTicket(title: string, summary: string): Promise<string> {
  const res = await call<{ id: string }>('create_ticket', { title, summary });
  return res.id;
}

export async function answerQuestion(
  id: string,
  questionId: string,
  answer: string
): Promise<void> {
  await call('answer_question', { id, question_id: questionId, answer });
}

export async function setDesignGate(
  id: string,
  verdict: GateVerdict,
  reason?: string
): Promise<void> {
  await call('set_design_gate', { id, verdict, ...(reason ? { reason } : {}) });
}

export async function recallTicket(id: string, reason: string): Promise<void> {
  await call('recall_ticket', { id, reason });
}
```

- [ ] **Step 5: Run it to verify it passes**

Run: `npm test -- --run extension/src/board/foremanClient.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 6: Capture services during activate**

Replace `extension/src/index.tsx`:

```tsx
import { BoardPanel } from './board/BoardPanel';
import { useTickets } from './board/useTickets';
import { setForemanServices } from './board/foremanClient';
import type { ForemanPanelProps, ExtensionContextLike } from './host';

function ForemanBoard({ host }: ForemanPanelProps) {
  const { tickets, error, reload } = useTickets(host);
  return <BoardPanel host={host} tickets={tickets} error={error} onRetry={reload} />;
}

export async function activate(context: ExtensionContextLike) {
  // The only route from the panel to the backend module: PanelHost has no
  // callBackendTool, so capture the services object here and hand it to the client.
  setForemanServices(context?.services ?? null);
}

export async function deactivate() {
  setForemanServices(null);
}

export const panels = {
  board: { component: ForemanBoard },
};
```

- [ ] **Step 7: Commit**

```bash
git add extension/src/board/foremanClient.ts extension/src/board/foremanClient.test.ts extension/src/host.d.ts extension/src/index.tsx
git commit -m "feat: add the panel-side Foreman client over callBackendTool"
```

---

### Task 6: The board reads from the store

Replaces the browser-storage board with one backed by files, and gives it the two states it can now be in that it could not before: the store is down, or a ticket is malformed.

**Files:**
- Rewrite: `extension/src/board/useTickets.ts`
- Rewrite: `extension/src/board/useTickets.test.ts`
- Modify: `extension/src/board/BoardPanel.tsx`
- Modify: `extension/src/board/StageColumn.tsx`
- Modify: `extension/src/board/TicketCard.tsx`
- Modify: `extension/src/styles/board.css`
- Modify: `extension/src/board/BoardPanel.test.tsx`

**Interfaces:**
- Consumes: `listTickets`, `ForemanBackendUnavailable` from `./foremanClient`; `TicketRecord` from `../store/ticketSchema`; `effectiveStatus` from `../store/hash`.
- Produces: `useTickets(host): { tickets: TicketRecord[]; error: string | null; reload: () => void }`; `<BoardPanel host tickets error onRetry />`.

- [ ] **Step 1: Write the failing hook test**

Replace `extension/src/board/useTickets.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useTickets } from './useTickets';
import { setForemanServices } from './foremanClient';
import type { ForemanHost } from '../host';

const host = { workspacePath: '/tmp/project' } as unknown as ForemanHost;

function withBackend(impl: () => Promise<unknown>) {
  const callBackendTool = vi.fn(impl);
  setForemanServices({ ai: { callBackendTool } });
  return callBackendTool;
}

beforeEach(() => setForemanServices(null));

const rec = (id: string) => ({
  ticket: { id, title: id, stage: 'ba', created: '', updated: '', gates: {}, retry: { attempt: 0, limit: 3 } },
  summary: '', requirements: null,
});

describe('useTickets', () => {
  it('loads tickets from the store', async () => {
    withBackend(async () => ({ tickets: [rec('FM-001')] }));
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.tickets).toHaveLength(1));
    expect(result.current.error).toBeNull();
  });

  it('reports the store being unavailable instead of showing an empty board', async () => {
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.error).toMatch(/not running/i));
    expect(result.current.tickets).toEqual([]);
  });

  it('reports a backend error message', async () => {
    withBackend(async () => { throw new Error('permission denied'); });
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.error).toMatch(/permission denied/));
  });

  it('reloads on demand and clears a previous error', async () => {
    let fail = true;
    withBackend(async () => {
      if (fail) throw new Error('permission denied');
      return { tickets: [rec('FM-001')] };
    });
    const { result } = renderHook(() => useTickets(host));
    await waitFor(() => expect(result.current.error).toBeTruthy());

    fail = false;
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.error).toBeNull());
    expect(result.current.tickets).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test -- --run extension/src/board/useTickets.test.ts`
Expected: FAIL — the current hook takes no backend and returns no `error`.

- [ ] **Step 3: Rewrite the hook**

`extension/src/board/useTickets.ts`:

```ts
import { useCallback, useEffect, useState } from 'react';
import { listTickets } from './foremanClient';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../store/ticketSchema';

/**
 * Tickets come from `.foreman/` via the backend module. There is no local copy:
 * the files are the source of truth, so the board never has state the store
 * disagrees with.
 */
export function useTickets(host: ForemanHost) {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const next = await listTickets();
        if (cancelled) return;
        setTickets(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setTickets([]);
        setError((err as Error).message);
      }
    })();
    return () => { cancelled = true; };
  }, [host, nonce]);

  return { tickets, error, reload };
}
```

- [ ] **Step 4: Run it to verify it passes**

Run: `npm test -- --run extension/src/board/useTickets.test.ts`
Expected: PASS, 4 tests.

- [ ] **Step 5: Write the failing board test**

Replace the contents of `extension/src/board/BoardPanel.test.tsx` with:

```tsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BoardPanel } from './BoardPanel';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../store/ticketSchema';

const host = { workspacePath: '/tmp/project' } as unknown as ForemanHost;

function rec(over: Partial<TicketRecord['ticket']> = {}, extra: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-001', title: 'Add session export', stage: 'dev',
      created: '', updated: '', gates: {}, retry: { attempt: 0, limit: 3 }, ...over,
    },
    summary: '', requirements: null, ...extra,
  };
}

describe('BoardPanel', () => {
  it('renders all five stage columns in pipeline order', () => {
    render(<BoardPanel host={host} tickets={[rec()]} error={null} onRetry={() => {}} />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent))
      .toEqual(['Intake', 'BA', 'Dev', 'QA', 'Review']);
  });

  it('places a ticket in its own stage column', () => {
    render(<BoardPanel host={host} tickets={[rec()]} error={null} onRetry={() => {}} />);
    expect(screen.getByTestId('column-dev')).toHaveTextContent('Add session export');
  });

  it('marks an auto-advanced gate so it is not mistaken for one you approved', () => {
    const t = rec({ gates: { design: { verdict: 'PASS', at: '', by: 'auto' } } });
    render(<BoardPanel host={host} tickets={[t]} error={null} onRetry={() => {}} />);
    expect(screen.getByTestId('ticket-FM-001')).toHaveAttribute('data-gate-by', 'auto');
  });

  it('shows a malformed ticket with its file and reason rather than dropping it', () => {
    const t = rec({}, { malformed: { file: '.foreman/FM-001/ticket.md', reason: 'Invalid YAML: bad indent' } });
    render(<BoardPanel host={host} tickets={[t]} error={null} onRetry={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    expect(card).toHaveTextContent('.foreman/FM-001/ticket.md');
    expect(card).toHaveTextContent('Invalid YAML: bad indent');
  });

  it('shows a store banner with a working retry instead of an empty board', async () => {
    const onRetry = vi.fn();
    render(<BoardPanel host={host} tickets={[]} error="The Foreman store is not running." onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The Foreman store is not running.');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalled();
  });

  it('scopes everything under foreman-root so no host chrome is touched', () => {
    const { container } = render(<BoardPanel host={host} tickets={[]} error={null} onRetry={() => {}} />);
    expect(container.firstElementChild).toHaveClass('foreman-root');
  });
});
```

- [ ] **Step 6: Run it to verify it fails**

Run: `npm test -- --run extension/src/board/BoardPanel.test.tsx`
Expected: FAIL — `BoardPanel` does not accept `error`/`onRetry`, and cards do not carry `data-gate-by`.

- [ ] **Step 7: Update the three components**

`extension/src/board/TicketCard.tsx` — replace the file:

```tsx
import { ChipTag } from './Chip';
import { GateStamp } from './GateStamp';
import { effectiveStatus } from '../store/hash';
import type { TicketRecord } from '../store/ticketSchema';
import type { Chip } from './types';

/** Derive the card's chips from what the files actually contain. */
function chipsFor(record: TicketRecord): Chip[] {
  const chips: Chip[] = [];
  if (record.requirements) chips.push({ kind: 'requirements', path: 'requirements.md' });
  const retry = record.ticket.retry;
  if (retry && retry.attempt > 0) {
    chips.push({ kind: 'retry', attempt: retry.attempt, limit: retry.limit });
  }
  return chips;
}

export function TicketCard({
  record,
  onOpen,
}: {
  record: TicketRecord;
  onOpen: (id: string) => void;
}) {
  const { ticket, malformed } = record;
  const retry = ticket.retry ?? { attempt: 0, limit: 3 };
  const exhausted = retry.attempt >= retry.limit && retry.attempt > 0;
  const gate = ticket.gates?.verdict ?? ticket.gates?.design;
  const unverified =
    record.requirements?.criteria?.some((c) => effectiveStatus(c) === 'not_verified') ?? false;

  return (
    <article
      className="foreman-ticket"
      data-testid={`ticket-${ticket.id}`}
      data-exhausted={exhausted ? 'true' : 'false'}
      data-gate-by={gate?.by ?? 'none'}
      data-malformed={malformed ? 'true' : 'false'}
      tabIndex={0}
      role="button"
      onClick={() => onOpen(ticket.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(ticket.id);
        }
      }}
    >
      <header className="foreman-ticket__head">
        <span className="foreman-ticket__id">{ticket.id}</span>
        {gate && !malformed ? <GateStamp verdict={gate.verdict} /> : null}
      </header>

      {malformed ? (
        <>
          <h4 className="foreman-ticket__title">Could not read this ticket</h4>
          <p className="foreman-ticket__error">{malformed.file}</p>
          <p className="foreman-ticket__error">{malformed.reason}</p>
        </>
      ) : (
        <>
          <h4 className="foreman-ticket__title">{ticket.title}</h4>
          <footer className="foreman-ticket__chips">
            {chipsFor(record).map((c, i) => (
              <ChipTag key={`${c.kind}-${i}`} chip={c} />
            ))}
            {unverified ? <span className="foreman-chip" data-kind="unverified">UNVERIFIED</span> : null}
          </footer>
        </>
      )}
    </article>
  );
}
```

`extension/src/board/StageColumn.tsx` — replace the file:

```tsx
import { TicketCard } from './TicketCard';
import type { Stage } from './stages';
import type { TicketRecord } from '../store/ticketSchema';

export function StageColumn({
  stage,
  tickets,
  onOpen,
}: {
  stage: Stage;
  tickets: TicketRecord[];
  onOpen: (id: string) => void;
}) {
  return (
    <section className="foreman-column" data-testid={`column-${stage.id}`}>
      <div className="foreman-column__head">
        <h3 className="foreman-column__name">{stage.label}</h3>
        <span className="foreman-column__count">{tickets.length}</span>
      </div>
      {tickets.length === 0 ? (
        <p className="foreman-column__empty">{stage.empty}</p>
      ) : (
        tickets.map((t) => <TicketCard key={t.ticket.id} record={t} onOpen={onOpen} />)
      )}
    </section>
  );
}
```

`extension/src/board/BoardPanel.tsx` — replace the file:

```tsx
import { STAGES, gateAfter } from './stages';
import { StageColumn } from './StageColumn';
import { GateThreshold } from './GateThreshold';
import { Masthead } from './Masthead';
import type { ForemanHost } from '../host';
import type { TicketRecord } from '../store/ticketSchema';
import '../styles/board.css';

/** A ticket is held when it sits at a stage with a gate that has not passed. */
function isHeld(record: TicketRecord): boolean {
  const gate = gateAfter(record.ticket.stage);
  if (!gate) return false;
  const recorded = record.ticket.gates?.[gate.id];
  if (!recorded) return true;
  return recorded.verdict !== 'PASS' && recorded.verdict !== 'WAIVED';
}

export function BoardPanel({
  host,
  tickets,
  error,
  onRetry,
}: {
  host: ForemanHost;
  tickets: TicketRecord[];
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <div className="foreman-root">
      <Masthead
        workspaceName={host.workspacePath.split('/').filter(Boolean).pop() ?? 'Project'}
        open={tickets.length}
        blocked={tickets.filter(isHeld).length}
      />

      {error ? (
        <div className="foreman-banner" role="alert">
          <span>{error}</span>
          <button type="button" className="foreman-banner__action" onClick={onRetry}>
            Retry
          </button>
        </div>
      ) : null}

      <div className="foreman-board">
        {STAGES.map((stage) => {
          const inStage = tickets.filter((t) => t.ticket.stage === stage.id);
          const gate = gateAfter(stage.id);
          return (
            <div key={stage.id} style={{ display: 'contents' }}>
              <StageColumn stage={stage} tickets={inStage} onOpen={() => {}} />
              {gate ? (
                <GateThreshold gate={gate} count={inStage.filter(isHeld).length} />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
```

- [ ] **Step 8: Add the new styles**

Append to `extension/src/styles/board.css`:

```css
.foreman-banner {
  display: flex;
  align-items: center;
  gap: var(--fm-gap-card);
  padding: var(--fm-gap-tight) var(--fm-gap-column);
  background: var(--nim-bg-tertiary);
  border-bottom: var(--fm-rule);
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-error);
}

.foreman-banner__action {
  margin-left: auto;
  padding: 2px 10px;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-text);
  background: transparent;
  border: var(--fm-rule);
  border-radius: var(--fm-radius);
  cursor: pointer;
}

.foreman-banner__action:hover {
  background: var(--nim-bg-hover);
}

.foreman-ticket[data-malformed='true'] {
  border-left-color: var(--nim-error);
  background: var(--nim-bg-tertiary);
}

.foreman-ticket__error {
  margin: 0;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-error);
  word-break: break-all;
}

/* An unattended pass is legible as such: lighter, and annotated. */
.foreman-ticket[data-gate-by='auto'] .foreman-stamp {
  opacity: 0.6;
}

.foreman-ticket[data-gate-by='auto'] .foreman-stamp::after {
  content: ' auto';
  font-size: 0.85em;
  letter-spacing: 0;
}

.foreman-chip[data-kind='unverified'] {
  color: var(--nim-error);
  border-color: var(--nim-error);
}
```

- [ ] **Step 9: Run the full suite and typecheck**

```bash
npm test -- --run
npm run typecheck
```

Expected: all tests pass. The old `TicketCard.test.tsx` will fail because the card now takes a `record` rather than a `ticket` — update its fixtures to the `TicketRecord` shape used in `BoardPanel.test.tsx`, keeping every existing assertion about stamps, retry chips, exhaustion, click, and keyboard.

- [ ] **Step 10: Verify in the running app**

```bash
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build
```

Relaunch Nimbalyst with `env -u ELECTRON_RUN_AS_NODE npx electron-vite dev` from `packages/electron` (the variable is set in VS Code terminals and makes Electron run as plain Node). Then, in a project directory:

```bash
mkdir -p .foreman/FM-001
cat > .foreman/FM-001/ticket.md <<'EOF'
---
id: FM-001
title: Add session export
stage: ba
created: 2026-08-30T09:00:00.000Z
updated: 2026-08-30T09:00:00.000Z
gates: {}
retry: { attempt: 0, limit: 3 }
---

Export a session as markdown.
EOF
```

Expected: the ticket appears in the BA column. Deleting `.foreman/` and reopening shows five empty columns, not an error. Corrupting the frontmatter shows the card in its malformed state naming the file.

- [ ] **Step 11: Commit**

```bash
git add extension/src/board extension/src/styles/board.css
git commit -m "feat: board reads tickets from the .foreman store"
```

---

## What this plan deliberately leaves out

- **`ask_question`, `write_impl_notes`, `write_test_report`** — declared in the spec's contract but not built here, because nothing calls them until agents exist. They land with the roles.
- **The ticket modal** — Plan 3. This plan ends with the board rendering real tickets; the modal is where a held ticket gets resolved.
- **Gate enforcement** — the four withheld tools are named in `WITHHELD_FROM_AGENTS` and asserted on, but nothing enforces the withholding until the role subagents and the `PreToolUse` hook exist. Until then any session can call them.
- **The host patch for launching into Foreman** — independent of this plan, can land any time.
- **Watching `.foreman/` for external changes** — the board loads on mount and on `reload()`. A file changed by an agent while the board is open needs a manual retry. Live watching is worth adding once agents actually write during a session.

## Self-Review

**Spec coverage.** Task 1 covers the frontmatter format and unknown-key preservation; Task 2 the schema, staleness hashing, and the gate decision including the "silence never advances" rule; Task 3 the store, atomic writes, derived stage, waiver reasons, and recall; Task 4 the backend module, the registered contract, and `WITHHELD_FROM_AGENTS`; Task 5 the panel route to `callBackendTool` that the spec's correction section identified; Task 6 the board projection, the malformed state, the store-down banner, and the auto-advance annotation. Deliberately deferred and listed above: three agent-facing write tools, the modal, enforcement, the host patch, file watching.

**Placeholder scan.** No TBDs. Task 6 Step 9 names exactly which existing test file breaks and what to change in it rather than saying "update the tests". Task 3's store is given in full rather than by reference to Task 1's patterns.

**Type consistency.** `TicketRecord`, `TicketFile`, `RequirementsFile`, `Criterion`, `Question`, `GateRecord` are defined once in Task 2 and used unchanged in Tasks 3, 4, 5, and 6. `gateDecision` keeps its Task 2 signature where Task 3 calls it. `effectiveStatus` keeps its Task 2 signature where Task 6 calls it. The client's method names in Task 5 match the `methods` keys in Task 4, and the `foreman.` prefix applied in `call()` matches the host's `<extShort>.<tool>` namespacing. `StageId`, `GateId`, and `GateVerdict` continue to come from `board/types.ts` built in Plan 1 rather than being redefined.

One inconsistency worth naming: `BoardPanel` passes `onOpen={() => {}}` to `StageColumn` because the modal does not exist yet. That no-op is the seam Plan 3 replaces, and it is deliberate — wiring a modal that does not exist would be the placeholder this plan is avoiding.
