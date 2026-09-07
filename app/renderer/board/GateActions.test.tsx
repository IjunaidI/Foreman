import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GateActions } from './GateActions';

const noop = async () => true;

function setup(over: Partial<Parameters<typeof GateActions>[0]> = {}) {
  const props = {
    unansweredCount: 0,
    designPassed: false,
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

describe('the plan check', () => {
  it('will not let you approve while a question is unanswered', () => {
    setup({ unansweredCount: 2 });
    expect(screen.getByRole('button', { name: 'Approve the plan' })).toBeDisabled();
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
    await userEvent.click(screen.getByRole('button', { name: 'Approve the plan' }));
    expect(onApprove).toHaveBeenCalled();
  });

  it('refuses to skip the check without a reason', async () => {
    const { onWaive } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Skip the check…' }));
    expect(screen.getByRole('button', { name: 'Skip the check' })).toBeDisabled();
    expect(onWaive).not.toHaveBeenCalled();
  });

  it('skips the check with the reason you gave', async () => {
    const { onWaive } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Skip the check…' }));
    await userEvent.type(screen.getByLabelText('Why skip the check?'), 'Shipping behind a flag.');
    await userEvent.click(screen.getByRole('button', { name: 'Skip the check' }));
    expect(onWaive).toHaveBeenCalledWith('Shipping behind a flag.');
  });

  it('asks what should change before sending a ticket back, because the store requires a reason', async () => {
    const { onSendBack } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Send it back' }));
    expect(screen.getByRole('button', { name: 'Send it back' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('What should change?'), 'Criteria are too thin.');
    await userEvent.click(screen.getByRole('button', { name: 'Send it back' }));
    expect(onSendBack).toHaveBeenCalledWith('Criteria are too thin.');
  });

  it('keeps the prompt open when the write is rejected', async () => {
    setup({ onWaive: vi.fn(async () => false) });
    await userEvent.click(screen.getByRole('button', { name: 'Skip the check…' }));
    await userEvent.type(screen.getByLabelText('Why skip the check?'), 'Because.');
    await userEvent.click(screen.getByRole('button', { name: 'Skip the check' }));
    expect(screen.getByLabelText('Why skip the check?')).toHaveValue('Because.');
  });

  it('cancels the prompt without writing anything', async () => {
    const { onWaive } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Skip the check…' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Approve the plan' })).toBeInTheDocument();
    expect(onWaive).not.toHaveBeenCalled();
  });

  it('disables every decision on a ticket that could not be read', () => {
    setup({ disabledReason: 'This ticket could not be read.' });
    expect(screen.getByRole('button', { name: 'Approve the plan' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Send it back' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Skip the check…' })).toBeDisabled();
    expect(screen.getByTestId('gate-note')).toHaveTextContent('This ticket could not be read.');
  });

  it('uses no word from before the face', () => {
    setup();
    expect(document.body.textContent).not.toMatch(/\b(BA|Design gate|Waive|design)\b/);
  });
});

describe('the plan check once the plan is behind the ticket', () => {
  it('offers only a send-back', () => {
    setup({ designPassed: true });
    expect(screen.queryByRole('button', { name: 'Approve the plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Skip the check…' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send it back' })).toBeInTheDocument();
  });

  it('says the plan was approved rather than offering to approve it again', () => {
    setup({ designPassed: true });
    expect(screen.getByTestId('gate-note')).toHaveTextContent('The plan was approved');
  });

  it('hides the send-back where a message is the way back (Plan 12)', () => {
    setup({ designPassed: true, canSendBack: false });
    expect(screen.queryByRole('button', { name: 'Send it back' })).toBeNull();
  });
});
