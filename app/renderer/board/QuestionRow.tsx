import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Question } from '../../shared/ticketSchema';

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
