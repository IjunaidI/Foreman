import { useState } from 'react';
import type { FormEvent } from 'react';
import { ForemanDialog } from './ForemanDialog';
import { createTicket } from './foremanClient';
import { startBA } from './agentSession';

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
      const newId = await createTicket(name, details.trim());
      // A10: you submit a task with details, and BA runs. Not awaited — a BA run
      // takes minutes and `sendPrompt` only resolves when the session finishes.
      startBA(newId, (message) => setError(`BA did not start: ${message}`), { onSettled: onCreated });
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
