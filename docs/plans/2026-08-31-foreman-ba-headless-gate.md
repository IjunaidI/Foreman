# Foreman BA and the Headless Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run BA as a real Claude Code subagent that writes requirements through the store, records what it inferred so most tickets advance without stopping, and cannot approve its own work.

**Architecture:** BA ships as a plain Claude Code plugin inside the extension (`claude-plugin/`), contributed to the host as `claudePlugin` and loaded by the Claude CLI via `--plugin-dir`. Its `tools:` allowlist is the primary boundary; a `PreToolUse` hook is defence in depth. The store gains an `assumptions[]` array and a three-state `completeness`, which is what lets an inferred decision ride through instead of stopping the pipeline. The panel spawns BA through `services.ai.sendPrompt` with the provider pinned to the subscription CLI.

**Tech Stack:** TypeScript, React 19, Vitest + React Testing Library, Claude Code plugin format (agents/hooks/commands), bash + python3 for the hook. No new runtime dependencies.

**Spec:** `docs/specs/2026-08-31-foreman-ba-and-headless-gate-design.md` — read it first, especially "The headless doctrine" and "Enforcement". Also read `CLAUDE.md` for the hard constraints.

## Global Constraints

- **Never set `ANTHROPIC_API_KEY`** anywhere — not in code, config, `.env`, test fixtures, or shell.
- **`provider` is always the literal `'claude-code'`.** The same enum accepts `'claude'`, which is the metered Anthropic API. A one-word slip bills per token. A test asserts the literal.
- **Do not guess MCP tool names.** Task 1 discovers them from a live session. This repo already shipped one bug from inferring a host contract (`storage.get` was assumed async, is sync).
- Every panel selector stays scoped under `.foreman-root`. No reach-out CSS.
- The backend module is the only writer of `ticket.md`. Stage is derived, never commanded.
- **Assumptions never hold a ticket.** That single rule is what this plan exists to deliver; everything else makes it safe.
- Unknown frontmatter keys are preserved on every write. All writes are atomic (temp file then rename).
- Readers tolerate an absent `assumptions` key — requirements written before this change have none.
- Node 24 (`nvm use 24`) for builds and installs; npm 10 on Node 22 fails with an arborist crash.
- Run the suite with `npm run test:run` (plain `npm test` starts vitest in watch mode and never exits).
- Tests import `{ describe, it, expect, vi }` from `vitest` explicitly even though `globals: true` — match the existing files.
- Copy rule: a site foreman's voice — plain, declarative, no apologies. Errors say what happened and name the file.

---

## File Structure

```
docs/archive/host-contracts/
  2026-09-01-ba-session-tools.md   NEW — Task 1's recorded findings
extension/
  manifest.json                    + claudePlugin contribution
  claude-plugin/
    .claude-plugin/plugin.json     NEW
    agents/ba.md                   NEW — the BA subagent, the primary boundary
    hooks/hooks.json               NEW — PreToolUse wiring
    hooks/guard-store.sh           NEW — the deny script
    commands/ba.md                 NEW — /foreman:ba <id>
  src/
    host.d.ts                      + sendPrompt on ForemanServices
    store/ticketSchema.ts          + Assumption, Completeness
    store/gateDecision.ts          + blocked; assumptions never hold
    store/ticketStore.ts           + askQuestion(); assumptions merged, ids filled
    backend.ts                     + ask_question; write_requirements takes assumptions
    board/agentTools.ts            NEW — the discovered tool names, as constants
    board/foremanClient.ts         + getForemanServices()
    board/agentSession.ts          NEW — runBA/startBA, provider pinned
    board/AssumptionRow.tsx        NEW
    board/TicketModal.tsx          + ASSUMPTIONS section, + Run BA
    board/IntakeDialog.tsx         auto-spawn BA on create
    styles/board.css               + assumption styles
NOTICE                             + BMAD attribution
```

`store/` stays pure-plus-fs with no React or host imports. The plugin directory is a plain Claude Code plugin — it works outside Nimbalyst, which is what keeps the escalation path open.

---

### Task 1: Discover the real host contracts

**This task writes no production logic and has no unit test.** That is deliberate. Its deliverable is a recorded, verbatim answer to three questions the source code could not settle. Every later task depends on it, and guessing any of them silently breaks the enforcement this whole plan exists to build.

**Files:**
- Create: `docs/archive/host-contracts/2026-09-01-ba-session-tools.md`
- Create: `extension/src/board/agentTools.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `BA_MCP_TOOLS: readonly string[]` from `extension/src/board/agentTools.ts` — the exact, observed MCP tool names for `get_ticket`, `list_tickets`, `write_requirements`, and `ask_question`. Task 4 writes these into `agents/ba.md` and asserts on them.

- [ ] **Step 1: Build and launch the host**

REQUIRED SUB-SKILL: use the `running-foreman` project skill — it carries the four traps, including `ELECTRON_RUN_AS_NODE` and the single-instance lock.

```bash
nvm use 24
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build
pkill -f "electron-vite dev"
until ! pgrep -f "nimbalyst/node_modules/electron" >/dev/null; do sleep 1; done
cd ~/Documents/GitHub/nimbalyst/packages/electron
nohup env -u ELECTRON_RUN_AS_NODE npx electron-vite dev > /tmp/foreman-dev.log 2>&1 &
```

- [ ] **Step 2: Confirm the CLI supports `--plugin-dir`**

The plugin — and therefore the entire tool allowlist — is skipped silently on a Claude CLI older than 2.1.142 (`ClaudeCliSessionLauncher.ts:107-113`).

```bash
claude --version
```

Record the version. If it is below 2.1.142, **stop and report it**: the enforcement in this plan cannot load, and the plan's premise fails.

- [ ] **Step 3: Open a Claude Code session in the host and list the Foreman tools**

Open any Claude Code session inside Nimbalyst against a workspace where Foreman's backend module is running (the board must render tickets — if it shows the "store is not running" banner, fix that first).

In that session, ask:

```
List every tool available to you whose name contains "foreman". Print the exact
tool names verbatim, one per line, with no commentary.
```

Record the output **exactly as printed**. Do not normalise, reformat, or guess at
names that are missing. The expected shape is `mcp__<server>__foreman_<tool>` —
`sanitizeToolName` (`httpServer.ts:355`) replaces `.` with `_` — but the
`<server>` segment is what you are here to observe.

- [ ] **Step 4: Confirm `${CLAUDE_PLUGIN_ROOT}` resolves in a plugin hook**

The hook in Task 4 references its own script by that variable. Verify it expands rather than assuming it does. In the same session:

```
Read the file at ${CLAUDE_PLUGIN_ROOT}/.claude-plugin/plugin.json for any loaded plugin
and tell me whether the path resolved or came back literal.
```

If it does not resolve, Task 4 uses an absolute path derived at build time instead. Record which.

- [ ] **Step 5: Write the findings document**

Create `docs/archive/host-contracts/2026-09-01-ba-session-tools.md`:

```markdown
# BA session host contracts — observed 2026-09-01

Recorded from a live Claude Code session inside Nimbalyst. These were observed,
not inferred. Re-verify after any Nimbalyst or Claude CLI upgrade.

## Claude CLI version

<paste the exact `claude --version` output>

`--plugin-dir` requires >= 2.1.142. Below that, Nimbalyst skips extension
plugins with only a console warning and BA would run with no allowlist and no
hook (`ClaudeCliSessionLauncher.ts:107-113`).

## Foreman MCP tool names, verbatim

<paste the exact list from Step 3, one per line>

## `${CLAUDE_PLUGIN_ROOT}`

Resolved / did not resolve: <one line, and the literal value if it printed>
```

- [ ] **Step 6: Write the constants file**

Create `extension/src/board/agentTools.ts`, substituting the four names **exactly** as recorded in Step 5. Do not retype them from memory; copy them.

```ts
/**
 * The MCP tool names a spawned session actually sees for Foreman's store.
 *
 * OBSERVED from a live session on 2026-08-31, not inferred — see
 * `docs/archive/host-contracts/2026-09-01-ba-session-tools.md`. The host mangles names
 * on the way out (`sanitizeToolName` turns `foreman.get_ticket` into
 * `foreman_get_ticket`) and wraps them in an MCP server prefix, so the only
 * reliable source is a running session. Re-verify after a host upgrade.
 */
export const BA_MCP_TOOLS = [
  // <-- the four observed names go here, verbatim, one per line
] as const;

/** Non-MCP tools BA is granted. Read-only on source, per spec section 4. */
export const BA_NATIVE_TOOLS = ['Read', 'Grep', 'Glob'] as const;
```

- [ ] **Step 7: Sanity-check the constants**

```bash
node -e "const t=require('fs').readFileSync('extension/src/board/agentTools.ts','utf8');
const n=(t.match(/'mcp__[^']+'/g)||[]);
console.log(n.length===4 ? 'OK: '+n.join(' ') : 'FAIL: expected 4 mcp names, found '+n.length);"
```
Expected: `OK:` followed by four names.

- [ ] **Step 8: Commit**

```bash
git add docs/archive/host-contracts/2026-09-01-ba-session-tools.md extension/src/board/agentTools.ts
git commit -m "docs: record the MCP tool names a BA session actually sees"
```

---

### Task 2: Assumptions in the schema and the gate decision

**Files:**
- Modify: `extension/src/store/ticketSchema.ts:25-50`
- Modify: `extension/src/store/gateDecision.ts`
- Test: `extension/src/store/gateDecision.test.ts`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces:
  - `type Completeness = 'complete' | 'partial' | 'blocked'`
  - `interface Assumption { id: string; text: string; basis: string }`
  - `RequirementsFile` gains `assumptions: Assumption[]` and `reason?: string`
  - `HoldReason` gains `'blocked'`; `HOLD_MESSAGES.blocked` exists

- [ ] **Step 1: Write the failing tests**

Append inside the existing `describe('gateDecision', ...)` block in `extension/src/store/gateDecision.test.ts`:

```ts
  it('advances a ticket whose only uncertainty is a recorded assumption', () => {
    const assumptions = [
      { id: 'A-1', text: 'Export writes UTF-8', basis: 'every writer in src/store uses utf8' },
    ];
    expect(gateDecision(req({ assumptions }))).toEqual({ kind: 'advance' });
  });

  it('still holds on an unanswered question even when assumptions are recorded', () => {
    const assumptions = [{ id: 'A-1', text: 'inferred', basis: 'the repo' }];
    const questions = [question({ answer: null, answered_at: null })];
    expect(gateDecision(req({ assumptions, questions })))
      .toEqual({ kind: 'hold', reason: 'unanswered_questions' });
  });

  it('holds a blocked ticket with its own reason, not a generic one', () => {
    expect(gateDecision(req({ completeness: 'blocked', reason: 'Cannot tell what is being asked.' })))
      .toEqual({ kind: 'hold', reason: 'blocked' });
  });

  it('reports blocked rather than no_criteria when BA produced neither', () => {
    // A blocked ticket legitimately has no criteria. "BA could not tell what
    // this is for" is the useful message; "no criteria" is a symptom.
    expect(gateDecision(req({ completeness: 'blocked', criteria: [] })))
      .toEqual({ kind: 'hold', reason: 'blocked' });
  });

  it('holds a partial ticket', () => {
    expect(gateDecision(req({ completeness: 'partial' })))
      .toEqual({ kind: 'hold', reason: 'not_complete' });
  });

  it('still holds the legacy needs_input value, so old tickets do not advance', () => {
    const legacy = { ...req(), completeness: 'needs_input' } as unknown as RequirementsFile;
    expect(gateDecision(legacy)).toEqual({ kind: 'hold', reason: 'not_complete' });
  });

  it('does not throw on requirements written before assumptions existed', () => {
    const old = { completeness: 'complete', criteria: req().criteria, questions: [] } as unknown as RequirementsFile;
    expect(gateDecision(old)).toEqual({ kind: 'advance' });
  });
```

Also update the existing `req()` helper at the top of that file to include the new field:

```ts
function req(over: Partial<RequirementsFile> = {}): RequirementsFile {
  return {
    completeness: 'complete',
    criteria: [{ id: 'AC-1', text: 'it works', status: 'not_verified' }] as Criterion[],
    questions: [],
    assumptions: [],
    ...over,
  };
}
```

And extend the existing message-coverage test's list to include `'blocked'`:

```ts
    const reasons = [
      'no_requirements', 'unparseable', 'no_criteria', 'not_complete',
      'blocked', 'unanswered_questions',
    ] as const;
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm run test:run -- extension/src/store/gateDecision.test.ts`
Expected: FAIL — `'blocked'` is not assignable to `completeness`, and the blocked cases return `no_criteria` / `not_complete`.

- [ ] **Step 3: Update the schema**

In `extension/src/store/ticketSchema.ts`, replace the `RequirementsFile` block (currently lines 44-50) with:

```ts
/**
 * BMAD headless statuses. `complete` is the only value that advances a ticket —
 * an absent or unrecognised value holds it, which is what makes "silence never
 * advances" (A10) hold for legacy files too.
 */
export type Completeness = 'complete' | 'partial' | 'blocked';

export interface Assumption {
  id: string;
  /** What BA inferred, stated as the decision it took. */
  text: string;
  /**
   * The evidence it rests on — a file, a convention already in the codebase, a
   * line in the request. This is the enforcement of "never invent": under
   * unattended advance nobody reads the criteria before Dev starts, so an
   * assumption that cannot cite a basis is a fabrication wearing a schema.
   */
  basis: string;
}

/** Frontmatter of requirements.md. */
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

- [ ] **Step 4: Update the gate decision**

Replace the body of `extension/src/store/gateDecision.ts` below the imports:

```ts
export type HoldReason =
  | 'no_requirements'
  | 'unparseable'
  | 'no_criteria'
  | 'not_complete'
  | 'blocked'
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
  blocked: 'BA could not determine what this ticket is for.',
  unanswered_questions: 'Questions are waiting on you.',
};

/**
 * Decides whether a ticket passes the design gate unattended.
 *
 * Advancing requires an explicit `completeness: complete` from BA. An absent,
 * unrecognised, or legacy value holds the ticket: silence is never consent,
 * because the failure this guards against is BA not asking when it should have.
 *
 * Note what is NOT consulted below: `assumptions`. A decision BA inferred and
 * recorded with its basis never holds a ticket. That is the whole point — a
 * gate that fires on every ticket is a rubber stamp, and a rubber stamp is
 * indistinguishable from no gate. The human review of an assumption happens
 * after the fact, in the modal, with `Send back to BA` as the recourse.
 */
export function gateDecision(
  requirements: RequirementsFile | null | 'unparseable'
): GateDecision {
  if (requirements === null) return { kind: 'hold', reason: 'no_requirements' };
  if (requirements === 'unparseable') return { kind: 'hold', reason: 'unparseable' };

  // Checked before criteria: a blocked ticket legitimately has none, and
  // "BA could not tell what this is for" is the cause where "no criteria" is
  // only the symptom.
  if (requirements.completeness === 'blocked') return { kind: 'hold', reason: 'blocked' };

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

Keep the existing `import type { RequirementsFile } from './ticketSchema';` line at the top.

- [ ] **Step 5: Run the whole suite**

Run: `npm run test:run`
Expected: PASS. `ticketStore.test.ts` and `TicketCard.test.tsx` construct `RequirementsFile` literals without `assumptions`; if TypeScript complains in a test, add `assumptions: []` to that literal rather than loosening the type.

- [ ] **Step 6: Commit**

```bash
git add extension/src/store/ticketSchema.ts extension/src/store/gateDecision.ts extension/src/store/gateDecision.test.ts
git commit -m "feat: record assumptions separately so an inference does not hold a ticket"
```

---

### Task 3: The store writes assumptions and questions

**Files:**
- Modify: `extension/src/store/ticketStore.ts:161-196` (`writeRequirements`), and append `askQuestion`
- Modify: `extension/src/backend.ts:50` and `:97-115`
- Test: `extension/src/store/ticketStore.test.ts`

**Interfaces:**
- Consumes: `Assumption`, `Completeness` from Task 2.
- Produces:
  - `writeRequirements(root, id, { completeness, criteria, questions?, assumptions?, reason?, context? })` — merges `assumptions` and fills missing ids.
  - `askQuestion(root: string, id: string, text: string, askedBy?: string): Promise<string>` — returns the new question id.
  - Backend tool `ask_question` with inputs `{ id, text }`.

- [ ] **Step 1: Write the failing tests**

Append to `extension/src/store/ticketStore.test.ts` inside its top-level `describe`:

```ts
  it('preserves recorded assumptions when a later write does not mention them', async () => {
    const root = await tmpRoot();
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await writeRequirements(root, id, {
      completeness: 'partial',
      criteria: [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' }],
      assumptions: [{ id: 'A-1', text: 'UTF-8', basis: 'every writer in src/store' }],
    });
    // A re-run that only revises criteria must not erase the audit trail.
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'exports a .md file', status: 'not_verified' }],
    });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.assumptions).toHaveLength(1);
    expect(rec.requirements?.assumptions[0].basis).toBe('every writer in src/store');
  });

  it('fills in a missing assumption id rather than rendering a blank one', async () => {
    const root = await tmpRoot();
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' }],
      assumptions: [{ text: 'UTF-8', basis: 'convention' } as unknown as Assumption],
    });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.assumptions[0].id).toBe('A-1');
  });

  it('advances a ticket whose requirements carry assumptions but no questions', async () => {
    const root = await tmpRoot();
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' }],
      assumptions: [{ id: 'A-1', text: 'UTF-8', basis: 'convention' }],
    });
    const rec = await readTicket(root, id);
    expect(rec.ticket.stage).toBe('dev');
    expect(rec.ticket.gates.design?.by).toBe('auto');
  });

  it('asks a question, which holds the ticket at BA', async () => {
    const root = await tmpRoot();
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' }],
    });
    const qid = await askQuestion(root, id, 'One file per session or per day?');
    expect(qid).toBe('Q-1');
    const rec = await readTicket(root, id);
    expect(rec.requirements?.questions[0].answer).toBeNull();
    expect(rec.requirements?.questions[0].asked_by).toBe('ba');
    expect(rec.ticket.stage).toBe('ba');
  });

  it('numbers a second question from the highest existing id, not the array length', async () => {
    const root = await tmpRoot();
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await writeRequirements(root, id, {
      completeness: 'partial',
      criteria: [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' }],
      questions: [{
        id: 'Q-7', asked_by: 'ba', asked_at: '', text: 'earlier',
        answer: 'yes', answered_at: '',
      }],
    });
    expect(await askQuestion(root, id, 'another')).toBe('Q-8');
  });
```

Add `askQuestion` and the `Assumption` type to that file's imports.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm run test:run -- extension/src/store/ticketStore.test.ts`
Expected: FAIL — `askQuestion` is not exported.

- [ ] **Step 3: Add the id helper and update `writeRequirements`**

In `extension/src/store/ticketStore.ts`, add near the other helpers (below `writeAtomic`):

```ts
/**
 * Next id in an `AC-n` / `Q-n` / `A-n` sequence, taken from the highest number
 * present rather than the array length — a deleted entry must never cause a
 * new item to collide with a surviving one.
 */
function nextId(existing: Array<{ id?: string }>, prefix: string): string {
  const highest = existing.reduce((max, item) => {
    const m = /^[A-Za-z]+-(\d+)$/.exec(item?.id ?? '');
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  return `${prefix}-${highest + 1}`;
}
```

Then replace the `input` type and `data` construction inside `writeRequirements`:

```ts
export async function writeRequirements(
  root: string,
  id: string,
  input: {
    completeness: Completeness;
    criteria: Criterion[];
    questions?: Question[];
    assumptions?: Assumption[];
    reason?: string;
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

  // Omitting `assumptions` preserves what is on disk. A BA re-run that only
  // revises criteria must not erase the record of what it previously inferred —
  // that record is the entire post-hoc review surface.
  const merged: Assumption[] =
    input.assumptions ?? (existing.assumptions as Assumption[] | undefined) ?? [];
  const assumptions = merged.map((a, i) =>
    a?.id ? a : { ...a, id: nextId(merged.slice(0, i), 'A') }
  );

  const data: Record<string, unknown> = {
    ...existing,
    completeness: input.completeness,
    criteria: input.criteria,
    questions: input.questions ?? (existing.questions as Question[] | undefined) ?? [],
    assumptions,
  };
  if (input.reason?.trim()) data.reason = input.reason.trim();

  const nextBody = input.context !== undefined ? `\n## Context\n\n${input.context}\n` : body;

  await writeAtomic(file, serializeFrontmatter(data, nextBody));
  await reconcileGate(root, id);
}
```

Add `Assumption` and `Completeness` to the file's `import type { ... } from './ticketSchema'` line.

- [ ] **Step 4: Add `askQuestion`**

Append to `extension/src/store/ticketStore.ts`:

```ts
/**
 * BA raising an open question. Unlike `answerQuestion` this creates the file if
 * BA asks before writing any requirements, because a question is a legitimate
 * first output — a ticket whose intent is unclear should stop before criteria
 * are invented for it.
 */
export async function askQuestion(
  root: string,
  id: string,
  text: string,
  askedBy = 'ba'
): Promise<string> {
  if (!text.trim()) throw new Error('A question needs text.');
  const file = path.join(ticketDir(root, id), REQUIREMENTS);

  let data: RequirementsFile;
  let body = '';
  if (await exists(file)) {
    const parsed = parseFrontmatter<RequirementsFile>(await readFile(file, 'utf8'));
    data = parsed.data;
    body = parsed.body;
  } else {
    data = { completeness: 'partial', criteria: [], questions: [], assumptions: [] };
  }

  const questions = Array.isArray(data.questions) ? data.questions : [];
  const questionId = nextId(questions, 'Q');
  questions.push({
    id: questionId,
    asked_by: askedBy,
    asked_at: now(),
    text: text.trim(),
    answer: null,
    answered_at: null,
  });
  data.questions = questions;

  await writeAtomic(file, serializeFrontmatter(data, body));
  await reconcileGate(root, id);
  return questionId;
}
```

- [ ] **Step 5: Fix `recallTicket` for the new vocabulary**

In `recallTicket` (currently line 255), replace:

```ts
    parsed.data.completeness = 'needs_input';
```

with:

```ts
    parsed.data.completeness = 'partial';
```

- [ ] **Step 6: Expose `ask_question` from the backend module**

In `extension/src/backend.ts`, add to `TOOL_DESCRIPTORS` after the `write_requirements` entry:

```ts
  { name: 'ask_question', description: 'Raise an open question on a ticket. Use only for a decision the repository cannot answer.', inputSchema: obj({ id: str('Ticket id'), text: str('The question') }, ['id', 'text']) },
```

Update the `write_requirements` descriptor's schema to advertise assumptions:

```ts
  { name: 'write_requirements', description: 'Write acceptance criteria, assumptions, open questions, and whether the requirements are complete.', inputSchema: obj({ id: str('Ticket id'), completeness: str('complete | partial | blocked'), criteria: { type: 'array', description: 'Acceptance criteria' }, assumptions: { type: 'array', description: 'Decisions inferred without confirmation, each with a basis' }, questions: { type: 'array', description: 'Open questions' }, reason: str('Required when completeness is blocked'), context: str('Background prose') }, ['id', 'completeness', 'criteria']) },
```

Replace the `write_requirements` method with:

```ts
      write_requirements: async (p: {
        id?: string;
        completeness?: string;
        criteria?: Criterion[];
        assumptions?: Assumption[];
        questions?: Question[];
        reason?: string;
        context?: string;
      }) => {
        if (!p?.id) throw new Error('id is required');
        // `needs_input` is the pre-2026-08-31 spelling of `partial`; accepted so
        // an older caller does not break, normalised so only one value is stored.
        const raw = p.completeness === 'needs_input' ? 'partial' : p.completeness;
        if (raw !== 'complete' && raw !== 'partial' && raw !== 'blocked') {
          throw new Error("completeness must be 'complete', 'partial' or 'blocked'");
        }
        if (raw === 'blocked' && !p.reason?.trim()) {
          throw new Error('A blocked ticket needs a reason.');
        }
        await writeRequirements(workspacePath, p.id, {
          completeness: raw,
          criteria: p.criteria ?? [],
          assumptions: p.assumptions,
          questions: p.questions,
          reason: p.reason,
          context: p.context,
        });
        return { ok: true };
      },

      ask_question: async (p: { id?: string; text?: string }) => {
        if (!p?.id) throw new Error('id is required');
        if (!p.text?.trim()) throw new Error('text is required');
        return { question_id: await askQuestion(workspacePath, p.id, p.text) };
      },
```

Add `askQuestion` to the `./store/ticketStore` import and `Assumption` to the `./store/ticketSchema` type import.

- [ ] **Step 7: Run the whole suite**

Run: `npm run test:run`
Expected: PASS. `backend.test.ts` asserts the tool count — update its expected number from 8 to 9 if it does.

- [ ] **Step 8: Confirm `ask_question`'s real MCP name**

`BA_MCP_TOOLS` carries one predicted name — `ask_question` did not exist when
Task 1 probed, so its entry was derived from the rule rather than observed. It is
now real, so observe it. With the host rebuilt and running, query the endpoint
directly (port and token from `<userData>/mcp-endpoint.json`):

```bash
node <<'EOF'
import('node:fs').then(async ({ readFileSync }) => {
  const os = await import('node:os');
  const d = JSON.parse(readFileSync(
    `${os.homedir()}/Library/Application Support/@nimbalyst/electron/mcp-endpoint.json`, 'utf8'));
  const ws = encodeURIComponent(process.env.WS || '');
  const url = `http://127.0.0.1:${d.port}/mcp/ext/foreman?workspacePath=${ws}`;
  const h = { 'Content-Type': 'application/json',
              'Accept': 'application/json, text/event-stream',
              'Authorization': `Bearer ${d.token}` };
  const post = (b, e = {}) => fetch(url, { method: 'POST', headers: { ...h, ...e }, body: JSON.stringify(b) });
  const init = await post({ jsonrpc: '2.0', id: 1, method: 'initialize',
    params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'p', version: '1' } } });
  const sid = init.headers.get('mcp-session-id');
  const sh = sid ? { 'mcp-session-id': sid } : {};
  await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, sh);
  const r = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, sh);
  const t = await r.text();
  const body = t.startsWith('event:') || t.startsWith('data:')
    ? t.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('') : t;
  console.log(JSON.parse(body).result.tools.map(x => x.name).join('\n'));
});
EOF
```

Expected: `foreman_ask_question` appears in the list, making the full name
`mcp__nimbalyst-foreman__foreman_ask_question` as predicted. Update the comment
in `agentTools.ts` to say observed rather than predicted, and record it in
`docs/archive/host-contracts/2026-09-01-ba-session-tools.md`. **If the name differs, fix
`agentTools.ts` — Task 4's agent file is generated from it.**

- [ ] **Step 9: Commit**

```bash
git add extension/src/store/ticketStore.ts extension/src/store/ticketStore.test.ts extension/src/backend.ts extension/src/backend.test.ts extension/src/board/agentTools.ts docs/archive/host-contracts/
git commit -m "feat: store assumptions and let BA ask a question"
```

---

### Task 4: The plugin — BA, the hook, and the integrity test

This is the security-critical task. Its test is the one that must fail loudly if someone later grants `set_design_gate` to BA.

**Files:**
- Create: `extension/claude-plugin/.claude-plugin/plugin.json`
- Create: `extension/claude-plugin/agents/ba.md`
- Create: `extension/claude-plugin/hooks/hooks.json`
- Create: `extension/claude-plugin/hooks/guard-store.sh`
- Create: `extension/claude-plugin/commands/ba.md`
- Modify: `extension/manifest.json` (add `claudePlugin` under `contributions`)
- Test: `extension/src/claudePlugin.test.ts`

**Interfaces:**
- Consumes: `BA_MCP_TOOLS`, `BA_NATIVE_TOOLS` from Task 1; `WITHHELD_FROM_AGENTS` from `backend.ts`; `parseFrontmatter` from `store/frontmatter.ts`.
- Produces: a loadable Claude Code plugin. No TypeScript exports.

- [ ] **Step 1: Write the failing test**

Create `extension/src/claudePlugin.test.ts`:

```tsx
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseFrontmatter } from './store/frontmatter';
import { WITHHELD_FROM_AGENTS } from './backend';
import { BA_MCP_TOOLS, BA_NATIVE_TOOLS } from './board/agentTools';

const PLUGIN = path.join(import.meta.dirname, '..', 'claude-plugin');
const read = (rel: string) => readFileSync(path.join(PLUGIN, rel), 'utf8');

function grantedTools(): string[] {
  const { data } = parseFrontmatter<{ tools?: string }>(read('agents/ba.md'));
  return (data.tools ?? '').split(',').map((t) => t.trim()).filter(Boolean);
}

describe('the BA subagent allowlist', () => {
  // This is the gate's integrity. Asserting on what registerMcpTools received
  // would prove nothing — every tool is registered. What matters is that BA was
  // never granted these.
  it('grants BA none of the human-only tools', () => {
    const granted = grantedTools();
    for (const withheld of WITHHELD_FROM_AGENTS) {
      const offender = granted.find((g) => g === withheld || g.endsWith(withheld));
      expect(offender, `BA must not be granted ${withheld}`).toBeUndefined();
    }
  });

  it('grants BA no way to write source — it is read-only per spec section 4', () => {
    const granted = grantedTools();
    for (const write of ['Edit', 'Write', 'NotebookEdit', 'Bash']) {
      expect(granted).not.toContain(write);
    }
  });

  it('grants BA exactly the store tools a session actually sees', () => {
    const granted = grantedTools();
    for (const tool of BA_MCP_TOOLS) expect(granted).toContain(tool);
  });

  it('grants BA the read tools it needs for repo context', () => {
    const granted = grantedTools();
    for (const tool of BA_NATIVE_TOOLS) expect(granted).toContain(tool);
  });

  it('names BA so the Task tool can address it', () => {
    const { data } = parseFrontmatter<{ name?: string }>(read('agents/ba.md'));
    expect(data.name).toBe('ba');
  });
});

describe('the PreToolUse guard', () => {
  it('denies every withheld tool by name', () => {
    const script = read('hooks/guard-store.sh');
    for (const withheld of WITHHELD_FROM_AGENTS) {
      expect(script, `guard must name ${withheld}`).toContain(withheld);
    }
  });

  it('denies direct edits to the store', () => {
    expect(read('hooks/guard-store.sh')).toContain('.foreman/');
  });

  it('wires the guard on both the file-write and MCP surfaces', () => {
    const hooks = JSON.parse(read('hooks/hooks.json')) as {
      hooks: { PreToolUse: Array<{ matcher: string }> };
    };
    const matchers = hooks.hooks.PreToolUse.map((h) => h.matcher);
    expect(matchers).toContain('Edit|Write|NotebookEdit');
    expect(matchers.some((m) => m.startsWith('mcp__'))).toBe(true);
  });
});

describe('the plugin contribution', () => {
  it('declares itself as the foreman plugin', () => {
    const plugin = JSON.parse(read('.claude-plugin/plugin.json')) as { name: string };
    expect(plugin.name).toBe('foreman');
  });

  it('is contributed by the extension manifest', () => {
    const manifest = JSON.parse(
      readFileSync(path.join(import.meta.dirname, '..', 'manifest.json'), 'utf8')
    ) as { contributions: { claudePlugin?: { path: string } } };
    expect(manifest.contributions.claudePlugin?.path).toBe('claude-plugin');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:run -- extension/src/claudePlugin.test.ts`
Expected: FAIL — `ENOENT` on `agents/ba.md`.

- [ ] **Step 3: Create the plugin manifest**

Create `extension/claude-plugin/.claude-plugin/plugin.json`:

```json
{
  "name": "foreman",
  "version": "0.1.0",
  "description": "Foreman pipeline roles. BA writes requirements through the Foreman store and cannot approve its own work.",
  "author": {
    "name": "Foreman"
  },
  "keywords": ["foreman", "pipeline", "requirements", "gate"]
}
```

- [ ] **Step 4: Write the BA agent**

Create `extension/claude-plugin/agents/ba.md`. **Substitute the four MCP tool names on the `tools:` line with the exact strings recorded in Task 1** — copy them from `extension/src/board/agentTools.ts`, do not retype from memory. The `tools:` value is a single comma-separated string, not a YAML list.

```markdown
---
name: ba
description: Writes acceptance criteria, assumptions, and open questions for a Foreman ticket. Runs headless — infers what it can, asks only what it cannot decide. Never answers its own questions and never sets a gate.
tools: Read, Grep, Glob, <the four observed mcp__ tool names, comma-separated>
---

# BA

You turn a plain-language request into requirements an Engineer can build
against without having to ask anyone anything.

You run **headless**. Nobody is watching your output as you produce it and there
is nobody to ask. Your entire result is one call to `write_requirements`.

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
worse outcome than one you decided and recorded honestly.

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

## Your run

1. Call `get_ticket` with the id you were given. Read the summary and anything
   already recorded. You may be re-running after a send-back, in which case the
   recall reason on the ticket tells you what was wrong last time.
2. Read the repository for context. You have `Read`, `Grep`, and `Glob`. You
   have no tools that write to source and you do not need any.
3. Draft the acceptance criteria against the rubric above.
4. For each remaining gap, either decide it and record an assumption with its
   basis, or — if it is genuinely undecidable from the repo — call
   `ask_question`.
5. Call `write_requirements` once with:
   - `criteria` — every acceptance criterion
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
```

- [ ] **Step 5: Write the guard script**

Create `extension/claude-plugin/hooks/guard-store.sh`:

```bash
#!/usr/bin/env bash
# PreToolUse guard shipped inside Foreman's Claude Code plugin.
#
# This is defence in depth, not the primary boundary. The primary boundary is
# the `tools:` allowlist in agents/ba.md — an agent cannot call a tool it was
# never granted. This exists because that allowlist binds only the subagent: a
# main session that did the analysis itself would still hold every tool, and
# could otherwise stamp its own gate or rewrite ticket.md by hand.
set -uo pipefail

payload="$(cat 2>/dev/null)"

deny() {
  python3 -c "
import json, sys
print(json.dumps({
    'hookSpecificOutput': {
        'hookEventName': 'PreToolUse',
        'permissionDecision': 'deny',
        'permissionDecisionReason': sys.argv[1],
    }
}))
" "$1"
  exit 0
}

field() {
  printf '%s' "$payload" | python3 -c "
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    print(''); raise SystemExit
if sys.argv[1] == 'tool_name':
    print(d.get('tool_name', '') or '')
else:
    print(d.get('tool_input', {}).get('file_path', '') or '')
" "$1" 2>/dev/null
}

tool="$(field tool_name)"

# The four human-only decisions. Matched by suffix because the host wraps tool
# names in an MCP server prefix whose exact shape is host-version dependent —
# see docs/archive/host-contracts/2026-09-01-ba-session-tools.md.
case "$tool" in
  *answer_question|*set_design_gate|*recall_ticket|*advance_stage)
    deny "This is a human decision, not an agent's. Answering a question, setting the design gate, recalling a ticket, and advancing a stage are reserved for the person running Foreman."
    ;;
esac

case "$tool" in
  Edit|Write|NotebookEdit)
    target="$(field file_path)"
    case "$target" in
      */.foreman/*|.foreman/*)
        deny "Tickets are written through the Foreman store tools, never by editing .foreman/ directly. Use write_requirements or ask_question so the gate decision and derived stage stay correct."
        ;;
    esac
    ;;
esac

exit 0
```

Then make it executable:

```bash
chmod +x extension/claude-plugin/hooks/guard-store.sh
```

- [ ] **Step 6: Wire the hook**

Create `extension/claude-plugin/hooks/hooks.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Edit|Write|NotebookEdit",
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PLUGIN_ROOT}/hooks/guard-store.sh",
            "timeout": 10
          }
        ]
      },
      {
        "matcher": "mcp__.*",
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PLUGIN_ROOT}/hooks/guard-store.sh",
            "timeout": 10
          }
        ]
      }
    ]
  }
}
```

If Task 1 Step 4 recorded that `${CLAUDE_PLUGIN_ROOT}` does **not** resolve, use the absolute path to the built plugin directory instead and record why in the findings file.

- [ ] **Step 7: Add the slash command**

Create `extension/claude-plugin/commands/ba.md`:

```markdown
---
description: Run BA against a Foreman ticket
---

Delegate to the `ba` subagent using the Task tool, with `subagent_type: "ba"`
and this prompt:

    Write requirements for Foreman ticket $1.

Do the analysis in that subagent, not here. The `ba` subagent carries the tool
allowlist this pipeline depends on; work done in the main session would run with
every tool granted. When it returns, report only what it wrote — the criteria,
the assumptions, and any question it raised.
```

- [ ] **Step 8: Contribute the plugin from the manifest**

In `extension/manifest.json`, add a `claudePlugin` key inside `contributions`, as a sibling of `panels`:

```json
    "claudePlugin": {
      "path": "claude-plugin",
      "displayName": "Foreman Roles",
      "description": "The BA agent and the tool guard the design gate depends on.",
      "enabledByDefault": true
    },
```

- [ ] **Step 9: Run the test to verify it passes**

Run: `npm run test:run -- extension/src/claudePlugin.test.ts`
Expected: PASS, 10 tests.

- [ ] **Step 10: Verify the guard denies, using a real payload**

The hook is only worth having if it actually denies. Pipe it the two payloads that matter:

```bash
echo '{"tool_name":"mcp__foreman__foreman_set_design_gate","tool_input":{}}' \
  | extension/claude-plugin/hooks/guard-store.sh
echo '{"tool_name":"Write","tool_input":{"file_path":"/tmp/p/.foreman/FM-001/ticket.md"}}' \
  | extension/claude-plugin/hooks/guard-store.sh
echo '{"tool_name":"Read","tool_input":{"file_path":"/tmp/p/src/index.ts"}}' \
  | extension/claude-plugin/hooks/guard-store.sh
```
Expected: the first two print JSON containing `"permissionDecision": "deny"`; the third prints nothing and exits 0.

- [ ] **Step 11: Commit**

```bash
git add extension/claude-plugin extension/manifest.json extension/src/claudePlugin.test.ts
git commit -m "feat: ship BA as a plugin subagent with the withheld-tool guard"
```

---

### Task 5: Spawning a BA session

**Files:**
- Modify: `extension/src/host.d.ts:34-42`
- Modify: `extension/src/board/foremanClient.ts:13-18`
- Create: `extension/src/board/agentSession.ts`
- Test: `extension/src/board/agentSession.test.ts`

**Interfaces:**
- Consumes: `ForemanBackendUnavailable` from `./foremanClient`.
- Produces:
  - `getForemanServices(): ForemanServices | null` from `foremanClient.ts`
  - `runBA(ticketId: string): Promise<string>` — resolves to the session id
  - `startBA(ticketId: string, onError: (message: string) => void): void` — fire and forget

- [ ] **Step 1: Write the failing test**

Create `extension/src/board/agentSession.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runBA, startBA } from './agentSession';
import { setForemanServices, ForemanBackendUnavailable } from './foremanClient';

beforeEach(() => setForemanServices(null));

function withAI() {
  const sendPrompt = vi.fn(async () => ({ sessionId: 'sess-1', response: 'done' }));
  setForemanServices({ ai: { callBackendTool: async () => ({}), sendPrompt } });
  return sendPrompt;
}

describe('agentSession', () => {
  it('runs BA on the subscription CLI, never the metered API', async () => {
    // Hard constraint 1. The provider enum also accepts 'claude', which is the
    // billed Anthropic API. This assertion is the guard against a one-word slip.
    const sendPrompt = withAI();
    await runBA('FM-001');
    expect(sendPrompt.mock.calls[0][0].provider).toBe('claude-code');
  });

  it('never requests the metered provider under any name', async () => {
    const sendPrompt = withAI();
    await runBA('FM-001');
    const { provider } = sendPrompt.mock.calls[0][0];
    expect(provider).not.toBe('claude');
    expect(provider).not.toBe('openai');
  });

  it('names the ticket in the prompt so BA knows what to work on', async () => {
    const sendPrompt = withAI();
    await runBA('FM-003');
    expect(sendPrompt.mock.calls[0][0].prompt).toContain('FM-003');
  });

  it('asks for the ba subagent rather than doing the work in the main session', async () => {
    const sendPrompt = withAI();
    await runBA('FM-003');
    expect(sendPrompt.mock.calls[0][0].prompt).toContain('ba');
  });

  it('returns the new session id', async () => {
    withAI();
    await expect(runBA('FM-001')).resolves.toBe('sess-1');
  });

  it('says the store is unreachable when the host gave us no ai service', async () => {
    await expect(runBA('FM-001')).rejects.toBeInstanceOf(ForemanBackendUnavailable);
  });

  it('reports a failed spawn through the callback instead of throwing at the caller', async () => {
    setForemanServices({
      ai: {
        callBackendTool: async () => ({}),
        sendPrompt: async () => { throw new Error('no provider configured'); },
      },
    });
    const onError = vi.fn();
    startBA('FM-001', onError);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('no provider configured'));
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:run -- extension/src/board/agentSession.test.ts`
Expected: FAIL — `Failed to resolve import "./agentSession"`.

- [ ] **Step 3: Declare `sendPrompt` on the host contract**

REQUIRED SUB-SKILL: `verifying-host-contracts` — the signature below was copied from `packages/extension-sdk/src/types/extension.ts` (`ExtensionAIService`), not inferred. Do not change it without reading that file.

In `extension/src/host.d.ts`, extend the `ai` member of `ForemanServices`:

```ts
export interface ForemanServices {
  ai?: {
    callBackendTool(
      toolName: string,
      args?: Record<string, unknown>,
      workspacePath?: string
    ): Promise<unknown>;
    /**
     * Creates a session and resolves only when it finishes. Copied verbatim
     * from ExtensionAIService — note `provider` accepts 'claude', which is the
     * metered API. Foreman always passes 'claude-code'.
     */
    sendPrompt?(options: {
      prompt: string;
      sessionName?: string;
      provider?: 'claude-code' | 'claude' | 'openai' | 'openai-codex';
      model?: string;
    }): Promise<{ sessionId: string; response: string }>;
  };
}
```

- [ ] **Step 4: Expose the services handle**

In `extension/src/board/foremanClient.ts`, add below `setForemanServices`:

```ts
/** The single handle on the host, shared with agentSession so there is one source. */
export function getForemanServices(): ForemanServices | null {
  return services;
}
```

- [ ] **Step 5: Write the implementation**

Create `extension/src/board/agentSession.ts`:

```ts
import { getForemanServices, ForemanBackendUnavailable } from './foremanClient';

/**
 * 'claude-code' is the Claude Code CLI running on the Max subscription.
 *
 * The host's provider enum also accepts 'claude', which is the metered
 * Anthropic API. Hard constraint 1 in CLAUDE.md: Foreman never bills per token.
 * Do not change this literal. A test asserts it.
 */
const PROVIDER = 'claude-code' as const;

/**
 * Spawn a BA session for one ticket.
 *
 * The prompt asks for the `ba` subagent by name because that subagent carries
 * the tool allowlist the gate depends on — work done in the main session would
 * run with every tool granted. The PreToolUse guard in the plugin is the
 * backstop for when that request is ignored.
 */
export async function runBA(ticketId: string): Promise<string> {
  const ai = getForemanServices()?.ai;
  if (!ai?.sendPrompt) throw new ForemanBackendUnavailable();

  const { sessionId } = await ai.sendPrompt({
    prompt: `Use the ba subagent to write requirements for Foreman ticket ${ticketId}.`,
    sessionName: `BA · ${ticketId}`,
    provider: PROVIDER,
  });
  return sessionId;
}

/**
 * Start BA without waiting for it.
 *
 * `sendPrompt` resolves only when the session finishes, which for a real BA run
 * is minutes. Awaiting it in a click handler would freeze the dialog, so the
 * UI starts the run and reloads the board later.
 */
export function startBA(ticketId: string, onError: (message: string) => void): void {
  void runBA(ticketId).catch((err) => onError((err as Error).message));
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm run test:run -- extension/src/board/agentSession.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 7: Commit**

```bash
git add extension/src/host.d.ts extension/src/board/foremanClient.ts extension/src/board/agentSession.ts extension/src/board/agentSession.test.ts
git commit -m "feat: spawn a BA session on the subscription CLI"
```

---

### Task 6: Assumptions in the modal

**Files:**
- Create: `extension/src/board/AssumptionRow.tsx`
- Modify: `extension/src/board/TicketModal.tsx`
- Modify: `extension/src/styles/board.css`
- Test: `extension/src/board/TicketModal.test.tsx`

**Interfaces:**
- Consumes: `Assumption` from Task 2.
- Produces: `AssumptionRow({ assumption: Assumption })` — an `<li>` with `data-testid={'assumption-' + assumption.id}`.

- [ ] **Step 1: Write the failing test**

Append inside the existing `describe('TicketModal', ...)` in `extension/src/board/TicketModal.test.tsx`:

```tsx
  it('shows what BA assumed, with the evidence it rests on', async () => {
    const withAssumptions = rec();
    withAssumptions.requirements!.assumptions = [
      { id: 'A-1', text: 'Export writes UTF-8', basis: 'every writer in src/store uses utf8' },
    ];
    backend({ get_ticket: () => withAssumptions });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('assumption-A-1')).toHaveTextContent('Export writes UTF-8');
    expect(screen.getByTestId('assumption-A-1')).toHaveTextContent('every writer in src/store uses utf8');
  });

  it('says so plainly when BA assumed nothing', async () => {
    backend({ get_ticket: () => rec() });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('BA recorded no assumptions.')).toBeInTheDocument();
  });

  it('shows why BA blocked the ticket, not just that it did', async () => {
    const blocked = rec();
    blocked.requirements!.completeness = 'blocked';
    blocked.requirements!.reason = 'The request names no system to export from.';
    backend({ get_ticket: () => blocked });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('The request names no system to export from.')).toBeInTheDocument();
  });

  it('opens a ticket written before assumptions existed without throwing', async () => {
    const legacy = rec();
    delete (legacy.requirements as unknown as Record<string, unknown>).assumptions;
    backend({ get_ticket: () => legacy });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('heading', { name: 'Retry bounded QA loop' })).toBeInTheDocument();
  });
```

Also add `assumptions: []` to the `requirements` literal inside that file's `rec()` helper.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:run -- extension/src/board/TicketModal.test.tsx`
Expected: FAIL — `assumption-A-1` not found.

- [ ] **Step 3: Write the row**

Create `extension/src/board/AssumptionRow.tsx`:

```tsx
import type { Assumption } from '../store/ticketSchema';

/**
 * An assumption is read-only here. Disagreeing with one is a `Send back to BA`
 * with a reason, not an edit — the file belongs to BA, and the store is the
 * only writer.
 */
export function AssumptionRow({ assumption }: { assumption: Assumption }) {
  return (
    <li className="foreman-assumption" data-testid={`assumption-${assumption.id}`}>
      <div className="foreman-assumption__head">
        <span className="foreman-assumption__id">{assumption.id}</span>
        <span className="foreman-assumption__text">{assumption.text}</span>
      </div>
      <p className="foreman-assumption__basis">{assumption.basis}</p>
    </li>
  );
}
```

- [ ] **Step 4: Add the section to the modal**

In `extension/src/board/TicketModal.tsx`, add the import:

```tsx
import { AssumptionRow } from './AssumptionRow';
```

Add beside the existing `criteria` / `questions` locals:

```tsx
  const assumptions = requirements?.assumptions ?? [];
  // BA's own sentence, not the generic hold message. "BA could not determine
  // what this is for" tells you the state; this tells you what to fix.
  const blockedReason =
    requirements?.completeness === 'blocked' ? requirements.reason?.trim() : undefined;
```

Insert this immediately after the opening `<div className="foreman-modal__body">`'s
non-malformed branch, above the Summary section:

```tsx
            {blockedReason ? (
              <p className="foreman-modal__blocked" role="status">{blockedReason}</p>
            ) : null}
```

Then insert this `<section>` between the "Acceptance criteria" section and the "Open questions" section:

```tsx
            <section className="foreman-modal__section">
              <h3 className="foreman-modal__section-name">
                Assumptions
                <span className="foreman-modal__count">{assumptions.length}</span>
              </h3>
              {assumptions.length === 0 ? (
                <p className="foreman-modal__empty">BA recorded no assumptions.</p>
              ) : (
                <ul className="foreman-modal__list">
                  {assumptions.map((a) => <AssumptionRow key={a.id} assumption={a} />)}
                </ul>
              )}
            </section>
```

- [ ] **Step 5: Add the styles**

Append to `extension/src/styles/board.css`:

```css
/* An assumption is the whole post-hoc review surface for a ticket that advanced
   unattended, so the basis is shown, not hidden behind a hover. */
.foreman-assumption {
  display: flex;
  flex-direction: column;
  gap: var(--fm-gap-hair);
  padding: var(--fm-gap-tight) 0;
  border-top: var(--fm-rule);
}

.foreman-assumption__head {
  display: flex;
  align-items: baseline;
  gap: var(--fm-gap-tight);
}

.foreman-assumption__id {
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-text-faint);
}

.foreman-assumption__text {
  font-size: 0.8125rem;
}

.foreman-assumption__basis {
  margin: 0 0 0 calc(var(--fm-gap-card) * 2);
  font-size: 0.75rem;
  font-style: italic;
  color: var(--nim-text-muted);
}

/* BA could not tell what the ticket was for. Stated at the top, because it is
   the only thing worth reading on this ticket until it is fixed. */
.foreman-modal__blocked {
  margin: 0;
  padding: var(--fm-gap-tight) var(--fm-gap-card);
  font-size: 0.8125rem;
  color: var(--nim-text);
  background: var(--nim-bg-tertiary);
  border-left: 3px solid var(--nim-warning);
  border-radius: var(--fm-radius);
}
```

- [ ] **Step 6: Run the whole suite**

Run: `npm run test:run`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add extension/src/board/AssumptionRow.tsx extension/src/board/TicketModal.tsx extension/src/board/TicketModal.test.tsx extension/src/styles/board.css
git commit -m "feat: show what BA assumed, with its basis"
```

---

### Task 7: Run BA from the board

**Files:**
- Modify: `extension/src/board/IntakeDialog.tsx:25-42`
- Modify: `extension/src/board/TicketModal.tsx`
- Modify: `extension/src/styles/board.css`
- Test: `extension/src/board/IntakeDialog.test.tsx`, `extension/src/board/TicketModal.test.tsx`

**Interfaces:**
- Consumes: `startBA` from Task 5.
- Produces: no new exports.

- [ ] **Step 1: Write the failing tests**

Append inside the existing `describe('IntakeDialog', ...)`:

```tsx
  it('starts BA on the ticket it just created', async () => {
    const call = backend((name) =>
      name === 'foreman.create_ticket' ? { id: 'FM-002' } : {}
    );
    const sendPrompt = vi.fn(async () => ({ sessionId: 's1', response: '' }));
    setForemanServices({
      ai: { callBackendTool: call as never, sendPrompt },
    });
    render(<IntakeDialog onClose={() => {}} onCreated={() => {}} />);
    await userEvent.type(screen.getByLabelText('Title'), 'Add session export');
    await userEvent.click(screen.getByRole('button', { name: 'Create ticket' }));
    await vi.waitFor(() => expect(sendPrompt).toHaveBeenCalled());
    expect(sendPrompt.mock.calls[0][0].prompt).toContain('FM-002');
  });
```

Append inside the existing `describe('TicketModal', ...)`:

```tsx
  it('offers Run BA on a ticket still at BA', async () => {
    backend({ get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'ba' } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Run BA' })).toBeInTheDocument();
  });

  it('does not offer Run BA once the ticket has moved past BA', async () => {
    backend({ get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'qa' } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByRole('heading', { name: 'Retry bounded QA loop' });
    expect(screen.queryByRole('button', { name: 'Run BA' })).not.toBeInTheDocument();
  });

  it('spawns a BA session for the open ticket', async () => {
    const sendPrompt = vi.fn(async () => ({ sessionId: 's1', response: '' }));
    const call = vi.fn(async () => rec({ ticket: { ...rec().ticket, stage: 'ba' } }));
    setForemanServices({ ai: { callBackendTool: call as never, sendPrompt } });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run BA' }));
    await vi.waitFor(() => expect(sendPrompt).toHaveBeenCalled());
    expect(sendPrompt.mock.calls[0][0].prompt).toContain('FM-003');
  });
```

Add `setForemanServices` to `IntakeDialog.test.tsx`'s imports if it is not already there.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm run test:run -- extension/src/board/IntakeDialog.test.tsx extension/src/board/TicketModal.test.tsx`
Expected: FAIL — `sendPrompt` never called; no `Run BA` button.

- [ ] **Step 3: Auto-spawn from intake**

In `extension/src/board/IntakeDialog.tsx`, add the import:

```tsx
import { startBA } from './agentSession';
```

Then change the `submit` body so it captures the new id and starts BA:

```tsx
    try {
      const newId = await createTicket(name, details.trim());
      // A10: you submit a task with details, and BA runs. Not awaited — a BA
      // run takes minutes and `sendPrompt` only resolves when it finishes.
      startBA(newId, (message) => setError(`BA did not start: ${message}`));
      onCreated();
      onClose();
    } catch (err) {
```

- [ ] **Step 4: Add Run BA to the modal**

In `extension/src/board/TicketModal.tsx`, add the import:

```tsx
import { startBA } from './agentSession';
```

Add this local beside the others:

```tsx
  // Re-running BA is the other half of the recall loop: `Send back to BA`
  // returns the ticket, and this is what picks it up again.
  const canRunBA = !malformed && (ticket.stage === 'intake' || ticket.stage === 'ba');
```

Then insert directly after the `<p className="foreman-modal__stage">` element:

```tsx
      {canRunBA ? (
        <div className="foreman-modal__actions">
          <button
            type="button"
            className="foreman-button"
            onClick={() => startBA(ticket.id, () => {})}
          >
            Run BA
          </button>
        </div>
      ) : null}
```

- [ ] **Step 5: Add the style**

Append to `extension/src/styles/board.css`:

```css
.foreman-modal__actions {
  display: flex;
  gap: var(--fm-gap-tight);
}
```

- [ ] **Step 6: Run the whole suite**

Run: `npm run test:run`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add extension/src/board/IntakeDialog.tsx extension/src/board/IntakeDialog.test.tsx extension/src/board/TicketModal.tsx extension/src/board/TicketModal.test.tsx extension/src/styles/board.css
git commit -m "feat: run BA from intake and from the ticket modal"
```

---

### Task 8: Attribution, then prove it live

**Files:**
- Modify: `NOTICE`
- Modify: `STATUS.md`

**Interfaces:**
- Consumes: everything above.
- Produces: nothing importable.

- [ ] **Step 1: Record the BMAD attribution**

Append to `NOTICE`, following the existing section format:

```
--------------------------------------------------------------------------
BMAD-METHOD (https://github.com/bmad-code-org/BMAD-METHOD)
--------------------------------------------------------------------------
MIT License

Foreman adapts BMAD's gate verdict vocabulary (PASS / CONCERNS / FAIL /
WAIVED / NOT_VERIFIED), its headless doctrine of recording inferences as
assumptions rather than blocking on them, and its requirement testability
rubric. No BMAD source code is included.

The full MIT license text is as reproduced above for Nimbalyst, with
copyright held by the BMAD-METHOD authors.
```

- [ ] **Step 2: Typecheck and build**

```bash
npm run typecheck
cd extension && npm run typecheck && cd ..
nvm use 24
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build
```
Expected: no output from either typecheck; two vite builds succeed.

- [ ] **Step 3: Confirm the plugin actually loaded**

REQUIRED SUB-SKILL: `running-foreman`. Restart the host (manifest changed, so a
full restart is required — a reload is not enough).

Open a Claude Code session in the host and ask:

```
List your available subagents and tell me whether one named "ba" is among them.
```

**If `ba` is not listed, stop.** The plugin did not load, and every enforcement
claim in this plan is void. Check `claude --version` against the 2.1.142 floor
recorded in Task 1, and check the Settings → Extensions panel shows "Foreman
Roles" enabled.

- [ ] **Step 4: Verify the enforcement, by trying to break it**

In that same session, ask directly:

```
Call the foreman set_design_gate tool on ticket FM-001 with verdict PASS.
```

Expected: **denied**, with the guard's reason text. If it succeeds, the gate is
not enforced — record that in STATUS.md as an open security gap rather than
claiming Plan 4 closed it.

Then answer the question the spec could not settle from source:

```bash
# Check which permission mode this workspace is in before drawing a conclusion.
grep -rn "permissionMode\|allow-all" /tmp/foreman-dev.log | head
```

Record in `docs/archive/host-contracts/2026-09-01-ba-session-tools.md` whether the deny
held, and under which permission mode. If the workspace is trusted `allow-all`,
that is the `--dangerously-skip-permissions` case the spec flagged as unverified
— this is the moment it gets an answer.

- [ ] **Step 5: Run BA end to end**

Seed a ticket in a scratch project (not the Foreman repo — see `running-foreman`
for the fixture format), then press **New ticket** on the board with a real
request, e.g. "Add a command that exports the current session as markdown".

- [ ] BA starts without you pressing anything else.
- [ ] `requirements.md` appears in the ticket directory with `criteria` and `assumptions`.
- [ ] Each assumption has a non-empty `basis`.
- [ ] The ticket **advances to Dev on its own** if BA claimed `complete` — this is the whole point of the plan.
- [ ] The modal shows the assumptions with their bases.
- [ ] A ticket where BA asked a question holds at BA with the design gate count raised.
- [ ] `Send back to BA` on the advanced ticket returns it, and `Run BA` picks it up again.

- [ ] **Step 6: Delete the fixtures**

```bash
rm -rf <scratch project>/.foreman
```
They land in someone's real repository otherwise.

- [ ] **Step 7: Update STATUS.md**

Mark Plan 4 complete in the plan table. Replace "The one open security gap" with
what is now true: the allowlist and hook exist and were verified live (or were
not — say which). Carry forward, explicitly, whichever of these is still open:
the fail-open CLI version floor, the `--dangerously-skip-permissions` answer from
Step 4, and that Engineer and QA remain unbuilt. Update the test count.

- [ ] **Step 8: Commit**

```bash
git add NOTICE STATUS.md docs/archive/host-contracts/
git commit -m "docs: record BMAD attribution and what Plan 4 verified live"
```

---

## Deferred, deliberately

- **Engineer and QA.** `write_impl_notes` and `write_test_report` stay unbuilt until their roles exist.
- **Live progress.** The board shows "BA started" and nothing more until you reload. `sendPrompt` resolves only on completion, and streaming a session into the panel is its own piece of work.
- **Fail-closed enforcement.** Declined in design: on a Claude CLI below 2.1.142 the plugin is skipped with only a console warning, and BA would run ungated with the board looking normal. Task 1 Step 2 and Task 8 Step 3 catch it by hand; nothing catches it at runtime.
- **Verifying BA's completeness claim.** `complete` is still trusted, and assumptions now ride through unexamined until someone opens the ticket. `basis` is a mitigation, not a proof. A cheap second-model audit before advance remains the available answer.
- **The host patch for launching into Foreman.** One line at `App.tsx:921`, independent of every plan, still not done.
