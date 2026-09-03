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

describe('GateActions once the design gate is behind the ticket', () => {
  it('offers only a send-back', () => {
    setup({ designPassed: true });
    expect(screen.queryByRole('button', { name: 'Approve design' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Waive…' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send back to BA' })).toBeInTheDocument();
  });

  it('says the gate has passed rather than offering to approve it again', () => {
    setup({ designPassed: true });
    expect(screen.getByTestId('gate-note')).toHaveTextContent('Design gate passed');
  });
});
