import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QuestionRow } from './QuestionRow';
import { CriterionRow } from './CriterionRow';
import { criterionHash } from '../../main/store/hash';
import type { Question } from '../../shared/ticketSchema';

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
