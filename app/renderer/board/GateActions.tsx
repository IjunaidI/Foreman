import { useState } from 'react';
import type { FormEvent } from 'react';

type Prompt = 'waive' | 'send-back';

const PROMPT_LABEL: Record<Prompt, string> = {
  waive: 'Why skip the check?',
  'send-back': 'What should change?',
};

const PROMPT_COMMIT: Record<Prompt, string> = {
  waive: 'Skip the check',
  'send-back': 'Send it back',
};

/**
 * The plan check's controls. Two rules the audit trail depends on:
 *
 * - Approval is refused while any question is unanswered, and the note says so
 *   rather than the button greying out in silence.
 * - Both `Skip the check…` and `Send it back` collect a reason first. Skipping
 *   because a waived gate with no recorded reason is how an audit trail becomes
 *   worthless; sending back because `recallTicket` rejects a blank one outright.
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
   * The plan check is already behind this ticket. Approving or skipping it
   * again is meaningless, so only the send-back remains.
   */
  designPassed: boolean;
  /**
   * Whether `Send it back` is offered. Since the chat (Plan 12) a message
   * recalls a ticket at Building or Checking and reopens one at Planning, so
   * the button is for Ready only. Absent means offered.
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

  const note = designPassed ? 'The plan was approved' : (approveBlocked ?? 'Ready for your approval');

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
    <footer className="foreman-gate-actions" data-testid="plan-check">
      <div className="foreman-gate-actions__head">
        <span className="foreman-gate-actions__name">Plan check</span>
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
              Approve the plan
            </button>
          )}
          {canSendBack ? (
            <button
              type="button"
              className="foreman-button"
              disabled={busy || disabledReason !== null}
              onClick={() => setPrompt('send-back')}
            >
              Send it back
            </button>
          ) : null}
          {designPassed ? null : (
            <button
              type="button"
              className="foreman-button"
              disabled={busy || disabledReason !== null}
              onClick={() => setPrompt('waive')}
            >
              Skip the check…
            </button>
          )}
        </div>
      )}
    </footer>
  );
}
