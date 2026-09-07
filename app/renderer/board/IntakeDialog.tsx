import { useState } from 'react';
import type { FormEvent } from 'react';
import { ForemanDialog } from './ForemanDialog';
import { createTicket } from './foremanClient';
import { startBA } from './agentSession';
import { titleFrom } from './requestTitle';

const TITLE_ID = 'foreman-intake-title';

/**
 * Intake is one box (spec A14, Plan 10). The title is the first sentence:
 * a person asked to name the thing before describing it names it badly.
 * This writes `ticket.md` (and the chat's first message) only; the planner
 * runs on what you wrote, with no confirmation step (A10).
 */
export function IntakeDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const request = text.trim();
    if (!request) return;
    setBusy(true);
    setError(null);
    try {
      const newId = await createTicket(titleFrom(request), request);
      // Not awaited: the dialog closes now, and the card says whether the planner started.
      void startBA(newId).catch(() => undefined);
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
      <h2 className="foreman-modal__title" id={TITLE_ID}>New request</h2>

      <form className="foreman-form" onSubmit={submit}>
        <textarea
          id="foreman-intake-request"
          aria-label="What do you want built?"
          className="foreman-input foreman-form__area"
          rows={6}
          value={text}
          autoFocus
          disabled={busy}
          placeholder="Describe it the way you would to a colleague."
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit(e);
          }}
        />

        {error ? <p className="foreman-modal__error" role="alert">{error}</p> : null}

        <div className="foreman-gate-actions__row">
          <button
            type="submit"
            className="foreman-button"
            data-variant="primary"
            disabled={busy || text.trim() === ''}
          >
            Send to the planner
          </button>
          <button type="button" className="foreman-button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </ForemanDialog>
  );
}
