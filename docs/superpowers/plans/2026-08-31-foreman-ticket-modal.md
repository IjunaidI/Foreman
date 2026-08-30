# Foreman Ticket Modal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make a held ticket resolvable end to end — click a card, read its criteria, answer BA's questions, and approve, waive, or send the ticket back — plus an intake form that puts new work on the board.

**Architecture:** A generic dialog shell (`ForemanDialog`) owns the accessibility mechanics and, crucially, scrims only `.foreman-root` rather than the window. A hook (`useTicketDetail`) owns fetching one ticket and writing to it, with optimistic updates that revert and name the file on failure. Presentational rows and the gate footer take props and hold no store knowledge, so each is testable in isolation. `TicketModal` assembles them. The board keeps a single `openId` and re-reads the store whenever the modal reports a change — there is still no local copy of a ticket anywhere.

**Tech Stack:** TypeScript, React 19, Vitest + React Testing Library + `@testing-library/user-event`, plain CSS scoped under `.foreman-root`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-08-29-foreman-store-and-design-gate-design.md` — the sections "The ticket modal", "Intake", and "Error handling". Read `CLAUDE.md` first for the hard constraints.

## Global Constraints

- Never set `ANTHROPIC_API_KEY` anywhere — not in code, config, `.env`, test fixtures, or shell.
- **Every selector added in this plan stays scoped under `.foreman-root`.** No reach-out CSS, ever.
- **The scrim is `position: absolute` inside `.foreman-root`, never `position: fixed`.** Fixed would cover Nimbalyst's gutter and title bar, which is exactly what the design forbids.
- Pipeline logic stays out of components. Reuse `gateDecision`, `effectiveStatus`, `STAGES` — do not restate their rules inline.
- The backend module is the only writer of `.foreman/`. The panel writes only through `foremanClient`.
- `NOT_VERIFIED` is never rendered as a pass. Reuse `GateStamp`, which already spells it "NOT VERIFIED".
- Copy rule: a site foreman's voice — plain, declarative, no apologies. **Errors say what happened and name the file.**
- Node 24 (`nvm use 24`) for builds and installs; npm 10 on Node 22 fails with an arborist crash.
- Tests import `{ describe, it, expect, vi }` from `vitest` explicitly even though `globals: true` — match the existing files.
- Run the suite with `npm run test:run` (plain `npm test` starts vitest in watch mode and will not exit).

## Two decisions this plan locks that the spec left open

1. **`Send back to BA` collects a reason, exactly like `Waive`.** The spec's sketch draws it as a plain button, but `recallTicket` in `extension/src/store/ticketStore.ts:240` throws `A recall needs a reason.` on blank input. A button that always fails is worse than one that asks. Both actions share one reason prompt.
2. **The auto-advance annotation on the board is already done.** The spec's decomposition assigned it to Plan 3, but Plan 2 shipped it — `board.css:269-278` renders `PASS auto` at reduced opacity off `data-gate-by='auto'`. This plan mirrors those rules onto the modal header instead of rebuilding them.

---

## File Structure

```
extension/src/board/
  ForemanDialog.tsx        NEW — scrim + role=dialog + focus trap + Escape + focus return
  ForemanDialog.test.tsx   NEW
  useTicketDetail.ts       NEW — one ticket: fetch, optimistic write, revert, refresh
  useTicketDetail.test.ts  NEW
  CriterionRow.tsx         NEW — one acceptance criterion, status via effectiveStatus
  QuestionRow.tsx          NEW — one question: answered prose, or an input that saves
  QuestionRow.test.tsx     NEW
  GateActions.tsx          NEW — approve / send back / waive, with the reason prompt
  GateActions.test.tsx     NEW
  TicketModal.tsx          NEW — assembly: header, sections, empty + malformed states
  TicketModal.test.tsx     NEW
  IntakeDialog.tsx         NEW — title + details -> create_ticket
  IntakeDialog.test.tsx    NEW
  BoardPanel.tsx           MODIFY — openId state, render the modal, render intake
  Masthead.tsx             MODIFY — + onNewTicket
extension/src/styles/
  board.css                MODIFY — position:relative on root, scrim, dialog, rows, actions
```

Each row component takes props and returns markup. All store knowledge lives in `useTicketDetail`; all accessibility mechanics live in `ForemanDialog`. That split is why every task below can be reviewed without reading its neighbours.

---

### Task 1: The dialog shell

**Files:**
- Create: `extension/src/board/ForemanDialog.tsx`
- Test: `extension/src/board/ForemanDialog.test.tsx`
- Modify: `extension/src/styles/board.css` (add `position: relative` to `.foreman-root`, append scrim and dialog rules)

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: `ForemanDialog({ labelledBy: string, onClose: () => void, testId: string, children: React.ReactNode })`. Renders `.foreman-scrim > .foreman-dialog[role=dialog]`, with `data-testid={testId}` on the dialog and `${testId}-scrim` on the scrim.

- [ ] **Step 1: Write the failing test**

Create `extension/src/board/ForemanDialog.test.tsx`:

```tsx
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ForemanDialog } from './ForemanDialog';

/** Mirrors the real tree: the dialog lives inside .foreman-root, opened by a card. */
function Harness({ onClose }: { onClose?: () => void } = {}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="foreman-root">
      <button type="button" onClick={() => setOpen(true)}>Open FM-001</button>
      {open ? (
        <ForemanDialog
          labelledBy="dialog-title"
          testId="ticket-modal"
          onClose={() => { setOpen(false); onClose?.(); }}
        >
          <h2 id="dialog-title">Add session export</h2>
          <button type="button">First</button>
          <button type="button">Last</button>
        </ForemanDialog>
      ) : null}
    </div>
  );
}

async function open() {
  await userEvent.click(screen.getByRole('button', { name: 'Open FM-001' }));
}

describe('ForemanDialog', () => {
  it('is a modal dialog labelled by the ticket title', async () => {
    render(<Harness />);
    await open();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('Add session export');
  });

  it('scrims the board only, so the host gutter stays usable', async () => {
    render(<Harness />);
    await open();
    const scrim = screen.getByTestId('ticket-modal-scrim');
    expect(scrim.closest('.foreman-root')).not.toBeNull();
  });

  it('moves focus into the dialog on open', async () => {
    render(<Harness />);
    await open();
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await open();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('closes when the scrim is clicked but not when the dialog is', async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await open();
    await userEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('ticket-modal-scrim'));
    expect(onClose).toHaveBeenCalled();
  });

  it('returns focus to the card that opened it', async () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open FM-001' });
    await open();
    await userEvent.keyboard('{Escape}');
    expect(opener).toHaveFocus();
  });

  it('traps Tab inside the dialog', async () => {
    render(<Harness />);
    await open();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:run -- extension/src/board/ForemanDialog.test.tsx`
Expected: FAIL — `Failed to resolve import "./ForemanDialog"`.

- [ ] **Step 3: Write the implementation**

Create `extension/src/board/ForemanDialog.tsx`:

```tsx
import { useCallback, useEffect, useRef } from 'react';
import type { ReactNode, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * The overlay shell for everything Foreman opens over the board.
 *
 * The scrim is absolutely positioned inside `.foreman-root`, never fixed to the
 * viewport: Nimbalyst's gutter and top bar stay visible and usable behind it.
 * That is both the no-reach-out rule and the more correct reading — a ticket
 * belongs to Foreman's canvas, not to the window.
 */
export function ForemanDialog({
  labelledBy,
  testId,
  onClose,
  children,
}: {
  labelledBy: string;
  testId: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  // Focus moves in on open and returns to whatever opened it on close, so a
  // keyboard user is never dropped back at the top of the document.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => opener?.focus?.();
  }, []);

  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;

      const nodes = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;

      // The dialog itself is the wrap point, so Tab from it enters the content
      // and Shift+Tab from the first control leaves via the last.
      if (e.shiftKey && (active === first || active === dialogRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose]
  );

  return (
    <div
      className="foreman-scrim"
      data-testid={`${testId}-scrim`}
      onMouseDown={(e: ReactMouseEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="foreman-dialog"
        data-testid={testId}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Add the styles**

In `extension/src/styles/board.css`, add `position: relative;` to the existing `.foreman-root` rule (it currently starts at line 3 with `display: flex;`):

```css
.foreman-root {
  /* The scrim is bounded by this element, so it must establish the containing
     block. Without it the scrim would escape onto the host's chrome. */
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--nim-bg);
  color: var(--nim-text);
  font-family: var(--fm-font-body);
}
```

Then append to the end of the file:

```css
/* Absolute, never fixed: the host's gutter and title bar stay live behind it. */
.foreman-scrim {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: var(--fm-gap-column);
  background: color-mix(in srgb, var(--nim-bg) 76%, transparent);
}

.foreman-dialog {
  display: flex;
  flex-direction: column;
  gap: var(--fm-gap-tight);
  width: min(560px, 100%);
  max-height: 100%;
  min-height: 0;
  padding: var(--fm-gap-column);
  background: var(--nim-bg-secondary);
  border: var(--fm-rule);
  border-top: var(--fm-rule-heavy);
  border-radius: var(--fm-radius);
}

.foreman-dialog:focus-visible {
  outline: 2px solid var(--nim-border-focus);
  outline-offset: 2px;
}

.foreman-button {
  padding: 4px 12px;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  letter-spacing: 0.04em;
  color: var(--nim-text);
  background: transparent;
  border: var(--fm-rule);
  border-radius: var(--fm-radius);
  cursor: pointer;
}

.foreman-button:hover:not(:disabled) {
  background: var(--nim-bg-hover);
}

.foreman-button:disabled {
  color: var(--nim-text-disabled);
  cursor: not-allowed;
}

.foreman-button[data-variant='primary'] {
  color: var(--nim-primary);
  border-color: var(--nim-primary);
  font-weight: 600;
}

.foreman-button[data-variant='primary']:disabled {
  color: var(--nim-text-disabled);
  border-color: var(--nim-border);
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm run test:run -- extension/src/board/ForemanDialog.test.tsx`
Expected: PASS, 7 tests.

- [ ] **Step 6: Commit**

```bash
git add extension/src/board/ForemanDialog.tsx extension/src/board/ForemanDialog.test.tsx extension/src/styles/board.css
git commit -m "feat: add the dialog shell, scrimmed to the board only"
```

---

### Task 2: The ticket detail hook

**Files:**
- Create: `extension/src/board/useTicketDetail.ts`
- Test: `extension/src/board/useTicketDetail.test.ts`

**Interfaces:**
- Consumes: `getTicket`, `answerQuestion`, `setDesignGate`, `recallTicket`, `setForemanServices` from `./foremanClient`; `TicketRecord` from `../store/ticketSchema`; `GateVerdict` from `./types`.
- Produces: `useTicketDetail(id: string | null, onChanged: () => void): TicketDetail`, where
  ```ts
  interface TicketDetail {
    record: TicketRecord | null;
    loading: boolean;
    error: string | null;
    actionError: string | null;
    busy: boolean;
    answer: (questionId: string, text: string) => Promise<boolean>;
    setGate: (verdict: GateVerdict, reason?: string) => Promise<boolean>;
    sendBack: (reason: string) => Promise<boolean>;
  }
  ```
  Every mutation resolves `true` when the store accepted the write and `false` when it did not. Callers use that boolean to decide whether to clear what the user typed.

- [ ] **Step 1: Write the failing test**

Create `extension/src/board/useTicketDetail.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useTicketDetail } from './useTicketDetail';
import { setForemanServices } from './foremanClient';
import type { TicketRecord } from '../store/ticketSchema';

beforeEach(() => setForemanServices(null));

function rec(over: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-003', title: 'Retry bounded QA loop', stage: 'ba',
      created: '', updated: '', gates: {}, retry: { attempt: 0, limit: 3 },
    },
    summary: 'Bound the QA retry loop.',
    requirements: {
      completeness: 'needs_input',
      criteria: [{ id: 'AC-1', text: 'Stops at three', status: 'not_verified' }],
      questions: [{ id: 'Q-1', asked_by: 'BA', asked_at: '', text: 'What limit?', answer: null, answered_at: null }],
    },
    ...over,
  };
}

/** Dispatches on the un-namespaced tool name so a test only stubs what it uses. */
function backend(handlers: Record<string, (args: Record<string, unknown>) => unknown>) {
  const callBackendTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    const fn = handlers[name.replace(/^foreman\./, '')];
    if (!fn) throw new Error(`unexpected tool ${name}`);
    return fn(args);
  });
  setForemanServices({ ai: { callBackendTool } });
  return callBackendTool;
}

describe('useTicketDetail', () => {
  it('reads the ticket when one is opened', async () => {
    backend({ get_ticket: () => rec() });
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record?.ticket.id).toBe('FM-003'));
    expect(result.current.error).toBeNull();
  });

  it('holds no ticket while nothing is open', async () => {
    const call = backend({ get_ticket: () => rec() });
    const { result } = renderHook(() => useTicketDetail(null, () => {}));
    await waitFor(() => expect(result.current.record).toBeNull());
    expect(call).not.toHaveBeenCalled();
  });

  it('reports an unreadable ticket instead of an empty modal', async () => {
    backend({ get_ticket: () => { throw new Error('ENOENT: no such file'); } });
    const { result } = renderHook(() => useTicketDetail('FM-404', () => {}));
    await waitFor(() => expect(result.current.error).toMatch(/ENOENT/));
    expect(result.current.record).toBeNull();
  });

  it('shows the answer before the disk has it, then refreshes from the store', async () => {
    let answered = false;
    backend({
      get_ticket: () => {
        const r = rec();
        if (answered) {
          r.requirements!.questions[0].answer = 'Three.';
          r.requirements!.completeness = 'complete';
        }
        return r;
      },
      answer_question: () => { answered = true; return { ok: true }; },
    });
    const onChanged = vi.fn();
    const { result } = renderHook(() => useTicketDetail('FM-003', onChanged));
    await waitFor(() => expect(result.current.record).not.toBeNull());

    await act(async () => {
      await expect(result.current.answer('Q-1', 'Three.')).resolves.toBe(true);
    });
    expect(result.current.record?.requirements?.questions[0].answer).toBe('Three.');
    expect(result.current.record?.requirements?.completeness).toBe('complete');
    expect(onChanged).toHaveBeenCalled();
  });

  it('reverts and names requirements.md when a save fails', async () => {
    backend({
      get_ticket: () => rec(),
      answer_question: () => { throw new Error('EACCES: permission denied'); },
    });
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record).not.toBeNull());

    await act(async () => {
      await expect(result.current.answer('Q-1', 'Three.')).resolves.toBe(false);
    });
    expect(result.current.record?.requirements?.questions[0].answer).toBeNull();
    expect(result.current.actionError).toBe('EACCES: permission denied — .foreman/FM-003/requirements.md');
  });

  it('names ticket.md when a gate write fails', async () => {
    backend({
      get_ticket: () => rec(),
      set_design_gate: () => { throw new Error('A waived gate needs a reason.'); },
    });
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record).not.toBeNull());

    await act(async () => {
      await expect(result.current.setGate('WAIVED')).resolves.toBe(false);
    });
    expect(result.current.actionError).toBe('A waived gate needs a reason. — .foreman/FM-003/ticket.md');
  });

  it('sends a ticket back with its reason', async () => {
    const call = backend({ get_ticket: () => rec(), recall_ticket: () => ({ ok: true }) });
    const { result } = renderHook(() => useTicketDetail('FM-003', () => {}));
    await waitFor(() => expect(result.current.record).not.toBeNull());

    await act(async () => {
      await expect(result.current.sendBack('Criteria are too thin.')).resolves.toBe(true);
    });
    expect(call).toHaveBeenCalledWith('foreman.recall_ticket', {
      id: 'FM-003', reason: 'Criteria are too thin.',
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:run -- extension/src/board/useTicketDetail.test.ts`
Expected: FAIL — `Failed to resolve import "./useTicketDetail"`.

- [ ] **Step 3: Write the implementation**

Create `extension/src/board/useTicketDetail.ts`:

```ts
import { useCallback, useEffect, useRef, useState } from 'react';
import { getTicket, answerQuestion, setDesignGate, recallTicket } from './foremanClient';
import type { TicketRecord } from '../store/ticketSchema';
import type { GateVerdict } from './types';

const requirementsPath = (id: string) => `.foreman/${id}/requirements.md`;
const ticketPath = (id: string) => `.foreman/${id}/ticket.md`;

export interface TicketDetail {
  record: TicketRecord | null;
  loading: boolean;
  /** The ticket could not be read at all. */
  error: string | null;
  /** A write failed. Names the file, per the copy rule. */
  actionError: string | null;
  busy: boolean;
  answer: (questionId: string, text: string) => Promise<boolean>;
  setGate: (verdict: GateVerdict, reason?: string) => Promise<boolean>;
  sendBack: (reason: string) => Promise<boolean>;
}

/** Apply an answer locally so the row updates before the disk does. */
function withAnswer(record: TicketRecord, questionId: string, text: string): TicketRecord {
  if (!record.requirements) return record;
  return {
    ...record,
    requirements: {
      ...record.requirements,
      questions: (record.requirements.questions ?? []).map((q) =>
        q.id === questionId ? { ...q, answer: text, answered_at: new Date().toISOString() } : q
      ),
    },
  };
}

/**
 * One ticket, read through the backend module and written the same way. There is
 * no local copy that outlives a write: every successful write re-reads the
 * ticket, so what the modal shows is what is on disk.
 */
export function useTicketDetail(id: string | null, onChanged: () => void): TicketDetail {
  const [record, setRecord] = useState<TicketRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Held in a ref so a caller passing an inline arrow does not refetch on every render.
  const changed = useRef(onChanged);
  changed.current = onChanged;

  useEffect(() => {
    setActionError(null);
    if (!id) {
      setRecord(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const next = await getTicket(id);
        if (cancelled) return;
        setRecord(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setRecord(null);
        setError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id]);

  const run = useCallback(
    async (
      ticketId: string,
      write: () => Promise<void>,
      file: string,
      optimistic?: (r: TicketRecord) => TicketRecord
    ): Promise<boolean> => {
      const previous = record;
      if (previous && optimistic) setRecord(optimistic(previous));
      setActionError(null);
      setBusy(true);

      try {
        await write();
      } catch (err) {
        setRecord(previous);
        setActionError(`${(err as Error).message} — ${file}`);
        setBusy(false);
        return false;
      }

      // The write landed. A refresh that fails afterwards must not be reported
      // as a failed write — keep the optimistic view rather than lying about it.
      try {
        setRecord(await getTicket(ticketId));
      } catch {
        /* intentionally ignored */
      }
      changed.current();
      setBusy(false);
      return true;
    },
    [record]
  );

  const answer = useCallback(
    async (questionId: string, text: string) => {
      if (!id) return false;
      return run(
        id,
        () => answerQuestion(id, questionId, text),
        requirementsPath(id),
        (r) => withAnswer(r, questionId, text)
      );
    },
    [id, run]
  );

  const setGate = useCallback(
    async (verdict: GateVerdict, reason?: string) => {
      if (!id) return false;
      return run(id, () => setDesignGate(id, verdict, reason), ticketPath(id));
    },
    [id, run]
  );

  const sendBack = useCallback(
    async (reason: string) => {
      if (!id) return false;
      return run(id, () => recallTicket(id, reason), ticketPath(id));
    },
    [id, run]
  );

  return { record, loading, error, actionError, busy, answer, setGate, sendBack };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm run test:run -- extension/src/board/useTicketDetail.test.ts`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add extension/src/board/useTicketDetail.ts extension/src/board/useTicketDetail.test.ts
git commit -m "feat: add the ticket detail hook with reverting optimistic writes"
```

---

### Task 3: The criterion and question rows

**Files:**
- Create: `extension/src/board/CriterionRow.tsx`
- Create: `extension/src/board/QuestionRow.tsx`
- Test: `extension/src/board/QuestionRow.test.tsx`
- Modify: `extension/src/styles/board.css` (append row styles)

**Interfaces:**
- Consumes: `effectiveStatus` from `../store/hash`; `Criterion`, `Question` from `../store/ticketSchema`.
- Produces:
  - `CriterionRow({ criterion: Criterion })` — an `<li>` with `data-testid={'criterion-' + criterion.id}` and `data-status` set to the **effective** status.
  - `QuestionRow({ question: Question, disabled: boolean, onAnswer: (questionId: string, text: string) => Promise<boolean> })` — an `<li>` with `data-testid={'question-' + question.id}`. The input is labelled `Answer <id>`.
  - `shortStamp(iso: string): string` exported from `QuestionRow.tsx`.

- [ ] **Step 1: Write the failing test**

Create `extension/src/board/QuestionRow.test.tsx`:

```tsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QuestionRow } from './QuestionRow';
import { CriterionRow } from './CriterionRow';
import { criterionHash } from '../store/hash';
import type { Question } from '../store/ticketSchema';

const q = (over: Partial<Question> = {}): Question => ({
  id: 'Q-1', asked_by: 'BA', asked_at: '2026-08-29T09:40:00.000Z',
  text: 'What format should the export use?', answer: null, answered_at: null, ...over,
});

describe('QuestionRow', () => {
  it('offers an input for an unanswered question', () => {
    render(<QuestionRow question={q()} disabled={false} onAnswer={async () => true} />);
    expect(screen.getByLabelText('Answer Q-1')).toBeInTheDocument();
  });

  it('shows an answered question as text rather than an editable field', () => {
    const answered = q({ answer: 'Markdown.', answered_at: '2026-08-29T10:02:00.000Z' });
    render(<QuestionRow question={answered} disabled={false} onAnswer={async () => true} />);
    expect(screen.getByText('Markdown.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Answer Q-1')).not.toBeInTheDocument();
  });

  it('sends the typed answer to the store', async () => {
    const onAnswer = vi.fn(async () => true);
    render(<QuestionRow question={q()} disabled={false} onAnswer={onAnswer} />);
    await userEvent.type(screen.getByLabelText('Answer Q-1'), 'Markdown.');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onAnswer).toHaveBeenCalledWith('Q-1', 'Markdown.');
  });

  it('keeps the typed text when the save fails', async () => {
    render(<QuestionRow question={q()} disabled={false} onAnswer={async () => false} />);
    const input = screen.getByLabelText('Answer Q-1');
    await userEvent.type(input, 'Markdown.');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(input).toHaveValue('Markdown.');
  });

  it('clears the field once the store has the answer', async () => {
    render(<QuestionRow question={q()} disabled={false} onAnswer={async () => true} />);
    const input = screen.getByLabelText('Answer Q-1');
    await userEvent.type(input, 'Markdown.');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(input).toHaveValue('');
  });

  it('will not save an empty answer', () => {
    render(<QuestionRow question={q()} disabled={false} onAnswer={async () => true} />);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

describe('CriterionRow', () => {
  it('marks a verified criterion as verified', () => {
    const text = 'Stops at three attempts';
    render(<CriterionRow criterion={{ id: 'AC-1', text, status: 'verified', verified_text_hash: criterionHash(text) }} />);
    expect(screen.getByTestId('criterion-AC-1')).toHaveAttribute('data-status', 'verified');
  });

  it('never shows a criterion whose text moved since verification as verified', () => {
    render(<CriterionRow criterion={{ id: 'AC-2', text: 'rewritten since', status: 'verified', verified_text_hash: criterionHash('the original') }} />);
    expect(screen.getByTestId('criterion-AC-2')).toHaveAttribute('data-status', 'not_verified');
  });

  it('gives the status mark an accessible name, not just a glyph', () => {
    render(<CriterionRow criterion={{ id: 'AC-3', text: 'No runnable assertion', status: 'not_verified' }} />);
    expect(screen.getByLabelText('not verified')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:run -- extension/src/board/QuestionRow.test.tsx`
Expected: FAIL — `Failed to resolve import "./QuestionRow"`.

- [ ] **Step 3: Write CriterionRow**

Create `extension/src/board/CriterionRow.tsx`:

```tsx
import { effectiveStatus } from '../store/hash';
import type { Criterion, CriterionStatus } from '../store/ticketSchema';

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
 * Status comes from `effectiveStatus`, never from `criterion.status` directly: a
 * criterion whose text changed after QA read it has not been verified.
 */
export function CriterionRow({ criterion }: { criterion: Criterion }) {
  const status = effectiveStatus(criterion);
  return (
    <li className="foreman-criterion" data-status={status} data-testid={`criterion-${criterion.id}`}>
      <span className="foreman-criterion__id">{criterion.id}</span>
      <span className="foreman-criterion__mark" role="img" aria-label={LABEL[status]}>
        {GLYPH[status]}
      </span>
      <span className="foreman-criterion__text">{criterion.text}</span>
    </li>
  );
}
```

- [ ] **Step 4: Write QuestionRow**

Create `extension/src/board/QuestionRow.tsx`:

```tsx
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Question } from '../store/ticketSchema';

/** `29 Aug 09:40` — short enough to sit beside the asker on one line. */
export function shortStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d
    .toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    .replace(',', '');
}

export function QuestionRow({
  question,
  disabled,
  onAnswer,
}: {
  question: Question;
  disabled: boolean;
  onAnswer: (questionId: string, text: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const answered = question.answer !== null && question.answer !== undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setSaving(true);
    const ok = await onAnswer(question.id, text);
    setSaving(false);
    // Cleared only once the store has it. Losing a typed answer is worse than a
    // slow save, so a failure leaves the text exactly where it was.
    if (ok) setDraft('');
  }

  return (
    <li
      className="foreman-question"
      data-answered={answered ? 'true' : 'false'}
      data-testid={`question-${question.id}`}
    >
      <div className="foreman-question__meta">
        <span className="foreman-question__id">{question.id}</span>
        <span className="foreman-question__stamp">
          {question.asked_by} · {shortStamp(question.asked_at)}
        </span>
      </div>
      <p className="foreman-question__text">{question.text}</p>

      {answered ? (
        <div className="foreman-question__answer">
          <span className="foreman-question__stamp">You · {shortStamp(question.answered_at ?? '')}</span>
          <p className="foreman-question__answer-text">{question.answer}</p>
        </div>
      ) : (
        <form className="foreman-question__form" onSubmit={submit}>
          <input
            type="text"
            className="foreman-input"
            aria-label={`Answer ${question.id}`}
            placeholder="your answer…"
            value={draft}
            disabled={disabled || saving}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button
            type="submit"
            className="foreman-button"
            disabled={disabled || saving || draft.trim() === ''}
          >
            Save
          </button>
        </form>
      )}
    </li>
  );
}
```

- [ ] **Step 5: Add the styles**

Append to `extension/src/styles/board.css`:

```css
.foreman-input {
  flex: 1;
  min-width: 0;
  padding: 4px 8px;
  font-family: var(--fm-font-body);
  font-size: 0.8125rem;
  color: var(--nim-text);
  background: var(--nim-bg);
  border: var(--fm-rule);
  border-radius: var(--fm-radius);
}

.foreman-input:focus-visible {
  outline: none;
  border-color: var(--nim-border-focus);
}

.foreman-input:disabled {
  color: var(--nim-text-disabled);
}

.foreman-criterion {
  display: grid;
  grid-template-columns: auto auto 1fr;
  align-items: baseline;
  gap: var(--fm-gap-tight);
  padding: var(--fm-gap-hair) 0;
  font-size: 0.8125rem;
}

.foreman-criterion__id,
.foreman-criterion__mark {
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
}

.foreman-criterion__id { color: var(--nim-text-faint); }
.foreman-criterion__mark { color: var(--nim-text-muted); }
.foreman-criterion[data-status='verified'] .foreman-criterion__mark { color: var(--nim-success); }
.foreman-criterion[data-status='failed'] .foreman-criterion__mark { color: var(--nim-error); }
.foreman-criterion[data-status='not_verified'] .foreman-criterion__mark { color: var(--nim-warning); }

.foreman-question {
  display: flex;
  flex-direction: column;
  gap: var(--fm-gap-hair);
  padding: var(--fm-gap-tight) 0;
  border-top: var(--fm-rule);
}

.foreman-question__meta {
  display: flex;
  align-items: baseline;
  gap: var(--fm-gap-tight);
}

.foreman-question__id,
.foreman-question__stamp {
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-text-faint);
}

.foreman-question__text {
  margin: 0;
  font-size: 0.8125rem;
}

.foreman-question__answer-text {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--nim-text-muted);
}

.foreman-question__form {
  display: flex;
  gap: var(--fm-gap-tight);
  margin-top: var(--fm-gap-hair);
}

/* An unanswered question is the thing holding the ticket — mark it as such. */
.foreman-question[data-answered='false'] {
  border-left: 3px solid var(--nim-warning);
  padding-left: var(--fm-gap-tight);
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm run test:run -- extension/src/board/QuestionRow.test.tsx`
Expected: PASS, 9 tests.

- [ ] **Step 7: Commit**

```bash
git add extension/src/board/CriterionRow.tsx extension/src/board/QuestionRow.tsx extension/src/board/QuestionRow.test.tsx extension/src/styles/board.css
git commit -m "feat: add criterion and question rows"
```

---

### Task 4: The gate actions

**Files:**
- Create: `extension/src/board/GateActions.tsx`
- Test: `extension/src/board/GateActions.test.tsx`
- Modify: `extension/src/styles/board.css` (append action styles)

**Interfaces:**
- Consumes: nothing from earlier tasks; it is pure props.
- Produces:
  ```ts
  GateActions({
    unansweredCount: number;
    disabledReason: string | null;   // set only when nothing can be decided (malformed)
    busy: boolean;
    onApprove: () => Promise<boolean>;
    onWaive: (reason: string) => Promise<boolean>;
    onSendBack: (reason: string) => Promise<boolean>;
  })
  ```
  Buttons are named exactly `Approve design`, `Send back to BA`, `Waive…`. The reason prompt's submit buttons are `Waive` and `Send back`.

- [ ] **Step 1: Write the failing test**

Create `extension/src/board/GateActions.test.tsx`:

```tsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GateActions } from './GateActions';

const noop = async () => true;

function setup(over: Partial<Parameters<typeof GateActions>[0]> = {}) {
  const props = {
    unansweredCount: 0,
    disabledReason: null,
    busy: false,
    onApprove: vi.fn(noop),
    onWaive: vi.fn(noop),
    onSendBack: vi.fn(noop),
    ...over,
  };
  render(<GateActions {...props} />);
  return props;
}

describe('GateActions', () => {
  it('will not let you approve while a question is unanswered', () => {
    setup({ unansweredCount: 2 });
    expect(screen.getByRole('button', { name: 'Approve design' })).toBeDisabled();
  });

  it('says why approval is blocked rather than greying out silently', () => {
    setup({ unansweredCount: 2 });
    expect(screen.getByTestId('gate-note')).toHaveTextContent('2 questions unanswered');
  });

  it('counts a single unanswered question in the singular', () => {
    setup({ unansweredCount: 1 });
    expect(screen.getByTestId('gate-note')).toHaveTextContent('1 question unanswered');
  });

  it('enables approval once every question is answered', async () => {
    const { onApprove } = setup({ unansweredCount: 0 });
    await userEvent.click(screen.getByRole('button', { name: 'Approve design' }));
    expect(onApprove).toHaveBeenCalled();
  });

  it('refuses to waive without a reason', async () => {
    const { onWaive } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Waive…' }));
    expect(screen.getByRole('button', { name: 'Waive' })).toBeDisabled();
    expect(onWaive).not.toHaveBeenCalled();
  });

  it('waives with the reason you gave', async () => {
    const { onWaive } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Waive…' }));
    await userEvent.type(screen.getByLabelText('Why is this being waived?'), 'Shipping behind a flag.');
    await userEvent.click(screen.getByRole('button', { name: 'Waive' }));
    expect(onWaive).toHaveBeenCalledWith('Shipping behind a flag.');
  });

  it('asks for a reason before sending a ticket back, because the store requires one', async () => {
    const { onSendBack } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Send back to BA' }));
    expect(screen.getByRole('button', { name: 'Send back' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Why is this going back?'), 'Criteria are too thin.');
    await userEvent.click(screen.getByRole('button', { name: 'Send back' }));
    expect(onSendBack).toHaveBeenCalledWith('Criteria are too thin.');
  });

  it('keeps the prompt open when the write is rejected', async () => {
    setup({ onWaive: vi.fn(async () => false) });
    await userEvent.click(screen.getByRole('button', { name: 'Waive…' }));
    await userEvent.type(screen.getByLabelText('Why is this being waived?'), 'Because.');
    await userEvent.click(screen.getByRole('button', { name: 'Waive' }));
    expect(screen.getByLabelText('Why is this being waived?')).toHaveValue('Because.');
  });

  it('cancels the prompt without writing anything', async () => {
    const { onWaive } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Waive…' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Approve design' })).toBeInTheDocument();
    expect(onWaive).not.toHaveBeenCalled();
  });

  it('disables every decision on a ticket that could not be read', () => {
    setup({ disabledReason: 'This ticket could not be read.' });
    expect(screen.getByRole('button', { name: 'Approve design' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send back to BA' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Waive…' })).toBeDisabled();
    expect(screen.getByTestId('gate-note')).toHaveTextContent('This ticket could not be read.');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:run -- extension/src/board/GateActions.test.tsx`
Expected: FAIL — `Failed to resolve import "./GateActions"`.

- [ ] **Step 3: Write the implementation**

Create `extension/src/board/GateActions.tsx`:

```tsx
import { useState } from 'react';
import type { FormEvent } from 'react';

type Prompt = 'waive' | 'send-back';

const PROMPT_LABEL: Record<Prompt, string> = {
  waive: 'Why is this being waived?',
  'send-back': 'Why is this going back?',
};

const PROMPT_COMMIT: Record<Prompt, string> = {
  waive: 'Waive',
  'send-back': 'Send back',
};

/**
 * The write half of the modal. Two rules the audit trail depends on:
 *
 * - Approval is refused while any question is unanswered, and the note says so
 *   rather than the button greying out in silence.
 * - Both `Waive` and `Send back to BA` collect a reason first. Waive because a
 *   waived gate with no recorded reason is how an audit trail becomes worthless;
 *   send back because `recallTicket` rejects a blank one outright.
 */
export function GateActions({
  unansweredCount,
  disabledReason,
  busy,
  onApprove,
  onWaive,
  onSendBack,
}: {
  unansweredCount: number;
  /** Set only when no decision can be made at all — a ticket that would not parse. */
  disabledReason: string | null;
  busy: boolean;
  onApprove: () => Promise<boolean>;
  onWaive: (reason: string) => Promise<boolean>;
  onSendBack: (reason: string) => Promise<boolean>;
}) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [reason, setReason] = useState('');

  const approveBlocked =
    disabledReason ??
    (unansweredCount > 0
      ? `${unansweredCount} question${unansweredCount === 1 ? '' : 's'} unanswered`
      : null);

  function dismiss() {
    setPrompt(null);
    setReason('');
  }

  async function commit(e: FormEvent) {
    e.preventDefault();
    const text = reason.trim();
    if (!prompt || !text) return;
    const ok = prompt === 'waive' ? await onWaive(text) : await onSendBack(text);
    // A rejected write leaves the prompt open with the reason intact.
    if (ok) dismiss();
  }

  return (
    <footer className="foreman-gate-actions">
      <div className="foreman-gate-actions__head">
        <span className="foreman-gate-actions__name">Design gate</span>
        <span className="foreman-gate-actions__note" data-testid="gate-note">
          {approveBlocked ?? 'Ready to approve'}
        </span>
      </div>

      {prompt ? (
        <form className="foreman-gate-actions__row" onSubmit={commit}>
          <label className="foreman-gate-actions__label" htmlFor="foreman-reason">
            {PROMPT_LABEL[prompt]}
          </label>
          <input
            id="foreman-reason"
            type="text"
            className="foreman-input"
            value={reason}
            autoFocus
            disabled={busy}
            onChange={(e) => setReason(e.target.value)}
          />
          <button type="submit" className="foreman-button" disabled={busy || reason.trim() === ''}>
            {PROMPT_COMMIT[prompt]}
          </button>
          <button type="button" className="foreman-button" disabled={busy} onClick={dismiss}>
            Cancel
          </button>
        </form>
      ) : (
        <div className="foreman-gate-actions__row">
          <button
            type="button"
            className="foreman-button"
            data-variant="primary"
            disabled={busy || approveBlocked !== null}
            onClick={() => void onApprove()}
          >
            Approve design
          </button>
          <button
            type="button"
            className="foreman-button"
            disabled={busy || disabledReason !== null}
            onClick={() => setPrompt('send-back')}
          >
            Send back to BA
          </button>
          <button
            type="button"
            className="foreman-button"
            disabled={busy || disabledReason !== null}
            onClick={() => setPrompt('waive')}
          >
            Waive…
          </button>
        </div>
      )}
    </footer>
  );
}
```

- [ ] **Step 4: Add the styles**

Append to `extension/src/styles/board.css`:

```css
/* Actions write, so they sit at the bottom under a heavy rule — the same split
   as a work order: the stamp reads at the top, the signature goes at the foot. */
.foreman-gate-actions {
  display: flex;
  flex-direction: column;
  gap: var(--fm-gap-tight);
  padding-top: var(--fm-gap-tight);
  border-top: var(--fm-rule-heavy);
}

.foreman-gate-actions__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--fm-gap-tight);
}

.foreman-gate-actions__name {
  font-family: var(--fm-font-display);
  font-size: var(--fm-size-stage);
  font-weight: 600;
  letter-spacing: var(--fm-track-wide);
  text-transform: uppercase;
}

.foreman-gate-actions__note,
.foreman-gate-actions__label {
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-text-muted);
}

.foreman-gate-actions__row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--fm-gap-tight);
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm run test:run -- extension/src/board/GateActions.test.tsx`
Expected: PASS, 10 tests.

- [ ] **Step 6: Commit**

```bash
git add extension/src/board/GateActions.tsx extension/src/board/GateActions.test.tsx extension/src/styles/board.css
git commit -m "feat: add gate actions with a reason prompt for waive and recall"
```

---

### Task 5: The ticket modal

**Files:**
- Create: `extension/src/board/TicketModal.tsx`
- Test: `extension/src/board/TicketModal.test.tsx`
- Modify: `extension/src/styles/board.css` (append modal styles)

**Interfaces:**
- Consumes: `ForemanDialog` (Task 1), `useTicketDetail` (Task 2), `CriterionRow` and `QuestionRow` (Task 3), `GateActions` (Task 4), plus the existing `GateStamp` and `STAGES`.
- Produces: `TicketModal({ id: string, onClose: () => void, onChanged: () => void })`. Renders with `testId="ticket-modal"`.

- [ ] **Step 1: Write the failing test**

Create `extension/src/board/TicketModal.test.tsx`:

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TicketModal } from './TicketModal';
import { setForemanServices } from './foremanClient';
import type { TicketRecord } from '../store/ticketSchema';

beforeEach(() => setForemanServices(null));

function rec(over: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-003', title: 'Retry bounded QA loop', stage: 'qa',
      created: '', updated: '', gates: {}, retry: { attempt: 2, limit: 3 },
    },
    summary: 'Bound the QA retry loop at three attempts.',
    requirements: {
      completeness: 'needs_input',
      criteria: [{ id: 'AC-1', text: 'Stops at three', status: 'not_verified' }],
      questions: [{ id: 'Q-1', asked_by: 'BA', asked_at: '2026-08-29T09:40:00.000Z', text: 'What limit?', answer: null, answered_at: null }],
    },
    ...over,
  };
}

function backend(handlers: Record<string, (args: Record<string, unknown>) => unknown>) {
  const callBackendTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    const fn = handlers[name.replace(/^foreman\./, '')];
    if (!fn) throw new Error(`unexpected tool ${name}`);
    return fn(args);
  });
  setForemanServices({ ai: { callBackendTool } });
  return callBackendTool;
}

describe('TicketModal', () => {
  it('names the ticket and where it sits', async () => {
    backend({ get_ticket: () => rec() });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('heading', { name: 'Retry bounded QA loop' })).toBeInTheDocument();
    expect(screen.getByTestId('ticket-modal')).toHaveTextContent('QA · retry 2 of 3');
  });

  it('shows the summary, the criteria, and the unanswered count', async () => {
    backend({ get_ticket: () => rec() });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('Bound the QA retry loop at three attempts.')).toBeInTheDocument();
    expect(screen.getByTestId('criterion-AC-1')).toBeInTheDocument();
    expect(screen.getByTestId('gate-note')).toHaveTextContent('1 question unanswered');
  });

  it('marks an unattended pass so it is never mistaken for one you read', async () => {
    backend({ get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'dev', gates: { design: { verdict: 'PASS', at: '', by: 'auto' } } } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('modal-head')).toHaveAttribute('data-gate-by', 'auto'));
    expect(screen.getByTestId('stamp-PASS')).toBeInTheDocument();
  });

  it('says BA has not run when there are no requirements', async () => {
    backend({ get_ticket: () => rec({ requirements: null }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText("No requirements yet — BA hasn't run.")).toBeInTheDocument();
  });

  it('opens a malformed ticket to its file and parse error, with the gate closed', async () => {
    backend({ get_ticket: () => rec({ malformed: { file: '.foreman/FM-003/ticket.md', reason: 'Invalid YAML: bad indent' } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText(/Invalid YAML: bad indent/)).toBeInTheDocument();
    expect(screen.getByText(/\.foreman\/FM-003\/ticket\.md/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve design' })).toBeDisabled();
  });

  it('records an approval as a human PASS and reloads the board', async () => {
    const answered = rec();
    answered.requirements!.questions[0].answer = 'Three.';
    answered.requirements!.questions[0].answered_at = '2026-08-29T10:02:00.000Z';
    const call = backend({ get_ticket: () => answered, set_design_gate: () => ({ ok: true }) });
    const onChanged = vi.fn();
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={onChanged} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Approve design' }));
    expect(call).toHaveBeenCalledWith('foreman.set_design_gate', { id: 'FM-003', verdict: 'PASS' });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('leaves send-back available on a ticket that already advanced', async () => {
    backend({ get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'dev', gates: { design: { verdict: 'PASS', at: '', by: 'auto' } } } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Send back to BA' })).toBeEnabled();
  });

  it('names the file when a save is rejected', async () => {
    backend({
      get_ticket: () => rec(),
      answer_question: () => { throw new Error('EACCES: permission denied'); },
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.type(await screen.findByLabelText('Answer Q-1'), 'Three.');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('.foreman/FM-003/requirements.md');
  });

  it('closes from the close button', async () => {
    backend({ get_ticket: () => rec() });
    const onClose = vi.fn();
    render(<TicketModal id="FM-003" onClose={onClose} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Close ticket' }));
    expect(onClose).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:run -- extension/src/board/TicketModal.test.tsx`
Expected: FAIL — `Failed to resolve import "./TicketModal"`.

- [ ] **Step 3: Write the implementation**

Create `extension/src/board/TicketModal.tsx`:

```tsx
import { ForemanDialog } from './ForemanDialog';
import { GateStamp } from './GateStamp';
import { CriterionRow } from './CriterionRow';
import { QuestionRow } from './QuestionRow';
import { GateActions } from './GateActions';
import { useTicketDetail } from './useTicketDetail';
import { STAGES } from './stages';
import type { StageId } from './types';

const TITLE_ID = 'foreman-modal-title';

const stageLabel = (id: StageId): string => STAGES.find((s) => s.id === id)?.label ?? id;

/**
 * Where a held ticket is resolved, and where a ticket that advanced unattended
 * can be inspected after the fact. The stamp reads at the top and the actions
 * write at the bottom — the same split as the work order the card stands for.
 */
export function TicketModal({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { record, loading, error, actionError, busy, answer, setGate, sendBack } =
    useTicketDetail(id, onChanged);

  if (loading || (!record && !error)) {
    return (
      <ForemanDialog labelledBy={TITLE_ID} testId="ticket-modal" onClose={onClose}>
        <h2 className="foreman-modal__title" id={TITLE_ID}>{id}</h2>
        <p className="foreman-modal__empty">Reading the ticket…</p>
      </ForemanDialog>
    );
  }

  if (!record) {
    return (
      <ForemanDialog labelledBy={TITLE_ID} testId="ticket-modal" onClose={onClose}>
        <h2 className="foreman-modal__title" id={TITLE_ID}>{id}</h2>
        <p className="foreman-modal__error" role="alert">
          {error} — .foreman/{id}/ticket.md
        </p>
        <button type="button" className="foreman-button" onClick={onClose}>Close</button>
      </ForemanDialog>
    );
  }

  const { ticket, summary, requirements, malformed } = record;
  // The same expression the card uses, so you recognise the ticket you clicked.
  const gate = ticket.gates?.verdict ?? ticket.gates?.design;
  const criteria = requirements?.criteria ?? [];
  const questions = requirements?.questions ?? [];
  const unanswered = questions.filter((q) => q.answer === null || q.answer === undefined).length;
  const retry = ticket.retry ?? { attempt: 0, limit: 3 };

  return (
    <ForemanDialog labelledBy={TITLE_ID} testId="ticket-modal" onClose={onClose}>
      <header className="foreman-modal__head" data-testid="modal-head" data-gate-by={gate?.by ?? 'none'}>
        <span className="foreman-ticket__id">{ticket.id}</span>
        {gate && !malformed ? <GateStamp verdict={gate.verdict} /> : null}
        <button
          type="button"
          className="foreman-modal__close"
          aria-label="Close ticket"
          onClick={onClose}
        >
          ✕
        </button>
      </header>

      <h2 className="foreman-modal__title" id={TITLE_ID}>
        {malformed ? 'Could not read this ticket' : ticket.title}
      </h2>
      <p className="foreman-modal__stage">
        {stageLabel(ticket.stage)}
        {retry.attempt > 0 ? ` · retry ${retry.attempt} of ${retry.limit}` : ''}
      </p>

      <div className="foreman-modal__body">
        {malformed ? (
          <p className="foreman-modal__error">
            {malformed.file} — {malformed.reason}
          </p>
        ) : (
          <>
            <section className="foreman-modal__section">
              <h3 className="foreman-modal__section-name">Summary</h3>
              {summary.trim() ? (
                <p className="foreman-modal__prose">{summary.trim()}</p>
              ) : (
                <p className="foreman-modal__empty">No summary on this ticket.</p>
              )}
            </section>

            <section className="foreman-modal__section">
              <h3 className="foreman-modal__section-name">
                Acceptance criteria
                <span className="foreman-modal__count">{criteria.length}</span>
              </h3>
              {requirements === null ? (
                <p className="foreman-modal__empty">No requirements yet — BA hasn&apos;t run.</p>
              ) : criteria.length === 0 ? (
                <p className="foreman-modal__empty">BA produced no acceptance criteria.</p>
              ) : (
                <ul className="foreman-modal__list">
                  {criteria.map((c) => <CriterionRow key={c.id} criterion={c} />)}
                </ul>
              )}
            </section>

            <section className="foreman-modal__section">
              <h3 className="foreman-modal__section-name">
                Open questions
                <span className="foreman-modal__count">{unanswered} unanswered</span>
              </h3>
              {questions.length === 0 ? (
                <p className="foreman-modal__empty">Nothing waiting on you.</p>
              ) : (
                <ul className="foreman-modal__list">
                  {questions.map((q) => (
                    <QuestionRow key={q.id} question={q} disabled={busy} onAnswer={answer} />
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>

      {actionError ? (
        <p className="foreman-modal__error" role="alert">{actionError}</p>
      ) : null}

      <GateActions
        unansweredCount={unanswered}
        disabledReason={malformed ? 'This ticket could not be read.' : null}
        busy={busy}
        onApprove={() => setGate('PASS')}
        onWaive={(reason) => setGate('WAIVED', reason)}
        onSendBack={sendBack}
      />
    </ForemanDialog>
  );
}
```

- [ ] **Step 4: Add the styles**

Append to `extension/src/styles/board.css`:

```css
.foreman-modal__head {
  display: flex;
  align-items: center;
  gap: var(--fm-gap-tight);
}

.foreman-modal__close {
  margin-left: auto;
  padding: 0 4px;
  font-family: var(--fm-font-data);
  font-size: 0.875rem;
  color: var(--nim-text-muted);
  background: transparent;
  border: none;
  cursor: pointer;
}

.foreman-modal__close:hover { color: var(--nim-text); }

.foreman-modal__title {
  margin: 0;
  font-family: var(--fm-font-display);
  font-size: 1.125rem;
  font-weight: 600;
  line-height: 1.25;
}

.foreman-modal__stage {
  margin: 0;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-text-faint);
}

/* Criteria scroll inside the modal so the gate footer is always reachable. */
.foreman-modal__body {
  display: flex;
  flex-direction: column;
  gap: var(--fm-gap-card);
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--fm-gap-tight) 0;
}

.foreman-modal__section-name {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--fm-gap-tight);
  margin: 0 0 var(--fm-gap-tight);
  padding-bottom: var(--fm-gap-hair);
  font-family: var(--fm-font-display);
  font-size: var(--fm-size-stage);
  font-weight: 600;
  letter-spacing: var(--fm-track-wide);
  text-transform: uppercase;
  border-bottom: var(--fm-rule);
}

.foreman-modal__count {
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  font-weight: 400;
  letter-spacing: 0;
  text-transform: none;
  color: var(--nim-text-faint);
  font-variant-numeric: tabular-nums;
}

.foreman-modal__list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.foreman-modal__prose {
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.45;
}

.foreman-modal__empty {
  margin: 0;
  font-size: 0.8125rem;
  font-style: italic;
  color: var(--nim-text-faint);
}

.foreman-modal__error {
  margin: 0;
  font-family: var(--fm-font-data);
  font-size: var(--fm-size-chip);
  color: var(--nim-error);
  overflow-wrap: anywhere;
  word-break: normal;
}

/* Mirrors the card rules at the top of this file: an unattended pass is legible
   as such wherever it appears. */
.foreman-modal__head[data-gate-by='auto'] .foreman-stamp {
  opacity: 0.6;
}

.foreman-modal__head[data-gate-by='auto'] .foreman-stamp::after {
  content: ' auto';
  font-size: 0.85em;
  letter-spacing: 0;
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm run test:run -- extension/src/board/TicketModal.test.tsx`
Expected: PASS, 9 tests.

- [ ] **Step 6: Commit**

```bash
git add extension/src/board/TicketModal.tsx extension/src/board/TicketModal.test.tsx extension/src/styles/board.css
git commit -m "feat: add the ticket modal"
```

---

### Task 6: Open the modal from the board

**Files:**
- Modify: `extension/src/board/BoardPanel.tsx:52` (the `onOpen={() => {}}` no-op) and the component body
- Test: `extension/src/board/BoardPanel.test.tsx` (append)

**Interfaces:**
- Consumes: `TicketModal` (Task 5).
- Produces: no new exports. `BoardPanel`'s prop signature is unchanged — `onRetry` doubles as the reload the modal triggers after a write.

- [ ] **Step 1: Write the failing test**

Append to `extension/src/board/BoardPanel.test.tsx`. Add `setForemanServices` to the imports at the top of the file:

```tsx
import { setForemanServices } from './foremanClient';
```

Then append these tests inside the existing `describe('BoardPanel', ...)` block:

```tsx
  it('opens the clicked ticket in a modal', async () => {
    setForemanServices({
      ai: { callBackendTool: async () => rec({ title: 'Add session export' }) },
    });
    render(<BoardPanel host={host} tickets={[rec()]} error={null} onRetry={() => {}} />);
    await userEvent.click(screen.getByTestId('ticket-FM-001'));
    expect(await screen.findByRole('dialog')).toHaveAccessibleName('Add session export');
    setForemanServices(null);
  });

  it('shows no modal until a ticket is clicked', () => {
    render(<BoardPanel host={host} tickets={[rec()]} error={null} onRetry={() => {}} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes the modal and returns focus to the card', async () => {
    setForemanServices({ ai: { callBackendTool: async () => rec() } });
    render(<BoardPanel host={host} tickets={[rec()]} error={null} onRetry={() => {}} />);
    const card = screen.getByTestId('ticket-FM-001');
    await userEvent.click(card);
    await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(card).toHaveFocus();
    setForemanServices(null);
  });
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:run -- extension/src/board/BoardPanel.test.tsx`
Expected: FAIL — `Unable to find role="dialog"`, because `onOpen` is still a no-op.

- [ ] **Step 3: Write the implementation**

In `extension/src/board/BoardPanel.tsx`, add to the imports:

```tsx
import { useState } from 'react';
import { TicketModal } from './TicketModal';
```

Add the open state as the first line of the component body, before the `return`:

```tsx
  // The board holds only which ticket is open. The ticket's own contents are
  // read from the store by the modal, so there is still no local copy anywhere.
  const [openId, setOpenId] = useState<string | null>(null);
```

Replace the no-op on line 52:

```tsx
              <StageColumn stage={stage} tickets={inStage} onOpen={setOpenId} />
```

And render the modal immediately after the closing `</div>` of `.foreman-board`, still inside `.foreman-root`:

```tsx
      {openId ? (
        <TicketModal
          id={openId}
          onClose={() => setOpenId(null)}
          /* onRetry is the board's reload; a gate decision has to be visible on
             the card as soon as it is recorded. */
          onChanged={onRetry}
        />
      ) : null}
```

- [ ] **Step 4: Run the whole suite to verify nothing regressed**

Run: `npm run test:run`
Expected: PASS — every test file, including the six original `BoardPanel` tests.

- [ ] **Step 5: Commit**

```bash
git add extension/src/board/BoardPanel.tsx extension/src/board/BoardPanel.test.tsx
git commit -m "feat: open the ticket modal from a card"
```

---

### Task 7: Intake

**Files:**
- Create: `extension/src/board/IntakeDialog.tsx`
- Test: `extension/src/board/IntakeDialog.test.tsx`
- Modify: `extension/src/board/Masthead.tsx`, `extension/src/board/BoardPanel.tsx`
- Modify: `extension/src/styles/board.css` (append form styles)

**Interfaces:**
- Consumes: `ForemanDialog` (Task 1); `createTicket` from `./foremanClient`.
- Produces:
  - `IntakeDialog({ onClose: () => void, onCreated: () => void })`, rendered with `testId="intake-dialog"`. Fields are labelled `Title` and `Details`; the submit button is `Create ticket`.
  - `Masthead` gains a required `onNewTicket: () => void` prop; the button is named `New ticket`.

- [ ] **Step 1: Write the failing test**

Create `extension/src/board/IntakeDialog.test.tsx`:

```tsx
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IntakeDialog } from './IntakeDialog';
import { setForemanServices } from './foremanClient';

beforeEach(() => setForemanServices(null));

function backend(impl: (name: string, args: Record<string, unknown>) => unknown) {
  const callBackendTool = vi.fn(async (name: string, args: Record<string, unknown>) => impl(name, args));
  setForemanServices({ ai: { callBackendTool } });
  return callBackendTool;
}

describe('IntakeDialog', () => {
  it('will not submit without a title', () => {
    backend(() => ({ id: 'FM-002' }));
    render(<IntakeDialog onClose={() => {}} onCreated={() => {}} />);
    expect(screen.getByRole('button', { name: 'Create ticket' })).toBeDisabled();
  });

  it('creates the ticket from the title and details', async () => {
    const call = backend(() => ({ id: 'FM-002' }));
    render(<IntakeDialog onClose={() => {}} onCreated={() => {}} />);
    await userEvent.type(screen.getByLabelText('Title'), 'Add session export');
    await userEvent.type(screen.getByLabelText('Details'), 'Export a session as markdown.');
    await userEvent.click(screen.getByRole('button', { name: 'Create ticket' }));
    expect(call).toHaveBeenCalledWith('foreman.create_ticket', {
      title: 'Add session export', summary: 'Export a session as markdown.',
    });
  });

  it('closes and reloads the board once the ticket exists', async () => {
    backend(() => ({ id: 'FM-002' }));
    const onClose = vi.fn();
    const onCreated = vi.fn();
    render(<IntakeDialog onClose={onClose} onCreated={onCreated} />);
    await userEvent.type(screen.getByLabelText('Title'), 'Add session export');
    await userEvent.click(screen.getByRole('button', { name: 'Create ticket' }));
    expect(onCreated).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps what you typed and names the store when the write fails', async () => {
    backend(() => { throw new Error('EACCES: permission denied'); });
    const onClose = vi.fn();
    render(<IntakeDialog onClose={onClose} onCreated={() => {}} />);
    await userEvent.type(screen.getByLabelText('Title'), 'Add session export');
    await userEvent.click(screen.getByRole('button', { name: 'Create ticket' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('.foreman/');
    expect(screen.getByLabelText('Title')).toHaveValue('Add session export');
    expect(onClose).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:run -- extension/src/board/IntakeDialog.test.tsx`
Expected: FAIL — `Failed to resolve import "./IntakeDialog"`.

- [ ] **Step 3: Write IntakeDialog**

Create `extension/src/board/IntakeDialog.tsx`:

```tsx
import { useState } from 'react';
import type { FormEvent } from 'react';
import { ForemanDialog } from './ForemanDialog';
import { createTicket } from './foremanClient';

const TITLE_ID = 'foreman-intake-title';

/**
 * Submitting work needs a title and details, because BA now runs on what you
 * provide with no confirmation step. This writes `ticket.md` only —
 * `requirements.md` stays absent until BA has actually run.
 */
export function IntakeDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const name = title.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    try {
      await createTicket(name, details.trim());
      onCreated();
      onClose();
    } catch (err) {
      // The dialog stays open with the text intact; retyping a request is the
      // one thing intake must never make you do.
      setError(`${(err as Error).message} — .foreman/`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ForemanDialog labelledBy={TITLE_ID} testId="intake-dialog" onClose={onClose}>
      <h2 className="foreman-modal__title" id={TITLE_ID}>New ticket</h2>

      <form className="foreman-form" onSubmit={submit}>
        <label className="foreman-form__label" htmlFor="foreman-intake-name">Title</label>
        <input
          id="foreman-intake-name"
          type="text"
          className="foreman-input"
          value={title}
          autoFocus
          disabled={busy}
          onChange={(e) => setTitle(e.target.value)}
        />

        <label className="foreman-form__label" htmlFor="foreman-intake-details">Details</label>
        <textarea
          id="foreman-intake-details"
          className="foreman-input foreman-form__area"
          rows={5}
          value={details}
          disabled={busy}
          onChange={(e) => setDetails(e.target.value)}
        />

        {error ? <p className="foreman-modal__error" role="alert">{error}</p> : null}

        <div className="foreman-gate-actions__row">
          <button
            type="submit"
            className="foreman-button"
            data-variant="primary"
            disabled={busy || title.trim() === ''}
          >
            Create ticket
          </button>
          <button type="button" className="foreman-button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </ForemanDialog>
  );
}
```

- [ ] **Step 4: Add the button to the masthead**

Replace `extension/src/board/Masthead.tsx` entirely:

```tsx
export function Masthead({
  workspaceName,
  open,
  blocked,
  onNewTicket,
}: {
  workspaceName: string;
  open: number;
  blocked: number;
  onNewTicket: () => void;
}) {
  return (
    <header className="foreman-masthead">
      <span className="foreman-masthead__mark">Foreman</span>
      <span className="foreman-masthead__project">{workspaceName}</span>
      <span className="foreman-masthead__tally">
        {open} open · {blocked} at a gate
      </span>
      <button type="button" className="foreman-button" onClick={onNewTicket}>
        New ticket
      </button>
    </header>
  );
}
```

- [ ] **Step 5: Wire it into the board**

In `extension/src/board/BoardPanel.tsx`, add the import:

```tsx
import { IntakeDialog } from './IntakeDialog';
```

Add the state beside `openId`:

```tsx
  const [intakeOpen, setIntakeOpen] = useState(false);
```

Pass the handler to the masthead:

```tsx
      <Masthead
        workspaceName={host.workspacePath.split('/').filter(Boolean).pop() ?? 'Project'}
        open={tickets.length}
        blocked={tickets.filter(isHeld).length}
        onNewTicket={() => setIntakeOpen(true)}
      />
```

And render it next to the ticket modal:

```tsx
      {intakeOpen ? (
        <IntakeDialog onClose={() => setIntakeOpen(false)} onCreated={onRetry} />
      ) : null}
```

- [ ] **Step 6: Add the styles**

Append to `extension/src/styles/board.css`:

```css
.foreman-form {
  display: flex;
  flex-direction: column;
  gap: var(--fm-gap-tight);
}

.foreman-form__label {
  font-family: var(--fm-font-display);
  font-size: var(--fm-size-stage);
  font-weight: 600;
  letter-spacing: var(--fm-track-wide);
  text-transform: uppercase;
  color: var(--nim-text-muted);
}

.foreman-form__area {
  flex: none;
  resize: vertical;
  font-family: var(--fm-font-body);
  line-height: 1.45;
}

/* The tally holds the right edge, so the action sits after it, not instead. */
.foreman-masthead .foreman-button {
  margin-left: var(--fm-gap-tight);
}

.foreman-masthead__tally {
  margin-left: auto;
}
```

- [ ] **Step 7: Run the whole suite**

Run: `npm run test:run`
Expected: PASS. `BoardPanel` renders `Masthead` itself, so the new required prop breaks no existing test.

- [ ] **Step 8: Commit**

```bash
git add extension/src/board/IntakeDialog.tsx extension/src/board/IntakeDialog.test.tsx extension/src/board/Masthead.tsx extension/src/board/BoardPanel.tsx extension/src/styles/board.css
git commit -m "feat: add intake so work can be put on the board"
```

---

### Task 8: Verify it live, then record it

**Files:**
- Modify: `STATUS.md`

**Interfaces:**
- Consumes: everything above.
- Produces: nothing importable. This task exists because two real bugs in Plan 2 were green in tests and only visible in the running app.

- [ ] **Step 1: Typecheck both projects**

```bash
npm run typecheck
cd extension && npm run typecheck && cd ..
```
Expected: no output from either.

- [ ] **Step 2: Build the extension**

```bash
nvm use 24
cd ~/Documents/GitHub/nimbalyst/packages/extensions/foreman && npm run build
```
Expected: two vite builds succeed (panel and backend).

- [ ] **Step 3: Launch the host**

REQUIRED SUB-SKILL: use the `running-foreman` project skill — it carries the four traps, including `ELECTRON_RUN_AS_NODE` and the single-instance lock.

```bash
cd ~/Documents/GitHub/nimbalyst/packages/electron
env -u ELECTRON_RUN_AS_NODE npx electron-vite dev
```

- [ ] **Step 4: Check each of these by looking at the running app**

Seed a held ticket first: a `.foreman/FM-001/` with `requirements.md` carrying `completeness: needs_input` and one question whose `answer` is `null`.

- [ ] Clicking a card opens the modal, and **Nimbalyst's gutter and title bar are still visible and clickable** beside the scrim. This is the constraint most likely to be silently wrong, and no test can see it.
- [ ] `Approve design` is disabled, with `1 question unanswered` beside it.
- [ ] Answering the question enables `Approve design` without a reload.
- [ ] `Waive…` refuses to commit until a reason is typed.
- [ ] Approving stamps the card `PASS` and moves it to Dev.
- [ ] An auto-advanced ticket's modal stamp is visibly lighter and reads `PASS auto`.
- [ ] A long criteria list scrolls inside the modal while the gate footer stays put.
- [ ] Escape closes the modal and focus returns to the card you opened.
- [ ] `New ticket` creates a ticket that appears at Intake.

- [ ] **Step 5: Screenshot the modal**

```bash
node .claude/skills/running-foreman/cdp.mjs open-board /tmp/foreman-modal.png
```

- [ ] **Step 6: Update STATUS.md**

Move Plan 3 to **complete** in the plan table. Replace the "Next: Plan 3, the ticket modal" section with **Next: Plan 4, the three roles**, and carry forward, verbatim, the security gap: nothing enforces the gate until Plan 4 ships both the role subagent allowlists and the `PreToolUse` deny-list. Add what was verified live under "Verified live, not just in tests". Correct the test count.

- [ ] **Step 7: Commit**

```bash
git add STATUS.md
git commit -m "docs: record Plan 3 complete and what was verified live"
```

---

## Deferred, deliberately

Carried from the spec and STATUS.md, out of scope here:

- **Artefact links and worktree info in the modal.** Explicitly deferred when the modal's scope was agreed.
- **Gate enforcement.** `WITHHELD_FROM_AGENTS` is still withheld by nothing. Plan 4 must deliver the role subagent allowlists *and* the `PreToolUse` deny-list covering those four tools plus `Edit`/`Write` on `.foreman/**`. Until then any session could approve its own gate.
- **Spawning the BA session on intake.** Intake writes the ticket; nothing runs. That belongs with session spawning in Plan 5.
- **Filesystem watching.** The board still reloads on mount and on demand. The modal now triggers a reload after every write, which covers the case this plan creates; an agent writing while the board sits idle still needs a manual Retry.
- **The host patch for launching into Foreman.** One line at `App.tsx:921`, independent of every plan, still not done.
