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
  designPassed,
  canSendBack = true,
  disabledReason,
  busy,
  onApprove,
  onWaive,
  onSendBack,
}: {
  unansweredCount: number;
  /**
   * The design gate is already behind this ticket. Approving or waiving it
   * again is meaningless, so only the send-back remains — it is the recourse
   * at every later stage too.
   */
  designPassed: boolean;
  /**
   * Whether `Send back to BA` is offered. Since the chat (Plan 12) a message
   * recalls a ticket at Dev or QA and reopens one at BA, so the button is
   * for Review only, where a message becomes a new request instead. Absent
   * means offered, as before.
   */
  canSendBack?: boolean;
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

  const note = designPassed ? 'Design gate passed' : (approveBlocked ?? 'Ready to approve');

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
          {note}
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
          {canSendBack ? (
            <button
              type="button"
              className="foreman-button"
              disabled={busy || disabledReason !== null}
              onClick={() => setPrompt('send-back')}
            >
              Send back to BA
            </button>
          ) : null}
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
      )}
    </footer>
  );
}
