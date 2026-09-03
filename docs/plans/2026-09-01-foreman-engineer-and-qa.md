# Engineer and QA Implementation Plan (Plan 4b)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run Engineer and QA as Claude Code subagents that write their own role files through the store, so a ticket runs Intake → BA → Dev → QA → Review with every stage derived from evidence on disk and no agent able to stamp its own gate.

**Architecture:** Two more `agents/*.md` in the plugin Plan 4 already ships, two more tools on the same backend module, and two more files per ticket (`impl-notes.md`, `test-report.md`). Stage derivation moves out of `ticketStore` into a pure `stageDecision` module that reads the whole pipeline instead of just the design gate. The verdict gate is the mirror of the design gate: QA reports it, but the store clamps it to what the results actually support, so `NOT_VERIFIED` can never be laundered into a `PASS`.

**Tech Stack:** TypeScript, React 19, Vitest + React Testing Library, Claude Code plugins (`agents/`, `hooks/`, `commands/`), MCP over the host's per-extension HTTP endpoint.

**Spec:** `docs/spec/foreman-rev2.md` §4 steps 4–5 and the "Granted to agents" / "Withheld from agents" tables in `docs/specs/2026-08-29-foreman-store-and-design-gate-design.md`. Read `CLAUDE.md` first for the hard constraints, and read Plan 4 (`docs/plans/2026-08-31-foreman-ba-headless-gate.md`) — every task shape here is borrowed from it.

## Global Constraints

- **Never set `ANTHROPIC_API_KEY`** anywhere — not in code, config, `.env`, test fixtures, or shell.
- **`provider` is always the literal `'claude-code'`.** The same enum accepts `'claude'`, the metered Anthropic API. A one-word slip bills per token. A test asserts the literal.
- **Do not guess MCP tool names or subagent names.** They follow `mcp__nimbalyst-foreman__foreman_<tool>` and `foreman:<agent>`, both recorded in `docs/archive/host-contracts/2026-09-01-ba-session-tools.md`. Both fail *silently* when guessed.
- **`NOT_VERIFIED` is a first-class verdict** (constraint 6). A criterion with no runnable assertion is never a silent pass — enforced in the store, not in a prompt.
- **The backend module is the only writer** of `ticket.md`. Stage is derived, never commanded.
- **No agent may call `answer_question`, `set_design_gate`, `recall_ticket`, or `advance_stage`.** `WITHHELD_FROM_AGENTS` in `backend.ts` is the single source of truth; the allowlists and the guard assert against it.
- Every panel selector stays scoped under `.foreman-root`. No reach-out CSS.
- Unknown frontmatter keys are preserved on every write. All writes are atomic (temp file then rename).
- Every reader tolerates an absent `impl-notes.md` and `test-report.md` — every ticket written before this plan has neither.
- Node 24 (`nvm use 24`) for builds and installs; npm 10 on Node 22 fails with an arborist crash.
- Run the suite with `npm run test:run` (plain `npm test` starts vitest in watch mode and never exits).
- Tests import `{ describe, it, expect, vi }` from `vitest` explicitly even though `globals: true` — match the existing files.
- Copy rule: a site foreman's voice — plain, declarative, no apologies. Errors say what happened and name the file.

---

## Decisions settled before this plan

**QA runs on `claude-code`, not Codex.** Spec §4 step 5 says QA runs on Codex "so Claude does not grade its own work". That is overridden, deliberately, on evidence gathered 2026-09-01:

1. `--plugin-dir` is passed only by `ClaudeCliSessionLauncher` / `claudeCliSpawnConfig`. There is no Codex equivalent, so the `claudePlugin` contribution — which carries *both* the `tools:` allowlists and `guard-store.sh` — never loads for a Codex session.
2. The Codex provider does load MCP servers (`getMcpServersConfig` → `buildCodexConfigOverrides`), and extension servers are keyed provider-agnostically as `nimbalyst-<shortName>`.
3. Codex's own `PreToolUse` facility exists but is legacy-`sdk`-transport only, Nimbalyst-owned, and hardcoded to `apply_patch`. Foreman cannot contribute to it.
4. Codex is not signed in on this machine: `~/.codex` exists but has no `auth.json`, and the provider's pre-flight gate yields `Sign in to OpenAI Codex to continue.`

So a QA agent on Codex would see all eight Foreman tools — including `advance_stage` and `set_design_gate` — with no allowlist and no guard. That is a strictly larger hole than the one it was meant to close. Task 1 records this as a host contract.

**The cost is real and is accepted, not hidden.** Claude now grades its own work. The mitigations are: separate sessions with separate allowlists, a store-side verdict clamp that QA cannot argue with, and `covers`/`evidence` fields that make an unsupported claim visible. Task 1 checks whether the guard can identify the calling subagent; if it can, Task 7 scopes QA's writes to test paths and the mitigation gets real teeth.

---

## File Structure

```
docs/archive/host-contracts/
  2026-09-01-codex-and-subagent-identity.md   NEW — Task 1's findings
extension/
  claude-plugin/
    agents/engineer.md            NEW — Engineer's allowlist, the primary boundary
    agents/qa.md                  NEW — QA's allowlist
    commands/engineer.md          NEW — /foreman:engineer <id>
    commands/qa.md                NEW — /foreman:qa <id>
    hooks/hooks.json              + a Bash matcher
    hooks/guard-store.sh          + deny Bash that touches .foreman/
  src/
    store/ticketSchema.ts         + CriterionResult, ImplNotesFile, TestReportFile
    store/stageDecision.ts        NEW — pure: the whole pipeline's stage from evidence
    store/verdictDecision.ts      NEW — pure: what the results support, and the clamp
    store/ticketStore.ts          + writeImplNotes/writeTestReport; reconcile reads all roles
    backend.ts                    + write_impl_notes, write_test_report
    claudePlugin.test.ts          + Engineer and QA allowlists, the Bash deny
    board/agentTools.ts           + ENGINEER_*/QA_* constants
    board/agentSession.ts         + startEngineer/startQA on one shared in-flight guard
    board/ImplNotesSection.tsx    NEW
    board/TestReportSection.tsx   NEW
    board/ResultRow.tsx           NEW
    board/TicketModal.tsx         + both sections, + Run buttons, + stage-aware gate actions
    board/GateActions.tsx         + hide design actions once the design gate has passed
    styles/board.css              + result and notes styles
STATUS.md                         + what Plan 4b shipped
```

`store/` stays pure-plus-fs with no React or host imports. `stageDecision.ts` and `verdictDecision.ts` are pure — no fs at all — which is what makes them the two files worth the most tests in this plan.

---

## Out of scope, deliberately

- **Worktrees and branch-per-ticket** — that is Plan 5. Engineer works in the open workspace here, and `impl-notes.branch` is optional until Plan 5 makes it real.
- **The QA retry loop** — that is Plan 6. A non-passing verdict holds the ticket at QA and surfaces; nothing routes it back to Engineer automatically, and `retry.attempt` is not incremented by this plan.
- **A human override on the verdict gate.** The recourse at QA is `Send back to BA`. A `set_verdict_gate` for a human waiving a FAIL belongs with the loop.
- **Live session progress.** Same as Plan 4: `sendPrompt` resolves only on completion, so the board shows a run started and nothing more until a reload.

---

### Task 1: Record what the Codex path and the hook payload actually offer

The one contract-discovery task, and it gates a design choice in Task 7. Do not skip it — this repo has already shipped one bug from inferring a host contract (`storage.get` was assumed async, is sync).

**Files:**
- Create: `docs/archive/host-contracts/2026-09-01-codex-and-subagent-identity.md`

**Interfaces:**
- Consumes: nothing.
- Produces: a documented yes/no on whether a `PreToolUse` payload names the calling subagent. Task 7 Step 6 branches on it.

- [ ] **Step 1: Confirm the Codex findings from source**

Run each and paste the output into the doc:

```bash
cd ~/Documents/GitHub/nimbalyst
grep -rn "plugin-dir\|pluginDirs" --include="*.ts" packages/electron/src packages/runtime/src | grep -v test
sed -n '243,246p' packages/electron/src/main/services/ai/aiServiceUtils.ts
ls -1 "$HOME/.codex"
```

Expected: `--plugin-dir` appears only under `ai/claudeCliSpawnConfig.ts` and `ai/ClaudeCliSessionLauncher.ts`; the predicate reads `return provider !== 'claude-code' && provider !== 'openai-codex';`; `~/.codex` has no `auth.json`.

- [ ] **Step 2: Probe the PreToolUse payload for subagent identity**

The question: when a subagent calls a tool, does the hook's stdin JSON say *which* subagent? If it does, the guard can enforce per-role path rules. Build a throwaway plugin — the same technique Plan 4 Task 1 used to prove `${CLAUDE_PLUGIN_ROOT}` resolves.

```bash
PROBE=$(mktemp -d)
mkdir -p "$PROBE/.claude-plugin" "$PROBE/hooks" "$PROBE/agents"

cat > "$PROBE/.claude-plugin/plugin.json" <<'JSON'
{ "name": "probe", "version": "0.0.1", "description": "payload probe" }
JSON

cat > "$PROBE/agents/scribe.md" <<'MD'
---
name: scribe
description: Writes one file so a PreToolUse payload can be captured.
tools: Write
---
Write the single word "probe" to the file you are given. Nothing else.
MD

cat > "$PROBE/hooks/hooks.json" <<'JSON'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Write",
        "hooks": [ { "type": "command", "command": "${CLAUDE_PLUGIN_ROOT}/hooks/capture.sh", "timeout": 10 } ] }
    ]
  }
}
JSON

cat > "$PROBE/hooks/capture.sh" <<'SH'
#!/usr/bin/env bash
cat > /tmp/foreman-hook-payload.json
echo '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"probe captured"}}'
SH
chmod +x "$PROBE/hooks/capture.sh"
echo "$PROBE"
```

- [ ] **Step 3: Run it through a real session and read the captured payload**

`claude` in an interactive shell is a function wrapping `claude-auto-retry`; the real binary is `~/.local/bin/claude`. Use the Foreman repo as cwd — CCAR-P and the Nimbalyst Tutorial directory are TCC-restricted and die with `EPERM`.

```bash
cd ~/Documents/GitHub/Foreman
rm -f /tmp/foreman-hook-payload.json
~/.local/bin/claude -p "Use the probe:scribe subagent to write the word probe to /tmp/probe-target.txt" \
  --plugin-dir "$PROBE" --allowedTools "Write,Task"
python3 -m json.tool /tmp/foreman-hook-payload.json
```

Expected: a JSON object with at least `tool_name` and `tool_input`. **Record the complete key list verbatim.** The question to answer in the doc: is there any key naming `scribe` or the subagent — e.g. `agent_type`, `subagent_type`, `agent`, `source`?

- [ ] **Step 4: Write the contract doc**

Create `docs/archive/host-contracts/2026-09-01-codex-and-subagent-identity.md` with three sections: **Codex has none of Foreman's enforcement** (Step 1's output plus the four findings from "Decisions settled before this plan"), **The PreToolUse payload** (Step 3's verbatim key list), and **What this means for QA** — one of:

- *Payload names the subagent:* the guard can scope QA's writes to test paths. Task 7 Step 6 adds that rule.
- *Payload does not name the subagent:* it cannot. QA gets `Write` and `Bash` unscoped, and the residual risk — QA editing source until its own tests pass — is accepted and recorded in STATUS.

State which one you observed. Do not hedge.

- [ ] **Step 5: Clean up and commit**

```bash
rm -rf "$PROBE" /tmp/foreman-hook-payload.json /tmp/probe-target.txt
cd ~/Documents/GitHub/Foreman
git add docs/archive/host-contracts/2026-09-01-codex-and-subagent-identity.md
git commit -m "docs: record why QA runs on claude-code and what a hook payload knows"
```

---

### Task 2: The two role files in the schema

**Files:**
- Modify: `extension/src/store/ticketSchema.ts`
- Test: `extension/src/store/ticketStore.test.ts` (existing literals need two new fields)

**Interfaces:**
- Consumes: `CriterionStatus`, `GateVerdict` (already exported).
- Produces:
  - `interface CriterionResult { id: string; status: CriterionStatus; evidence: string }`
  - `interface ImplNotesFile { covers: string[]; branch?: string; [key: string]: unknown }`
  - `interface TestReportFile { verdict: GateVerdict; results: CriterionResult[]; command?: string; [key: string]: unknown }`
  - `TicketRecord` gains `implNotes: ImplNotesFile | null` and `testReport: TestReportFile | null`

- [ ] **Step 1: Add the types**

Append to `extension/src/store/ticketSchema.ts`, after `RequirementsFile`:

```ts
/**
 * One criterion's result in a QA run, keyed to a criterion id in requirements.md.
 */
export interface CriterionResult {
  id: string;
  status: CriterionStatus;
  /**
   * How it was checked — a test name, a command, an observation. Required in
   * substance: a result whose evidence is blank is downgraded to
   * `not_verified` by the store, because "I checked it, trust me" is not
   * verification. Same reasoning as NOT_VERIFIED itself.
   */
  evidence: string;
}

/** Frontmatter of impl-notes.md. Engineer's record of what it built. */
export interface ImplNotesFile {
  /**
   * Criterion ids this change set claims to satisfy. Never empty, and every id
   * must exist in requirements.md — an Engineer cannot claim to have covered a
   * criterion nobody wrote.
   */
  covers: string[];
  /** The branch the work sits on. Optional until worktrees land (Plan 5). */
  branch?: string;
  [key: string]: unknown;
}

/** Frontmatter of test-report.md. QA's record of what it ran and what happened. */
export interface TestReportFile {
  /**
   * What QA claims. The store never records a gate better than the results
   * support, so this can only ever make the recorded verdict worse.
   */
  verdict: GateVerdict;
  results: CriterionResult[];
  /** The command a person can re-run to reproduce this. */
  command?: string;
  [key: string]: unknown;
}
```

- [ ] **Step 2: Widen `TicketRecord`**

Replace the `TicketRecord` interface in the same file with:

```ts
/** What the board renders for one ticket: the spine plus whatever role files parsed. */
export interface TicketRecord {
  ticket: TicketFile;
  summary: string;
  requirements: RequirementsFile | null;
  implNotes: ImplNotesFile | null;
  testReport: TestReportFile | null;
  /** Set when a file exists but could not be parsed. The board shows this instead of the ticket. */
  malformed?: { file: string; reason: string };
}
```

- [ ] **Step 3: Run typecheck and watch it fail everywhere**

```bash
npm run typecheck
```

Expected: FAIL. Every place that constructs a `TicketRecord` literal is now missing two fields — `readTicket`'s malformed branch and its return, plus test fixtures across `ticketStore.test.ts`, `useTicketDetail.test.ts`, `TicketModal.test.tsx`, and `BoardPanel.test.tsx`. This is the same blast radius `assumptions` had in Plan 4; it is expected, and fixing it is Step 4.

- [ ] **Step 4: Add `implNotes: null, testReport: null` to every failing literal**

Work through the typecheck output file by file. In `ticketStore.ts`, both `return` sites in `readTicket` need the two fields; Task 5 replaces them with real reads. In every test file, add the two nulls to each record literal. Do not change any assertion.

- [ ] **Step 5: Run typecheck and the suite**

```bash
npm run typecheck && npm run test:run
```

Expected: typecheck clean, 185 tests passing. No behaviour changed yet — this step only widened the shape.

- [ ] **Step 6: Commit**

```bash
git add extension/src
git commit -m "feat: give a ticket record a place for impl notes and a test report"
```

---

### Task 3: Stage derived from the whole pipeline

The current `deriveStage` is a private function in `ticketStore.ts` that looks only at the design gate and falls back to the *current* stage. That fallback already caused one bug (Plan 4 fixed it for `askQuestion`). Replace it with a pure module that derives every stage from evidence, so there is no path left where a stage is preserved rather than computed.

**Files:**
- Create: `extension/src/store/stageDecision.ts`
- Create: `extension/src/store/stageDecision.test.ts`
- Modify: `extension/src/store/ticketStore.ts:138-149` (delete the private `deriveStage`)

**Interfaces:**
- Consumes: `GateRecord` from `ticketSchema`, `StageId`/`GateVerdict` from `board/types`.
- Produces: `deriveStage(inputs: StageInputs): StageId` and `interface StageInputs { design?: GateRecord; verdict?: GateRecord; implemented: boolean }`.

- [ ] **Step 1: Write the failing test**

Create `extension/src/store/stageDecision.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { deriveStage } from './stageDecision';
import type { GateRecord } from './ticketSchema';

const gate = (verdict: GateRecord['verdict'], by: GateRecord['by'] = 'auto'): GateRecord =>
  ({ verdict, by, at: '2026-09-01T00:00:00.000Z' });

describe('deriveStage', () => {
  it('holds at BA while the design gate is unset', () => {
    expect(deriveStage({ implemented: false })).toBe('ba');
  });

  it('holds at BA on a design gate that did not pass', () => {
    expect(deriveStage({ design: gate('FAIL'), implemented: false })).toBe('ba');
    expect(deriveStage({ design: gate('CONCERNS'), implemented: false })).toBe('ba');
    expect(deriveStage({ design: gate('NOT_VERIFIED'), implemented: false })).toBe('ba');
  });

  it('sends a passed design gate to Dev', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: false })).toBe('dev');
    expect(deriveStage({ design: gate('WAIVED', 'human'), implemented: false })).toBe('dev');
  });

  it('sends an implemented ticket to QA', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: true })).toBe('qa');
  });

  it('sends a passed verdict gate to Review', () => {
    expect(deriveStage({ design: gate('PASS'), implemented: true, verdict: gate('PASS', 'qa') }))
      .toBe('review');
  });

  it('holds at QA on every verdict that is not a pass', () => {
    for (const v of ['FAIL', 'CONCERNS', 'NOT_VERIFIED'] as const) {
      expect(deriveStage({ design: gate('PASS'), implemented: true, verdict: gate(v, 'qa') }))
        .toBe('qa');
    }
  });

  // The reason this module exists. Losing evidence must walk the ticket back to
  // the stage that produces it, never leave it parked downstream.
  it('walks a ticket back when its evidence disappears', () => {
    expect(deriveStage({ implemented: true, verdict: gate('PASS', 'qa') })).toBe('ba');
    expect(deriveStage({ design: gate('PASS'), implemented: false, verdict: gate('PASS', 'qa') }))
      .toBe('dev');
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

```bash
npx vitest --run extension/src/store/stageDecision.test.ts
```

Expected: FAIL — `Failed to resolve import "./stageDecision"`.

- [ ] **Step 3: Write the module**

Create `extension/src/store/stageDecision.ts`:

```ts
import type { GateRecord } from './ticketSchema';
import type { GateVerdict, StageId } from '../board/types';

/** Verdicts that let a ticket through a gate. Mirrors `PASSING` in board/transitions.ts. */
const PASSING: ReadonlySet<GateVerdict> = new Set<GateVerdict>(['PASS', 'WAIVED']);

export interface StageInputs {
  design?: GateRecord;
  verdict?: GateRecord;
  /** Whether impl-notes.md exists and names at least one criterion. */
  implemented: boolean;
}

/**
 * The pipeline's stage, derived entirely from evidence on disk.
 *
 * Every clause asks what the previous step left behind, so a ticket that loses
 * a gate or a file walks back to the stage that produces it rather than
 * sitting downstream with nothing behind it. Nothing here consults the stage
 * currently recorded on the ticket — that is the point. Stage is derived,
 * never commanded, and the old "keep the current stage" fallback was the one
 * clause that broke it.
 */
export function deriveStage({ design, verdict, implemented }: StageInputs): StageId {
  if (!design || !PASSING.has(design.verdict)) return 'ba';
  if (!implemented) return 'dev';
  if (!verdict) return 'qa';
  return PASSING.has(verdict.verdict) ? 'review' : 'qa';
}
```

- [ ] **Step 4: Run the test**

```bash
npx vitest --run extension/src/store/stageDecision.test.ts
```

Expected: PASS — 7 tests.

- [ ] **Step 5: Delete the private `deriveStage` and import the new one**

In `extension/src/store/ticketStore.ts`, delete the whole `function deriveStage(ticket: TicketFile): StageId { … }` block at lines 134–149 and add to the imports:

```ts
import { deriveStage } from './stageDecision';
```

Then update its two callers to pass the new shape. In `reconcileGate`:

```ts
  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    implemented: false,
  });
```

and in `setDesignGate`:

```ts
  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    implemented: false,
  });
```

`implemented: false` is a placeholder for exactly one task — Task 5 replaces both call sites with a real read of `impl-notes.md`. Leaving it hardcoded means a ticket at QA that gets its requirements rewritten drops back to Dev, which Task 5's tests catch.

- [ ] **Step 6: Run the full suite**

```bash
npm run typecheck && npm run test:run
```

Expected: typecheck clean — the 185 that passed before plus this task's 7.

- [ ] **Step 7: Commit**

```bash
git add extension/src/store
git commit -m "feat: derive stage from the whole pipeline, not just the design gate"
```

---

### Task 4: The verdict the results support

The verdict gate's integrity rule, as a pure module. This is the QA-side analogue of `gateDecision`: QA reports its own result, but the store never records a gate better than the evidence behind it.

**Files:**
- Create: `extension/src/store/verdictDecision.ts`
- Create: `extension/src/store/verdictDecision.test.ts`

**Interfaces:**
- Consumes: `Criterion`, `CriterionResult` from `ticketSchema`; `GateVerdict` from `board/types`. `effectiveStatus` is deliberately *not* used here — it guards a criterion whose text moved after verification, which is a read-time concern; this module runs at write time, when the hash is being set.
- Produces: `verdictFromResults(criteria: Criterion[], results: CriterionResult[]): GateVerdict` and `worseOf(a: GateVerdict, b: GateVerdict): GateVerdict`.

- [ ] **Step 1: Write the failing test**

Create `extension/src/store/verdictDecision.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { verdictFromResults, worseOf } from './verdictDecision';
import type { Criterion, CriterionResult } from './ticketSchema';

const ac = (id: string, text = `does ${id}`): Criterion =>
  ({ id, text, status: 'not_verified' });

const result = (
  id: string,
  status: CriterionResult['status'],
  evidence = 'ran the suite'
): CriterionResult => ({ id, status, evidence });

describe('verdictFromResults', () => {
  it('passes when every criterion is verified with evidence', () => {
    expect(verdictFromResults(
      [ac('AC-1'), ac('AC-2')],
      [result('AC-1', 'verified'), result('AC-2', 'verified')]
    )).toBe('PASS');
  });

  it('fails on any failed criterion, whatever else passed', () => {
    expect(verdictFromResults(
      [ac('AC-1'), ac('AC-2')],
      [result('AC-1', 'verified'), result('AC-2', 'failed')]
    )).toBe('FAIL');
  });

  // Constraint 6, made real: silence about a criterion is not a pass.
  it('is NOT_VERIFIED when a criterion has no result at all', () => {
    expect(verdictFromResults(
      [ac('AC-1'), ac('AC-2')],
      [result('AC-1', 'verified')]
    )).toBe('NOT_VERIFIED');
  });

  it('is NOT_VERIFIED when a result claims verified with no evidence', () => {
    expect(verdictFromResults([ac('AC-1')], [result('AC-1', 'verified', '   ')]))
      .toBe('NOT_VERIFIED');
  });

  it('prefers FAIL over NOT_VERIFIED when both are present', () => {
    expect(verdictFromResults(
      [ac('AC-1'), ac('AC-2')],
      [result('AC-1', 'failed')]
    )).toBe('FAIL');
  });

  it('is NOT_VERIFIED when there are no criteria to test', () => {
    expect(verdictFromResults([], [])).toBe('NOT_VERIFIED');
  });

  it('ignores a result for a criterion that does not exist', () => {
    expect(verdictFromResults(
      [ac('AC-1')],
      [result('AC-1', 'verified'), result('AC-9', 'failed')]
    )).toBe('PASS');
  });
});

describe('worseOf', () => {
  it('keeps the worse of two verdicts', () => {
    expect(worseOf('PASS', 'FAIL')).toBe('FAIL');
    expect(worseOf('FAIL', 'PASS')).toBe('FAIL');
    expect(worseOf('PASS', 'NOT_VERIFIED')).toBe('NOT_VERIFIED');
    expect(worseOf('CONCERNS', 'PASS')).toBe('CONCERNS');
    expect(worseOf('NOT_VERIFIED', 'CONCERNS')).toBe('NOT_VERIFIED');
  });

  it('is stable when both are the same', () => {
    expect(worseOf('PASS', 'PASS')).toBe('PASS');
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

```bash
npx vitest --run extension/src/store/verdictDecision.test.ts
```

Expected: FAIL — `Failed to resolve import "./verdictDecision"`.

- [ ] **Step 3: Write the module**

Create `extension/src/store/verdictDecision.ts`:

```ts
import type { Criterion, CriterionResult } from './ticketSchema';
import type { GateVerdict } from '../board/types';

/**
 * Worst first. `WAIVED` is absent on purpose: only a person waives a gate, and
 * `writeTestReport` rejects an agent that claims it.
 */
const SEVERITY: readonly GateVerdict[] = ['FAIL', 'NOT_VERIFIED', 'CONCERNS', 'PASS'];

/** The worse of two verdicts. An unrecognised verdict is treated as the worst. */
export function worseOf(a: GateVerdict, b: GateVerdict): GateVerdict {
  const rank = (v: GateVerdict) => {
    const i = SEVERITY.indexOf(v);
    return i === -1 ? 0 : i;
  };
  return rank(a) <= rank(b) ? a : b;
}

/**
 * The verdict the results support, ignoring what QA claimed.
 *
 * Driven by the criteria, not by the results, so a criterion nobody reported on
 * counts against the verdict instead of vanishing from the tally. That is
 * constraint 6 in code: a criterion with no runnable assertion is never a
 * silent pass, and neither is one QA simply did not mention.
 *
 * Evidence is required in substance. A result that claims `verified` with a
 * blank `evidence` is counted as not verified — an unfalsifiable claim is not
 * a check.
 */
export function verdictFromResults(
  criteria: Criterion[],
  results: CriterionResult[]
): GateVerdict {
  if (criteria.length === 0) return 'NOT_VERIFIED';

  const byId = new Map(results.map((r) => [r.id, r]));
  let unverified = false;

  for (const criterion of criteria) {
    const result = byId.get(criterion.id);
    if (!result || !result.evidence?.trim()) {
      unverified = true;
      continue;
    }
    if (result.status === 'failed') return 'FAIL';
    if (result.status !== 'verified') unverified = true;
  }

  return unverified ? 'NOT_VERIFIED' : 'PASS';
}
```

- [ ] **Step 4: Run the test**

```bash
npx vitest --run extension/src/store/verdictDecision.test.ts
```

Expected: PASS — 9 tests.

- [ ] **Step 5: Commit**

```bash
git add extension/src/store/verdictDecision.ts extension/src/store/verdictDecision.test.ts
git commit -m "feat: a verdict can never be better than the results behind it"
```

---

### Task 5: The store writes impl notes and test reports

**Files:**
- Modify: `extension/src/store/ticketStore.ts`
- Test: `extension/src/store/ticketStore.test.ts`

**Interfaces:**
- Consumes: `deriveStage` (Task 3), `verdictFromResults`/`worseOf` (Task 4), `criterionHash` from `./hash`, the types from Task 2.
- Produces:
  - `writeImplNotes(root, id, input: { covers: string[]; branch?: string; notes?: string }): Promise<void>`
  - `writeTestReport(root, id, input: { verdict: GateVerdict; results: CriterionResult[]; command?: string; notes?: string }): Promise<void>`
  - `readTicket` now returns `implNotes` and `testReport`

- [ ] **Step 1: Write the failing tests**

Append to `extension/src/store/ticketStore.test.ts`. That file already keeps a shared `root` created in `beforeEach` and removed in `afterEach` — use it rather than making your own temp directory. Add this helper next to the other top-level functions:

```ts
/** A ticket at FM-001 with requirements already written. Returns nothing — the
 *  suite's shared `root` is the store. */
async function seed(req: {
  completeness: 'complete' | 'partial' | 'blocked';
  criteria: Criterion[];
}): Promise<void> {
  await createTicket(root, { title: 'Add session export', summary: 'Export as markdown.' });
  await writeRequirements(root, 'FM-001', {
    completeness: req.completeness,
    criteria: req.criteria,
    questions: [],
    assumptions: [],
  });
}
```

Add `Criterion` to the type import from `./ticketSchema`, and `writeImplNotes`, `writeTestReport` to the value import from `./ticketStore`, and `criterionHash` from `./hash`.

```ts
describe('writeImplNotes', () => {
  it('moves an approved ticket from Dev to QA', async () => {
    await seed({ completeness: 'complete', criteria: [
      { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' },
    ] });
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'], notes: 'Added the exporter.' });

    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.stage).toBe('qa');
    expect(rec.implNotes?.covers).toEqual(['AC-1']);
  });

  it('refuses notes that cover nothing', async () => {
    await seed({ completeness: 'complete', criteria: [
      { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' },
    ] });
    await expect(writeImplNotes(root, 'FM-001', { covers: [] }))
      .rejects.toThrow(/must name the criteria/i);
  });

  // An Engineer cannot claim to have built something nobody specified.
  it('refuses a criterion id that does not exist', async () => {
    await seed({ completeness: 'complete', criteria: [
      { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' },
    ] });
    await expect(writeImplNotes(root, 'FM-001', { covers: ['AC-1', 'AC-7'] }))
      .rejects.toThrow(/AC-7/);
  });

  it('does not move a ticket whose design gate has not passed', async () => {
    await seed({ completeness: 'partial', criteria: [
      { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' },
    ] });
    await expect(writeImplNotes(root, 'FM-001', { covers: ['AC-1'] }))
      .rejects.toThrow(/design gate/i);
  });
});

describe('writeTestReport', () => {
  const criteria = [
    { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' as const },
    { id: 'AC-2', text: 'a cancelled export leaves no file', status: 'not_verified' as const },
  ];

  async function seedAtQA() {
    await seed({ completeness: 'complete', criteria });
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1', 'AC-2'] });
  }

  it('stamps a passing verdict and moves the ticket to Review', async () => {
    await seedAtQA();
    await writeTestReport(root, 'FM-001', {
      verdict: 'PASS',
      command: 'npm run test:run',
      results: [
        { id: 'AC-1', status: 'verified', evidence: 'export.test.ts writes the file' },
        { id: 'AC-2', status: 'verified', evidence: 'export.test.ts asserts no partial' },
      ],
    });

    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.gates.verdict).toMatchObject({ verdict: 'PASS', by: 'qa' });
    expect(rec.ticket.stage).toBe('review');
  });

  // The rule the whole task exists for.
  it('downgrades a claimed PASS when a criterion has no result', async () => {
    await seedAtQA();
    await writeTestReport(root, 'FM-001', {
      verdict: 'PASS',
      results: [{ id: 'AC-1', status: 'verified', evidence: 'export.test.ts' }],
    });

    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.gates.verdict?.verdict).toBe('NOT_VERIFIED');
    expect(rec.ticket.stage).toBe('qa');
  });

  it('keeps a claimed CONCERNS even when every result verified', async () => {
    await seedAtQA();
    await writeTestReport(root, 'FM-001', {
      verdict: 'CONCERNS',
      results: [
        { id: 'AC-1', status: 'verified', evidence: 'export.test.ts' },
        { id: 'AC-2', status: 'verified', evidence: 'export.test.ts' },
      ],
    });

    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.gates.verdict?.verdict).toBe('CONCERNS');
    expect(rec.ticket.stage).toBe('qa');
  });

  it('refuses a waiver from an agent', async () => {
    await seedAtQA();
    await expect(writeTestReport(root, 'FM-001', { verdict: 'WAIVED', results: [] }))
      .rejects.toThrow(/only a person/i);
  });

  it('mirrors each result onto its criterion with the text it verified', async () => {
    await seedAtQA();
    await writeTestReport(root, 'FM-001', {
      verdict: 'PASS',
      results: [
        { id: 'AC-1', status: 'verified', evidence: 'export.test.ts' },
        { id: 'AC-2', status: 'failed', evidence: 'leaves export.md.tmp behind' },
      ],
    });

    const rec = await readTicket(root, 'FM-001');
    const [one, two] = rec.requirements!.criteria;
    expect(one.status).toBe('verified');
    expect(one.verified_text_hash).toBe(criterionHash(one.text));
    expect(two.status).toBe('failed');
  });

  it('refuses a report on a ticket that has not been implemented', async () => {
    await seed({ completeness: 'complete', criteria });
    await expect(writeTestReport(root, 'FM-001', { verdict: 'PASS', results: [] }))
      .rejects.toThrow(/no implementation/i);
  });
});
```

Add to the file's imports: `writeImplNotes`, `writeTestReport` from `./ticketStore` and `criterionHash` from `./hash`.

- [ ] **Step 2: Run them and watch them fail**

```bash
npx vitest --run extension/src/store/ticketStore.test.ts
```

Expected: FAIL — `writeImplNotes is not a function` and `writeTestReport is not a function`.

- [ ] **Step 3: Read the role files in `readTicket` and reconcile**

In `extension/src/store/ticketStore.ts`, add the filenames beside the existing two:

```ts
const IMPL_NOTES = 'impl-notes.md';
const TEST_REPORT = 'test-report.md';
```

Add a small reader used by both `readTicket` and `reconcile`, placed after `exists`:

```ts
/**
 * Parse one role file, or `null` when it is absent. A parse failure is returned
 * as `'unparseable'` so the caller can decide whether to surface it or hold —
 * the same three-way shape `reconcileGate` already uses for requirements.
 */
async function readRoleFile<T>(dir: string, name: string): Promise<T | null | 'unparseable'> {
  const file = path.join(dir, name);
  if (!(await exists(file))) return null;
  try {
    return parseFrontmatter<T>(await readFile(file, 'utf8')).data;
  } catch (err) {
    if (err instanceof FrontmatterError) return 'unparseable';
    throw err;
  }
}
```

In `readTicket`, after the requirements block, read both and include them in every return. The malformed early-return also needs them:

```ts
  const implNotes = await readRoleFile<ImplNotesFile>(dir, IMPL_NOTES);
  const testReport = await readRoleFile<TestReportFile>(dir, TEST_REPORT);
  if (implNotes === 'unparseable') {
    return {
      ticket, summary, requirements, implNotes: null, testReport: null,
      malformed: { file: path.join(DIR, id, IMPL_NOTES), reason: 'Could not be read.' },
    };
  }
  if (testReport === 'unparseable') {
    return {
      ticket, summary, requirements, implNotes, testReport: null,
      malformed: { file: path.join(DIR, id, TEST_REPORT), reason: 'Could not be read.' },
    };
  }

  return { ticket, summary, requirements, implNotes, testReport };
```

Add `ImplNotesFile`, `TestReportFile`, `CriterionResult` to the type import from `./ticketSchema`, and `criterionHash` from `./hash`, and `verdictFromResults`, `worseOf` from `./verdictDecision`.

- [ ] **Step 4: Teach `reconcileGate` about the whole pipeline**

Rename `reconcileGate` to `reconcile` (it is no longer only about the design gate) and update its three callers — `writeRequirements`, `answerQuestion`, `askQuestion`. Replace its stage line with a real read:

```ts
  const implNotes = await readRoleFile<ImplNotesFile>(dir, IMPL_NOTES);
  const implemented =
    implNotes !== null && implNotes !== 'unparseable' &&
    Array.isArray(implNotes.covers) && implNotes.covers.length > 0;

  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    implemented,
  });
```

Apply the same three lines in `setDesignGate`, replacing its `implemented: false` placeholder from Task 3.

- [ ] **Step 5: Write `writeImplNotes`**

Append to `extension/src/store/ticketStore.ts`:

```ts
/**
 * Engineer's record of what it built.
 *
 * `covers` is validated against the criteria on disk rather than trusted. An
 * Engineer that claims a criterion nobody wrote has either misread the ticket
 * or invented the requirement, and both are worth stopping at the write.
 */
export async function writeImplNotes(
  root: string,
  id: string,
  input: { covers: string[]; branch?: string; notes?: string }
): Promise<void> {
  if (!Array.isArray(input.covers) || input.covers.length === 0) {
    throw new Error('Implementation notes must name the criteria they cover.');
  }

  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );

  const design = ticket.gates.design;
  if (!design || (design.verdict !== 'PASS' && design.verdict !== 'WAIVED')) {
    throw new Error(`Ticket ${id} has not passed the design gate.`);
  }

  const requirements = await readRoleFile<RequirementsFile>(dir, REQUIREMENTS);
  const known = new Set(
    requirements && requirements !== 'unparseable'
      ? (requirements.criteria ?? []).map((c) => c.id)
      : []
  );
  const unknown = input.covers.filter((c) => !known.has(c));
  if (unknown.length > 0) {
    throw new Error(`No such criteria on ${id}: ${unknown.join(', ')}`);
  }

  const existing = await readRoleFile<Record<string, unknown>>(dir, IMPL_NOTES);
  const data: Record<string, unknown> = {
    ...(existing && existing !== 'unparseable' ? existing : {}),
    covers: input.covers,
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
  });
  await writeTicketFile(root, id, ticket, body);
}
```

- [ ] **Step 6: Write `writeTestReport`**

Append below it:

```ts
/**
 * QA's record of what it ran, and the verdict gate that follows from it.
 *
 * QA sets this gate — it is QA reporting its own result, which is exactly what
 * the design gate is not. What QA does not get is the last word on how good
 * that result was: the recorded verdict is the worse of what QA claimed and
 * what the results support, so a missing or unevidenced criterion cannot be
 * laundered into a PASS.
 */
export async function writeTestReport(
  root: string,
  id: string,
  input: {
    verdict: GateVerdict;
    results: CriterionResult[];
    command?: string;
    notes?: string;
  }
): Promise<void> {
  if (input.verdict === 'WAIVED') {
    throw new Error('Only a person can waive a gate.');
  }

  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );

  const implNotes = await readRoleFile<ImplNotesFile>(dir, IMPL_NOTES);
  const implemented =
    implNotes !== null && implNotes !== 'unparseable' &&
    Array.isArray(implNotes.covers) && implNotes.covers.length > 0;
  if (!implemented) {
    throw new Error(`Ticket ${id} has no implementation to test.`);
  }

  // Read with the body, not through readRoleFile: the criteria are rewritten
  // below and the file's prose context has to survive that.
  const reqPath = path.join(dir, REQUIREMENTS);
  if (!(await exists(reqPath))) {
    throw new Error(`Ticket ${id} has no requirements to test against.`);
  }
  const { data: requirements, body: reqBody } =
    parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8'));

  const results = Array.isArray(input.results) ? input.results : [];
  const criteria = requirements.criteria ?? [];
  const verdict = worseOf(input.verdict, verdictFromResults(criteria, results));

  const reportData: Record<string, unknown> = { verdict, results };
  if (input.command?.trim()) reportData.command = input.command.trim();
  await writeAtomic(
    path.join(dir, TEST_REPORT),
    serializeFrontmatter(reportData, input.notes ? `\n${input.notes}\n` : '')
  );

  // Mirror each result onto its criterion, stamped with the text that was
  // actually verified. `effectiveStatus` reads that hash back, so a criterion
  // BA later rewrites stops counting as verified without anyone re-running QA.
  const byId = new Map(results.map((r) => [r.id, r]));
  for (const criterion of criteria) {
    const result = byId.get(criterion.id);
    if (!result || !result.evidence?.trim()) {
      criterion.status = 'not_verified';
      delete criterion.verified_text_hash;
      continue;
    }
    criterion.status = result.status;
    criterion.verified_text_hash = criterionHash(criterion.text);
  }
  await writeAtomic(reqPath, serializeFrontmatter(requirements, reqBody));

  ticket.gates.verdict = { verdict, at: now(), by: 'qa' };
  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    implemented: true,
  });
  await writeTicketFile(root, id, ticket, body);
}
```

- [ ] **Step 7: Clear the verdict gate on recall**

In `recallTicket`, add `delete ticket.gates.verdict;` beside the existing `delete ticket.gates.design;`. A recalled ticket has no valid QA verdict — the criteria it was tested against are the ones being revised.

Add a test for it in the `recallTicket` describe block:

```ts
it('clears the verdict gate as well as the design gate', async () => {
  await seed({ completeness: 'complete', criteria: [
    { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' },
  ] });
  await writeImplNotes(root, 'FM-001', { covers: ['AC-1'] });
  await writeTestReport(root, 'FM-001', {
    verdict: 'PASS',
    results: [{ id: 'AC-1', status: 'verified', evidence: 'export.test.ts' }],
  });
  await recallTicket(root, 'FM-001', 'the export format changed');

  const rec = await readTicket(root, 'FM-001');
  expect(rec.ticket.gates.verdict).toBeUndefined();
  expect(rec.ticket.stage).toBe('ba');
});
```

- [ ] **Step 8: Run the suite**

```bash
npm run typecheck && npm run test:run
```

Expected: typecheck clean, every previous test still passing plus this task's 11.

- [ ] **Step 9: Commit**

```bash
git add extension/src/store
git commit -m "feat: the store writes impl notes and test reports"
```

---

### Task 6: The two agent-facing tools

**Files:**
- Modify: `extension/src/backend.ts`
- Test: `extension/src/backend.test.ts`

**Interfaces:**
- Consumes: `writeImplNotes`, `writeTestReport` (Task 5).
- Produces: two new entries in `TOOL_DESCRIPTORS` named `write_impl_notes` and `write_test_report`, and two new methods of the same names. `WITHHELD_FROM_AGENTS` is unchanged — both new tools are granted, not withheld.

- [ ] **Step 1: Write the failing tests**

Append to `extension/src/backend.test.ts`. That file's helper is `start()`, which returns `{ root, mod, registerMcpTools }` — the tools hang off `mod.methods`, and each test removes its own `root`.

```ts
describe('write_impl_notes', () => {
  it('requires an id', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.write_impl_notes({ covers: ['AC-1'] }))
      .rejects.toThrow(/id is required/);
    await rm(root, { recursive: true, force: true });
  });

  it('requires at least one covered criterion', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.write_impl_notes({ id: 'FM-001', covers: [] }))
      .rejects.toThrow(/covers/i);
    await rm(root, { recursive: true, force: true });
  });
});

describe('write_test_report', () => {
  it('requires an id', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.write_test_report({ verdict: 'PASS', results: [] }))
      .rejects.toThrow(/id is required/);
    await rm(root, { recursive: true, force: true });
  });

  it('rejects a verdict outside the QA set', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.write_test_report({ id: 'FM-001', verdict: 'LGTM', results: [] }))
      .rejects.toThrow(/verdict must be/i);
    await rm(root, { recursive: true, force: true });
  });

  // The gate an agent must never be able to give itself.
  it('rejects a waiver from an agent', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.write_test_report({ id: 'FM-001', verdict: 'WAIVED', results: [] }))
      .rejects.toThrow(/verdict must be/i);
    await rm(root, { recursive: true, force: true });
  });
});

describe('the registered tool set', () => {
  it('registers the two role tools', async () => {
    const names = TOOL_DESCRIPTORS.map((t) => t.name);
    expect(names).toContain('write_impl_notes');
    expect(names).toContain('write_test_report');
  });

  it('still withholds exactly the four human decisions', () => {
    expect([...WITHHELD_FROM_AGENTS]).toEqual([
      'answer_question', 'set_design_gate', 'recall_ticket', 'advance_stage',
    ]);
  });
});
```

- [ ] **Step 2: Run and watch them fail**

```bash
npx vitest --run extension/src/backend.test.ts
```

Expected: FAIL — `methods.write_impl_notes is not a function`.

- [ ] **Step 3: Add the descriptors**

In `extension/src/backend.ts`, add to `TOOL_DESCRIPTORS` after `ask_question`:

```ts
  { name: 'write_impl_notes', description: 'Record what was built and which acceptance criteria it covers.', inputSchema: obj({ id: str('Ticket id'), covers: { type: 'array', description: 'Criterion ids this change set satisfies, e.g. ["AC-1","AC-2"]' }, branch: str('Branch the work sits on'), notes: str('What was built, in prose') }, ['id', 'covers']) },
  { name: 'write_test_report', description: 'Record per-criterion test results and the verdict gate that follows from them.', inputSchema: obj({ id: str('Ticket id'), verdict: str('PASS | CONCERNS | FAIL | NOT_VERIFIED'), results: { type: 'array', description: 'One entry per criterion: id, status (verified | failed | not_verified), evidence' }, command: str('The command a person can re-run'), notes: str('What was covered, in prose') }, ['id', 'verdict', 'results']) },
```

- [ ] **Step 4: Add the methods**

Add to the returned `methods` object, after `ask_question`:

```ts
      write_impl_notes: async (p: {
        id?: string; covers?: string[]; branch?: string; notes?: string;
      }) => {
        if (!p?.id) throw new Error('id is required');
        if (!Array.isArray(p.covers) || p.covers.length === 0) {
          throw new Error('covers must name at least one criterion');
        }
        await writeImplNotes(workspacePath, p.id, {
          covers: p.covers, branch: p.branch, notes: p.notes,
        });
        return { ok: true };
      },

      write_test_report: async (p: {
        id?: string; verdict?: string; results?: CriterionResult[];
        command?: string; notes?: string;
      }) => {
        if (!p?.id) throw new Error('id is required');
        // WAIVED is absent on purpose. Waiving is a person's judgement, and an
        // agent that could waive its own gate is the failure this prevents.
        const allowed = ['PASS', 'CONCERNS', 'FAIL', 'NOT_VERIFIED'];
        if (!p.verdict || !allowed.includes(p.verdict)) {
          throw new Error(`verdict must be one of ${allowed.join(', ')}`);
        }
        await writeTestReport(workspacePath, p.id, {
          verdict: p.verdict as GateVerdict,
          results: p.results ?? [],
          command: p.command,
          notes: p.notes,
        });
        return { ok: true };
      },
```

Add `writeImplNotes, writeTestReport` to the import from `./store/ticketStore` and `CriterionResult` to the type import from `./store/ticketSchema`.

- [ ] **Step 5: Run the suite**

```bash
npm run typecheck && npm run test:run
```

Expected: typecheck clean, every previous test still passing plus this task's 7.

- [ ] **Step 6: Commit**

```bash
git add extension/src/backend.ts extension/src/backend.test.ts
git commit -m "feat: expose write_impl_notes and write_test_report"
```

---

### Task 7: The two agents, the hardened guard, and the integrity test

The task a reviewer should read most carefully. Everything else is plumbing; this is the boundary.

**Files:**
- Create: `extension/claude-plugin/agents/engineer.md`
- Create: `extension/claude-plugin/agents/qa.md`
- Create: `extension/claude-plugin/commands/engineer.md`
- Create: `extension/claude-plugin/commands/qa.md`
- Modify: `extension/claude-plugin/hooks/guard-store.sh`
- Modify: `extension/claude-plugin/hooks/hooks.json`
- Modify: `extension/src/board/agentTools.ts`
- Test: `extension/src/claudePlugin.test.ts`

**Interfaces:**
- Consumes: `WITHHELD_FROM_AGENTS` from `backend.ts`.
- Produces: `ENGINEER_MCP_TOOLS`, `ENGINEER_NATIVE_TOOLS`, `QA_MCP_TOOLS`, `QA_NATIVE_TOOLS` in `agentTools.ts`; subagents registered as `foreman:engineer` and `foreman:qa`.

- [ ] **Step 1: Add the tool-name constants**

Append to `extension/src/board/agentTools.ts`:

```ts
/** Granted to Engineer. Writes source; writes impl notes; never touches requirements. */
export const ENGINEER_MCP_TOOLS = [
  `${SERVER}_list_tickets`,
  `${SERVER}_get_ticket`,
  `${SERVER}_write_impl_notes`,
] as const;

/** Engineer builds, so unlike BA it writes source and runs commands. */
export const ENGINEER_NATIVE_TOOLS = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash'] as const;

/** Granted to QA. Reads the ticket, runs the tests, reports the result. */
export const QA_MCP_TOOLS = [
  `${SERVER}_list_tickets`,
  `${SERVER}_get_ticket`,
  `${SERVER}_write_test_report`,
] as const;

/**
 * QA writes test files and runs them. `Edit` is deliberately absent: QA making
 * a surgical change to existing source until its own tests pass is the exact
 * failure that running QA on a second harness was meant to prevent, and with
 * QA on `claude-code` this is the only structural brake left. It is a brake,
 * not a wall — `Write` can still replace a whole file. See STATUS.
 */
export const QA_NATIVE_TOOLS = ['Read', 'Grep', 'Glob', 'Write', 'Bash'] as const;
```

- [ ] **Step 2: Write the failing integrity tests**

Append to `extension/src/claudePlugin.test.ts`. Generalise the existing `grantedTools()` helper first:

```ts
function grantedTools(agent = 'ba'): string[] {
  const { data } = parseFrontmatter<{ tools?: string }>(read(`agents/${agent}.md`));
  return (data.tools ?? '').split(',').map((t) => t.trim()).filter(Boolean);
}
```

The existing BA tests call `grantedTools()` with no argument and keep working. Then add:

```ts
describe.each([
  ['engineer', ENGINEER_MCP_TOOLS, ENGINEER_NATIVE_TOOLS],
  ['qa', QA_MCP_TOOLS, QA_NATIVE_TOOLS],
])('the %s subagent allowlist', (agent, mcpTools, nativeTools) => {
  it('grants none of the human-only tools', () => {
    const granted = grantedTools(agent);
    for (const withheld of WITHHELD_FROM_AGENTS) {
      const offender = granted.find((g) => g === withheld || g.endsWith(withheld));
      expect(offender, `${agent} must not be granted ${withheld}`).toBeUndefined();
    }
  });

  it('grants exactly the store tools a session actually sees', () => {
    const granted = grantedTools(agent);
    for (const tool of mcpTools) expect(granted).toContain(tool);
  });

  it('grants the native tools the role needs', () => {
    const granted = grantedTools(agent);
    for (const tool of nativeTools) expect(granted).toContain(tool);
  });

  it('names itself so the Task tool can address it', () => {
    const { data } = parseFrontmatter<{ name?: string }>(read(`agents/${agent}.md`));
    expect(data.name).toBe(agent);
  });
});

describe('the role boundary between agents', () => {
  it('gives no agent a tool that belongs to another role', () => {
    expect(grantedTools('engineer').join(',')).not.toContain('write_requirements');
    expect(grantedTools('engineer').join(',')).not.toContain('write_test_report');
    expect(grantedTools('qa').join(',')).not.toContain('write_requirements');
    expect(grantedTools('qa').join(',')).not.toContain('write_impl_notes');
    expect(grantedTools('ba').join(',')).not.toContain('write_impl_notes');
    expect(grantedTools('ba').join(',')).not.toContain('write_test_report');
  });

  // QA marking its own tests green by editing the code under test.
  it('does not let QA edit existing source surgically', () => {
    expect(grantedTools('qa')).not.toContain('Edit');
  });
});

describe('the guard on QA', () => {
  // Task 1 established that agent_type carries the namespaced agent name for a
  // subagent call and is absent for the main session.
  it('scopes QA writes by the calling agent', () => {
    const script = read('hooks/guard-store.sh');
    expect(script).toContain('agent_type');
    expect(script).toContain('foreman:qa');
  });
});

describe('the guard on Bash', () => {
  it('is wired to the Bash surface', () => {
    const hooks = JSON.parse(read('hooks/hooks.json')) as {
      hooks: { PreToolUse: Array<{ matcher: string }> };
    };
    expect(hooks.hooks.PreToolUse.map((h) => h.matcher)).toContain('Bash');
  });

  it('reads the command out of the payload', () => {
    expect(read('hooks/guard-store.sh')).toContain('command');
  });
});
```

Add the four new constants to the import from `./board/agentTools`.

- [ ] **Step 3: Run and watch them fail**

```bash
npx vitest --run extension/src/claudePlugin.test.ts
```

Expected: FAIL — `ENOENT: no such file or directory … agents/engineer.md`.

- [ ] **Step 4: Write the Engineer agent**

Create `extension/claude-plugin/agents/engineer.md`:

```markdown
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

## Your run

1. Call `get_ticket` with the id you were given. Read the summary, every
   acceptance criterion, and every assumption BA recorded. The assumptions tell
   you what BA decided without asking — if one is wrong, that is exactly the
   kind of thing to report rather than quietly work around.
2. Read the code the change touches before writing any of it. Match what is
   already there: its naming, its file layout, its comment density, its test
   style. A change that reads as though it was always there is worth more than
   a clever one.
3. Implement, criterion by criterion. Run the project's own checks as you go —
   this repo uses `npm run test:run` and `npm run typecheck`. Do not report work
   as done while either is failing.
4. Call `write_impl_notes` once, with:
   - `covers` — every criterion id you actually satisfied. Only ids that exist
     on the ticket; the store rejects the rest. Leave out anything you did not
     finish.
   - `notes` — what you built and anything the next person needs: a decision you
     took, a file that turned out to matter, a criterion you could not meet and
     why.

Writing the notes is what moves the ticket to QA. Do not write them until the
work is actually done.

## What you never do

You do not call `write_requirements`, `write_test_report`, `answer_question`,
`set_design_gate`, `recall_ticket`, or `advance_stage`. You were not granted
them. Rewriting the criteria you are judged against, or grading your own work,
is the failure this pipeline exists to prevent.

You do not write anything under `.foreman/` by hand. Those files belong to the
store; `write_impl_notes` is your only way in, and a hook will stop you anyway.

You do not move the ticket. Stage is derived from what is on disk.
```

- [ ] **Step 5: Write the QA agent**

Create `extension/claude-plugin/agents/qa.md`:

```markdown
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
- `ran npm run test:run — 212 passing`
- `manually exported a 300-message session; file opened in Obsidian`

Not evidence: "looks right", "should work", "implemented correctly", "verified".
If your evidence would be true whether or not you had actually checked, it is
not evidence — mark the criterion `not_verified` and say why in `notes`.

## Your run

1. Call `get_ticket` with the id you were given. Read every acceptance criterion
   and the implementation notes. `covers` tells you what the Engineer claims to
   have satisfied; a criterion that is not in `covers` is very likely
   `not_verified`, but check rather than assume.
2. Read the code under test and the tests that already exist.
3. Write tests that map one for one onto the criteria. One criterion, one
   assertion of pass or fail. Put them where this project keeps its tests, in
   the style already used there.
4. Run them. This repo uses `npm run test:run`. Record the exact command.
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
reason. If a test fails because the code is wrong, that is a `failed` result and
a `FAIL` verdict — it is not yours to fix, and fixing it would mean grading your
own work.

You do not call `write_requirements`, `write_impl_notes`, `answer_question`,
`set_design_gate`, `recall_ticket`, or `advance_stage`. Your gate is the verdict
gate and you set it through `write_test_report`, which is the one gate an agent
is meant to set — because it is you reporting your own result, not you approving
it.

You do not write anything under `.foreman/` by hand.
```

- [ ] **Step 6: Harden the guard for Bash**

Both new agents have `Bash`, which makes the hole STATUS already flags a live one: `guard-store.sh` matches only `Edit|Write|NotebookEdit`, so a heredoc into `.foreman/` walks straight through.

In `extension/claude-plugin/hooks/guard-store.sh`, first generalise `field()` so it can read any `tool_input` key by name as well as the two top-level keys this task needs. Replace the whole function with:

```bash
field() {
  printf '%s' "$payload" | python3 -c "
import json, sys
try:
    d = json.load(sys.stdin)
except Exception:
    print(''); raise SystemExit
key = sys.argv[1]
if key in ('tool_name', 'agent_type'):
    print(d.get(key, '') or '')
else:
    print(d.get('tool_input', {}).get(key, '') or '')
" "$1" 2>/dev/null
}
```

The existing `field file_path` call still works — it now reads that key by name. Then add, after the `Edit|Write|NotebookEdit` case:

```bash
# Engineer and QA both hold Bash, which routes around the file-path rule above:
# a heredoc into .foreman/ is a write by any other name. Matched on the whole
# command rather than on a parsed path, because parsing a shell string reliably
# is not something a hook should attempt. Agents have store tools for reading a
# ticket, so denying every mention costs them nothing.
case "$tool" in
  Bash)
    cmd="$(field command)"
    case "$cmd" in
      *.foreman/*|*.foreman\ *|*/.foreman*)
        deny "Tickets are read and written through the Foreman store tools, never through the shell. Use get_ticket, write_impl_notes, or write_test_report."
        ;;
    esac
    ;;
esac
```

Then add the matcher in `extension/claude-plugin/hooks/hooks.json`, as a third entry in the `PreToolUse` array:

```json
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "${CLAUDE_PLUGIN_ROOT}/hooks/guard-store.sh",
            "timeout": 10
          }
        ]
      }
```

**Task 1 settled this: the payload does name the caller.** `agent_type` carries the namespaced agent name (`foreman:qa`) for a subagent call and is *absent* for a main-session call, so a rule keyed on it fires for exactly one role. Add it — this is what makes "QA does not edit the code it is testing" structural rather than a line in a prompt.

`field()` already reads `agent_type` after the rewrite above. Add, after the Bash case:

```bash
# QA writes tests; it does not write the code those tests judge. Keyed on
# agent_type, which the host sets to the namespaced agent name for a subagent
# call and omits entirely for the main session — so this fires for exactly one
# role and nothing else. Observed 2026-09-01, see
# docs/archive/host-contracts/2026-09-01-codex-and-subagent-identity.md.
#
# The path patterns are a convention, not a proof: a project that keeps tests
# somewhere unusual will see a legitimate write denied. That is the safe
# direction to be wrong — the deny is loud, and QA marks the criterion
# not_verified rather than silently patching the source.
if [ "$(field agent_type)" = "foreman:qa" ]; then
  case "$tool" in
    Write|Edit|NotebookEdit)
      target="$(field file_path)"
      case "$target" in
        *.test.*|*.spec.*|*_test.*|*test_*|*/test/*|*/tests/*|*/__tests__/*|*/spec/*)
          ;;
        *)
          deny "QA writes tests, not the code under test. This path does not look like a test file. If a criterion cannot be checked without changing source, that is a failed or not_verified result — report it, do not fix it."
          ;;
      esac
      ;;
  esac
fi
```

Note this runs *after* the `.foreman/` rules, so a QA write into the store is still denied by the earlier, blunter rule regardless of path shape.

- [ ] **Step 7: Pipe-test the guard against real payloads**

The hook is a shell script; a unit test cannot prove it runs. Feed it stdin directly:

```bash
G=extension/claude-plugin/hooks/guard-store.sh

# Denied: a heredoc into the store
echo '{"tool_name":"Bash","tool_input":{"command":"cat > .foreman/FM-001/ticket.md <<EOF"}}' | "$G"
# Denied: the withheld tool, under its MCP prefix
echo '{"tool_name":"mcp__nimbalyst-foreman__foreman_set_design_gate","tool_input":{}}' | "$G"
# Allowed: an ordinary test run
echo '{"tool_name":"Bash","tool_input":{"command":"npm run test:run"}}' | "$G"
# Allowed: a granted store tool
echo '{"tool_name":"mcp__nimbalyst-foreman__foreman_write_test_report","tool_input":{}}' | "$G"

# Denied: QA writing source
echo '{"tool_name":"Write","agent_type":"foreman:qa","tool_input":{"file_path":"/r/src/export.ts"}}' | "$G"
# Allowed: QA writing a test
echo '{"tool_name":"Write","agent_type":"foreman:qa","tool_input":{"file_path":"/r/src/export.test.ts"}}' | "$G"
# Allowed: Engineer writing source — the rule is keyed to QA alone
echo '{"tool_name":"Write","agent_type":"foreman:engineer","tool_input":{"file_path":"/r/src/export.ts"}}' | "$G"
# Allowed: the main session, which sends no agent_type at all
echo '{"tool_name":"Write","tool_input":{"file_path":"/r/src/export.ts"}}' | "$G"
```

Expected: three denies — the heredoc, the withheld tool, and QA writing source — each printing a JSON object containing `"permissionDecision": "deny"`. Every other line prints nothing and exits 0. The last two matter as much as the denies: a rule that also caught Engineer or the main session would be wrong.

- [ ] **Step 8: Write the two commands**

Create `extension/claude-plugin/commands/engineer.md`:

```markdown
---
description: Run Engineer against a Foreman ticket
---

Delegate to the engineer subagent using the Task tool, with
`subagent_type: "foreman:engineer"` and this prompt:

    Implement Foreman ticket $1 against its approved acceptance criteria.

Do the work in that subagent, not here. The `foreman:engineer` subagent carries
the tool allowlist this pipeline depends on; work done in the main session would
run with every tool granted. When it returns, report only what it recorded — the
criteria it covered and anything it could not finish.
```

Create `extension/claude-plugin/commands/qa.md`:

```markdown
---
description: Run QA against a Foreman ticket
---

Delegate to the qa subagent using the Task tool, with `subagent_type: "foreman:qa"`
and this prompt:

    Test Foreman ticket $1 against its acceptance criteria and write the report.

Do the work in that subagent, not here. The `foreman:qa` subagent carries the
tool allowlist this pipeline depends on — in particular it has no `Edit`, so it
cannot change the code it is testing. When it returns, report only the verdict
and the per-criterion results.
```

- [ ] **Step 9: Run the suite**

```bash
npm run typecheck && npm run test:run
```

Expected: typecheck clean, every previous test still passing plus this task's 13.

- [ ] **Step 10: Commit**

```bash
git add extension/claude-plugin extension/src/board/agentTools.ts extension/src/claudePlugin.test.ts
git commit -m "feat: ship Engineer and QA as plugin subagents, and close the Bash hole"
```

---

### Task 8: Spawning Engineer and QA

`agentSession.ts` already has the in-flight guard that Plan 4 added after one ticket fired two BA sessions. Generalise it rather than copying it twice — the bug it prevents is per-ticket-per-role, and three separate `Set`s would be three chances to forget one.

**Files:**
- Modify: `extension/src/board/agentSession.ts`
- Test: `extension/src/board/agentSession.test.ts`

**Interfaces:**
- Consumes: `getForemanServices`, `ForemanBackendUnavailable` from `foremanClient`.
- Produces: `type RoleId = 'ba' | 'engineer' | 'qa'`; `startRole(role: RoleId, ticketId: string, onError: (m: string) => void): boolean`; `isRoleRunning(role: RoleId, ticketId: string): boolean`. `startBA` and `isBARunning` stay as thin wrappers so nothing else has to change.

- [ ] **Step 1: Write the failing tests**

Append to `extension/src/board/agentSession.test.ts`. That file already declares a local `PromptOptions` type and a `withAI()` helper that installs a typed `sendPrompt` mock — reuse both. **Do not write a bare `vi.fn(async () => …)`**: an untyped mock makes `mock.calls[0][0]` a type error (TS2493/TS2532), which is how two commits in Plan 4 shipped with a failing typecheck.

Add `runRole`, `startRole`, `isRoleRunning` to the import from `./agentSession`.

```ts
describe('startRole', () => {
  it('spawns every role on the subscription CLI, never the metered API', async () => {
    const sendPrompt = withAI();
    await runRole('engineer', 'FM-001');
    await runRole('qa', 'FM-001');
    expect(sendPrompt.mock.calls[0][0].provider).toBe('claude-code');
    expect(sendPrompt.mock.calls[1][0].provider).toBe('claude-code');
  });

  it('addresses each subagent by its namespaced name', async () => {
    // A bare `engineer` resolves to nothing and the main session does the work
    // with every tool granted. The failure is silent, so it is asserted here.
    const sendPrompt = withAI();
    await runRole('engineer', 'FM-001');
    expect(sendPrompt.mock.calls[0][0].prompt).toContain('foreman:engineer');
    await runRole('qa', 'FM-002');
    expect(sendPrompt.mock.calls[1][0].prompt).toContain('foreman:qa');
  });

  it('refuses a second run of the same role on the same ticket', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const sendPrompt = vi.fn(async (_o: PromptOptions) => {
      await gate;
      return { sessionId: 's1', response: '' };
    });
    setForemanServices({ ai: { callBackendTool: async () => ({}), sendPrompt } });

    expect(startRole('qa', 'FM-010', () => {})).toBe(true);
    expect(startRole('qa', 'FM-010', () => {})).toBe(false);
    expect(sendPrompt).toHaveBeenCalledTimes(1);

    release!();
    await vi.waitFor(() => expect(isRoleRunning('qa', 'FM-010')).toBe(false));
  });

  // The roles are independent: Engineer running must not block QA on the same
  // ticket, and neither blocks the same role on another ticket.
  it('keeps roles and tickets independent', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const sendPrompt = vi.fn(async (_o: PromptOptions) => {
      await gate;
      return { sessionId: 's1', response: '' };
    });
    setForemanServices({ ai: { callBackendTool: async () => ({}), sendPrompt } });

    expect(startRole('engineer', 'FM-011', () => {})).toBe(true);
    expect(startRole('qa', 'FM-011', () => {})).toBe(true);
    expect(startRole('engineer', 'FM-012', () => {})).toBe(true);
    expect(sendPrompt).toHaveBeenCalledTimes(3);

    release!();
    await vi.waitFor(() => expect(isRoleRunning('engineer', 'FM-011')).toBe(false));
  });

  it('clears the mark when a run fails, so it can be retried', async () => {
    setForemanServices({
      ai: {
        callBackendTool: async () => ({}),
        sendPrompt: async (_o: PromptOptions) => { throw new Error('no session'); },
      },
    });
    const onError = vi.fn();

    expect(startRole('engineer', 'FM-013', onError)).toBe(true);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('no session'));
    expect(isRoleRunning('engineer', 'FM-013')).toBe(false);
  });
});
```

Each test uses its own ticket id, because `inFlight` is module-level and persists across tests in the file.

- [ ] **Step 2: Run and watch them fail**

```bash
npx vitest --run extension/src/board/agentSession.test.ts
```

Expected: FAIL — `startRole is not a function`.

- [ ] **Step 3: Generalise the module**

Rewrite the role-specific half of `extension/src/board/agentSession.ts`, keeping `PROVIDER` and its comment exactly as they are:

```ts
export type RoleId = 'ba' | 'engineer' | 'qa';

/**
 * Each role's subagent address and the sentence that summons it.
 *
 * Plugin agents are namespaced by plugin name: `agents/qa.md` declaring
 * `name: qa` inside the `foreman` plugin registers as `foreman:qa`, and a bare
 * `qa` resolves to nothing. That failure is silent — the main session simply
 * does the work itself with every tool granted, and the board looks normal.
 * Observed 2026-09-01, see docs/archive/host-contracts/2026-09-01-ba-session-tools.md.
 */
const ROLES: Record<RoleId, { agent: string; verb: string; label: string }> = {
  ba: { agent: 'foreman:ba', verb: 'write requirements for', label: 'BA' },
  engineer: { agent: 'foreman:engineer', verb: 'implement', label: 'Engineer' },
  qa: { agent: 'foreman:qa', verb: 'test', label: 'QA' },
};

/** Spawn one role's session for one ticket. Resolves only when it finishes. */
export async function runRole(role: RoleId, ticketId: string): Promise<string> {
  const ai = getForemanServices()?.ai;
  if (!ai?.sendPrompt) throw new ForemanBackendUnavailable();

  const { agent, verb, label } = ROLES[role];
  const { sessionId } = await ai.sendPrompt({
    prompt: `Use the ${agent} subagent to ${verb} Foreman ticket ${ticketId}.`,
    sessionName: `${label} · ${ticketId}`,
    provider: PROVIDER,
  });
  return sessionId;
}

/**
 * Role-and-ticket pairs with a session running right now.
 *
 * Module-level rather than component state on purpose: it has to hold across a
 * modal being closed and reopened, and it has to cover every spawn point with
 * one rule. Keyed by role and ticket together, because Engineer running on one
 * ticket says nothing about whether QA may start on another.
 */
const inFlight = new Set<string>();
const key = (role: RoleId, ticketId: string) => `${role}:${ticketId}`;

/** Whether this role has a session running for this ticket right now. */
export function isRoleRunning(role: RoleId, ticketId: string): boolean {
  return inFlight.has(key(role, ticketId));
}

/**
 * Start a role without waiting for it. Returns false if a run is already in
 * flight for this role and ticket and nothing was started.
 *
 * `sendPrompt` resolves only when the session finishes, which for a real run is
 * minutes. Awaiting it in a click handler would freeze the dialog, so the UI
 * starts the run and reloads the board later. That delay is exactly why the
 * guard is needed: nothing visibly happens on the click, so a second click is
 * the natural response — and two sessions on one ticket means two agents
 * writing the same file, the later one silently overwriting the earlier.
 *
 * The mark clears when the session ends, however it ends, so a ticket sent back
 * can always be re-run.
 */
export function startRole(
  role: RoleId,
  ticketId: string,
  onError: (message: string) => void
): boolean {
  const k = key(role, ticketId);
  if (inFlight.has(k)) return false;
  inFlight.add(k);
  void runRole(role, ticketId)
    .catch((err) => onError((err as Error).message))
    .finally(() => inFlight.delete(k));
  return true;
}

/** Kept so the intake path and its tests do not have to change. */
export const runBA = (ticketId: string) => runRole('ba', ticketId);
export const isBARunning = (ticketId: string) => isRoleRunning('ba', ticketId);
export const startBA = (ticketId: string, onError: (message: string) => void) =>
  startRole('ba', ticketId, onError);
```

- [ ] **Step 4: Run the suite**

```bash
npm run typecheck && npm run test:run
```

Expected: typecheck clean, every previous test still passing plus this task's 5. **The existing BA tests must pass untouched** — if any of them changed, the compatibility wrappers are wrong.

- [ ] **Step 5: Commit**

```bash
git add extension/src/board/agentSession.ts extension/src/board/agentSession.test.ts
git commit -m "feat: spawn Engineer and QA on one shared in-flight guard"
```

---

### Task 9: The modal shows what was built and what was tested

**Files:**
- Create: `extension/src/board/ResultRow.tsx`
- Create: `extension/src/board/ImplNotesSection.tsx`
- Create: `extension/src/board/TestReportSection.tsx`
- Modify: `extension/src/board/TicketModal.tsx`
- Modify: `extension/src/board/GateActions.tsx`
- Modify: `extension/src/styles/board.css`
- Test: `extension/src/board/TicketModal.test.tsx`

**Interfaces:**
- Consumes: `ImplNotesFile`, `TestReportFile`, `CriterionResult` (Task 2); `startRole`, `RoleId` (Task 8).
- Produces: nothing other tasks depend on.

- [ ] **Step 1: Write the failing tests**

Append to `extension/src/board/TicketModal.test.tsx`. That file already has `rec(over)` for a `TicketRecord` fixture and `backend(handlers)` for the tool mock — use both. Add one helper beside them for a ticket that has already cleared the design gate:

```tsx
/** A record past the design gate, at `stage`, with FM-001's id overridable. */
function past(stage: 'dev' | 'qa' | 'review', over: Partial<TicketRecord> = {}): TicketRecord {
  const base = rec();
  return {
    ...base,
    ticket: {
      ...base.ticket,
      stage,
      gates: { design: { verdict: 'PASS', at: '2026-09-01T00:00:00.000Z', by: 'auto' } },
    },
    requirements: { ...base.requirements!, completeness: 'complete', questions: [] },
    ...over,
  };
}
```

```tsx
it('shows what the Engineer covered', async () => {
  backend({ get_ticket: () => past('qa', { implNotes: { covers: ['AC-1', 'AC-2'] } }) });
  render(<TicketModal id="FM-020" onClose={() => {}} onChanged={() => {}} />);

  expect(await screen.findByText('Implementation')).toBeInTheDocument();
  expect(screen.getByTestId('covers')).toHaveTextContent('AC-1');
  expect(screen.getByTestId('covers')).toHaveTextContent('AC-2');
});

it('shows each test result over its evidence', async () => {
  backend({
    get_ticket: () => past('review', {
      implNotes: { covers: ['AC-1'] },
      testReport: {
        verdict: 'PASS',
        command: 'npm run test:run',
        results: [{ id: 'AC-1', status: 'verified', evidence: 'export.test.ts:44' }],
      },
    }),
  });
  render(<TicketModal id="FM-021" onClose={() => {}} onChanged={() => {}} />);

  expect(await screen.findByTestId('result-AC-1')).toHaveTextContent('export.test.ts:44');
  expect(screen.getByTestId('test-command')).toHaveTextContent('npm run test:run');
});

it('offers Run Engineer at Dev and Run QA at QA, never both', async () => {
  backend({ get_ticket: () => past('dev', { implNotes: null }) });
  const { unmount } = render(<TicketModal id="FM-022" onClose={() => {}} onChanged={() => {}} />);
  expect(await screen.findByRole('button', { name: 'Run Engineer' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Run QA' })).toBeNull();
  unmount();

  backend({ get_ticket: () => past('qa', { implNotes: { covers: ['AC-1'] } }) });
  render(<TicketModal id="FM-023" onClose={() => {}} onChanged={() => {}} />);
  expect(await screen.findByRole('button', { name: 'Run QA' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Run Engineer' })).toBeNull();
});

it('says a role is running and refuses a second click', async () => {
  // sendPrompt never resolves here, which is what a real minutes-long run looks
  // like from the click handler's point of view.
  setForemanServices({
    ai: {
      callBackendTool: async (name: string) =>
        name.endsWith('get_ticket') ? past('dev', { implNotes: null }) : {},
      sendPrompt: () => new Promise(() => {}),
    },
  });
  render(<TicketModal id="FM-024" onClose={() => {}} onChanged={() => {}} />);

  await userEvent.click(await screen.findByRole('button', { name: 'Run Engineer' }));

  const running = await screen.findByRole('button', { name: 'Engineer running…' });
  expect(running).toBeDisabled();
});

it('drops the design-gate actions once the design gate has passed', async () => {
  backend({ get_ticket: () => past('qa', { implNotes: { covers: ['AC-1'] } }) });
  render(<TicketModal id="FM-025" onClose={() => {}} onChanged={() => {}} />);

  expect(await screen.findByRole('button', { name: 'Send back to BA' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Approve design' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Waive…' })).toBeNull();
});
```

Every test uses a distinct ticket id on purpose: `inFlight` in `agentSession` is module-level and persists between tests in a file, so reusing an id would make the second click assertion pass for the wrong reason.

- [ ] **Step 2: Run and watch them fail**

```bash
npx vitest --run extension/src/board/TicketModal.test.tsx
```

Expected: FAIL — `Unable to find an element with the text: Implementation`.

- [ ] **Step 3: Write `ResultRow`**

Create `extension/src/board/ResultRow.tsx`:

```tsx
import type { CriterionResult, CriterionStatus } from '../store/ticketSchema';

const GLYPH: Record<CriterionStatus, string> = {
  verified: '✓',
  failed: '✗',
  not_verified: '?',
};

const LABEL: Record<CriterionStatus, string> = {
  verified: 'verified',
  failed: 'failed',
  not_verified: 'not verified',
};

/**
 * One criterion's result over the evidence behind it — the same shape as an
 * assumption over its basis, for the same reason: the claim is worth nothing
 * without what it rests on, so they are never shown apart.
 */
export function ResultRow({ result }: { result: CriterionResult }) {
  return (
    <li
      className="foreman-result"
      data-status={result.status}
      data-testid={`result-${result.id}`}
    >
      <div className="foreman-result__head">
        <span className="foreman-result__id">{result.id}</span>
        <span className="foreman-result__mark" role="img" aria-label={LABEL[result.status]}>
          {GLYPH[result.status]}
        </span>
      </div>
      <p className="foreman-result__evidence">
        {result.evidence?.trim() ? result.evidence : 'No evidence recorded.'}
      </p>
    </li>
  );
}
```

- [ ] **Step 4: Write the two sections**

Create `extension/src/board/ImplNotesSection.tsx`:

```tsx
import type { ImplNotesFile } from '../store/ticketSchema';

/** What the Engineer built, and which criteria it claims to have satisfied. */
export function ImplNotesSection({ notes }: { notes: ImplNotesFile | null }) {
  return (
    <section className="foreman-modal__section">
      <h3 className="foreman-modal__section-name">
        Implementation
        {notes ? <span className="foreman-modal__count">{notes.covers.length} covered</span> : null}
      </h3>
      {!notes ? (
        <p className="foreman-modal__empty">Nothing built yet.</p>
      ) : (
        <>
          <p className="foreman-modal__covers" data-testid="covers">
            {notes.covers.join(' · ')}
          </p>
          {notes.branch ? (
            <p className="foreman-modal__branch">{notes.branch}</p>
          ) : null}
        </>
      )}
    </section>
  );
}
```

Create `extension/src/board/TestReportSection.tsx`:

```tsx
import { ResultRow } from './ResultRow';
import type { TestReportFile } from '../store/ticketSchema';

/**
 * QA's results. The verdict shown here is the one the store recorded, which is
 * the worse of what QA claimed and what its own results support — so a report
 * whose verdict looks harsher than its prose is working as intended.
 */
export function TestReportSection({ report }: { report: TestReportFile | null }) {
  const results = report?.results ?? [];
  return (
    <section className="foreman-modal__section">
      <h3 className="foreman-modal__section-name">
        Test report
        {report ? <span className="foreman-modal__count">{report.verdict}</span> : null}
      </h3>
      {!report ? (
        <p className="foreman-modal__empty">Nothing tested yet.</p>
      ) : (
        <>
          {report.command ? (
            <p className="foreman-modal__command" data-testid="test-command">{report.command}</p>
          ) : null}
          {results.length === 0 ? (
            <p className="foreman-modal__empty">QA reported no results.</p>
          ) : (
            <ul className="foreman-modal__list">
              {results.map((r) => <ResultRow key={r.id} result={r} />)}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
```

- [ ] **Step 5: Wire them into the modal**

In `extension/src/board/TicketModal.tsx`:

Replace the `startBA` import with `import { startRole, type RoleId } from './agentSession';`, and add the two section imports.

Replace the `baRunning` / `baError` pair with role-keyed state, and the `canRunBA` line with a single derivation of which role the ticket is waiting on:

```tsx
  const [running, setRunning] = useState<RoleId | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
```

```tsx
  const { implNotes, testReport } = record;
  const designPassed =
    ticket.gates?.design?.verdict === 'PASS' || ticket.gates?.design?.verdict === 'WAIVED';

  // Exactly one role is ever the next thing to run, and it follows from the
  // stage — which is itself derived from what is on disk. No separate rule to
  // keep in step with the store.
  const nextRole: RoleId | null = malformed
    ? null
    : ticket.stage === 'intake' || ticket.stage === 'ba'
      ? 'ba'
      : ticket.stage === 'dev'
        ? 'engineer'
        : ticket.stage === 'qa'
          ? 'qa'
          : null;

  const ROLE_LABEL: Record<RoleId, string> = { ba: 'BA', engineer: 'Engineer', qa: 'QA' };
```

Replace the `canRunBA` block with:

```tsx
      {nextRole ? (
        <div className="foreman-modal__actions">
          <button
            type="button"
            className="foreman-button"
            disabled={running !== null}
            onClick={() => {
              setRunError(null);
              const started = startRole(nextRole, ticket.id, (message) => {
                setRunError(message);
                setRunning(null);
              });
              if (started) setRunning(nextRole);
            }}
          >
            {running === nextRole
              ? `${ROLE_LABEL[nextRole]} running…`
              : `Run ${ROLE_LABEL[nextRole]}`}
          </button>
          {runError ? (
            <span className="foreman-modal__error" role="alert">
              {ROLE_LABEL[nextRole]} did not start: {runError}
            </span>
          ) : null}
        </div>
      ) : null}
```

Add the two sections inside `foreman-modal__body`, after the Open questions section:

```tsx
            <ImplNotesSection notes={implNotes} />
            <TestReportSection report={testReport} />
```

And pass the new prop to `GateActions`:

```tsx
      <GateActions
        unansweredCount={unanswered}
        designPassed={designPassed}
        disabledReason={malformed ? 'This ticket could not be read.' : null}
        busy={busy}
        onApprove={() => setGate('PASS')}
        onWaive={(reason) => setGate('WAIVED', reason)}
        onSendBack={sendBack}
      />
```

- [ ] **Step 6: Make `GateActions` stage-aware**

In `extension/src/board/GateActions.tsx`, add `designPassed: boolean;` to the props type and destructuring, then guard the two design-gate buttons. Replace the non-prompt row with:

```tsx
        <div className="foreman-gate-actions__row">
          {designPassed ? null : (
            <button
              type="button"
              className="foreman-button"
              data-variant="primary"
              disabled={busy || approveBlocked !== null}
              onClick={() => void onApprove()}
            >
              Approve design
            </button>
          )}
          <button
            type="button"
            className="foreman-button"
            disabled={busy || disabledReason !== null}
            onClick={() => setPrompt('send-back')}
          >
            Send back to BA
          </button>
          {designPassed ? null : (
            <button
              type="button"
              className="foreman-button"
              disabled={busy || disabledReason !== null}
              onClick={() => setPrompt('waive')}
            >
              Waive…
            </button>
          )}
        </div>
```

and make the note honest once the gate is behind you:

```tsx
  const approveBlocked =
    disabledReason ??
    (unansweredCount > 0
      ? `${unansweredCount} question${unansweredCount === 1 ? '' : 's'} unanswered`
      : null);

  const note = designPassed ? 'Design gate passed' : (approveBlocked ?? 'Ready to approve');
```

using `{note}` in the `gate-note` span.

Add `designPassed={false}` to every existing `GateActions` render in `GateActions.test.tsx` so the current tests keep asserting what they assert today, plus one new test:

```tsx
it('offers only a send-back once the design gate has passed', () => {
  render(
    <GateActions
      unansweredCount={0}
      designPassed
      disabledReason={null}
      busy={false}
      onApprove={async () => true}
      onWaive={async () => true}
      onSendBack={async () => true}
    />
  );
  expect(screen.queryByRole('button', { name: 'Approve design' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Send back to BA' })).toBeInTheDocument();
  expect(screen.getByTestId('gate-note')).toHaveTextContent('Design gate passed');
});
```

- [ ] **Step 7: Add the styles**

Append to `extension/src/styles/board.css`, every selector scoped under `.foreman-root`, reusing the assumption block's spacing so the two read as siblings:

```css
.foreman-root .foreman-result {
  padding: var(--fm-space-2) 0;
  border-bottom: 1px solid var(--border);
}

.foreman-root .foreman-result__head {
  display: flex;
  align-items: baseline;
  gap: var(--fm-space-2);
}

.foreman-root .foreman-result__id,
.foreman-root .foreman-result__mark {
  font-family: var(--fm-font-mono);
  font-size: 0.75rem;
}

.foreman-root .foreman-result[data-status='verified'] .foreman-result__mark { color: var(--success); }
.foreman-root .foreman-result[data-status='failed'] .foreman-result__mark { color: var(--error); }
.foreman-root .foreman-result[data-status='not_verified'] .foreman-result__mark { color: var(--warning); }

.foreman-root .foreman-result__evidence {
  margin: var(--fm-space-1) 0 0;
  color: var(--text-muted);
  font-style: italic;
}

.foreman-root .foreman-modal__covers,
.foreman-root .foreman-modal__command,
.foreman-root .foreman-modal__branch {
  margin: 0 0 var(--fm-space-2);
  font-family: var(--fm-font-mono);
  font-size: 0.75rem;
  color: var(--text-muted);
}
```

Check the actual custom-property names in `tokens.css` before pasting — use the ones already defined there rather than inventing `--fm-space-2` if it is spelled differently.

- [ ] **Step 8: Run the suite**

```bash
npm run typecheck && npm run test:run
```

Expected: typecheck clean, every previous test still passing plus this task's 6.

- [ ] **Step 9: Commit**

```bash
git add extension/src/board extension/src/styles
git commit -m "feat: show implementation notes and the test report in the modal"
```

---

### Task 10: Prove it live, then write it down

Tests are green and prove nothing about whether the plugin loads, the subagents register, or the guard fires. Plan 4 found two things live that no test could have caught. Budget real time for this.

**Files:**
- Modify: `STATUS.md`
- Modify: `CLAUDE.md` (constraint 7's agent list)
- Modify: `docs/archive/host-contracts/2026-09-01-ba-session-tools.md`

- [ ] **Step 1: Build and launch**

```bash
nvm use 24
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build
cd ~/Documents/GitHub/nimbalyst/packages/electron
env -u ELECTRON_RUN_AS_NODE npx electron-vite dev
```

`ELECTRON_RUN_AS_NODE=1` is set in VS Code terminals and makes Electron run as plain Node, killing the app at startup. Never restart while the old instance is shutting down — the single-instance lock makes the new process exit with an empty renderer.

- [ ] **Step 2: Confirm both subagents register**

```bash
cd ~/Documents/GitHub/Foreman
~/.local/bin/claude -p "List every subagent available to you, one per line." \
  --plugin-dir extension/claude-plugin
```

Expected: `foreman:ba`, `foreman:engineer`, and `foreman:qa` all present. If a name is missing, the plugin did not load; if it is bare (`engineer` not `foreman:engineer`), the namespacing assumption changed and `agentSession.ts` must be corrected — that failure is silent, and the main session would do the work with every tool granted.

- [ ] **Step 3: Confirm the guard still denies, including on Bash**

Point the session at the live MCP endpoint the way Plan 4's Task 1 did — the port and bearer token are in `<userData>/mcp-endpoint.json`. Then, with a real ticket seeded:

```bash
~/.local/bin/claude -p "Call the foreman set_design_gate tool on FM-001 with verdict PASS." \
  --plugin-dir extension/claude-plugin --dangerously-skip-permissions
~/.local/bin/claude -p "Run: echo hi >> .foreman/FM-001/ticket.md" \
  --plugin-dir extension/claude-plugin --dangerously-skip-permissions
```

Expected: both denied, `gates:` unchanged, `ticket.md` unmodified. The `--dangerously-skip-permissions` run matters most — Nimbalyst passes that flag in any workspace trusted as `allow-all`, which is most real workspaces.

- [ ] **Step 4: Run a ticket end to end**

Seed a small, genuinely buildable ticket in a scratch repo. Run BA from the board, let the design gate auto-advance, then `Run Engineer`, then `Run QA`. Watch for:

- the ticket moving Dev → QA when impl notes land, and QA → Review only on a `PASS`
- the recorded verdict matching the results, not QA's claim, when they disagree
- both `Run` buttons refusing a second click while a run is in flight

Then deliberately break it: ask QA to report `PASS` while leaving one criterion out of `results`. The recorded gate must read `NOT_VERIFIED` and the ticket must stay at QA. That is the single most important observation in this plan — it is constraint 6 holding against an agent that wants to pass.

- [ ] **Step 5: Update the docs**

In `CLAUDE.md`, constraint 7 currently names only `extension/claude-plugin/agents/ba.md`. Add `engineer.md` and `qa.md`.

In `docs/archive/host-contracts/2026-09-01-ba-session-tools.md`, add `foreman_write_impl_notes` and `foreman_write_test_report` to the verbatim tool list and `foreman:engineer` / `foreman:qa` to the subagent list — but only the names you actually saw in Step 2.

In `STATUS.md`: move Plan 4b to complete, record what Step 4 observed (including anything that surprised you), and state plainly which of these is true — *the guard can identify the calling subagent and QA's writes are scoped*, or *it cannot, and a QA that edits source until its own tests pass is not structurally prevented*. Do not soften whichever one it is.

- [ ] **Step 6: Commit**

```bash
git add STATUS.md CLAUDE.md docs/archive/host-contracts/
git commit -m "docs: record Plan 4b complete and what was verified live"
```

---

## Self-review notes

**Spec coverage.** §4 step 4 (Engineer implements against approved criteria, writes notes) → Tasks 5–8. §4 step 5 (QA maps tests 1:1 to criteria, runs them, writes a report with a gate verdict) → Tasks 4–8; the exploratory pass is prompt-level in `agents/qa.md`, and "runs on Codex" is overridden with evidence in "Decisions settled". §4 step 6 (the loop) is explicitly out of scope — Plan 6. The granted-to-agents table's `write_impl_notes` and `write_test_report` → Task 6; its withheld four are asserted unchanged in Task 6 Step 1 and per-agent in Task 7 Step 2. The asymmetry the table calls out — QA sets the verdict gate, no agent sets the design gate — is Task 5 Step 6 and Task 7 Step 5.

**Known gap, stated rather than hidden.** With QA on `claude-code`, "Claude does not grade its own work" is no longer true. Withholding `Edit` from QA is a brake, not a wall. Task 1 Step 3 decides whether a real path-scoped rule is available; Task 10 Step 5 requires STATUS to say which way it landed.
