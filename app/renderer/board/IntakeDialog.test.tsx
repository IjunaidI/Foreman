import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IntakeDialog } from './IntakeDialog';
import { setForemanBridge } from './foremanClient';
import { fakeBridge } from './testBridge';

beforeEach(() => setForemanBridge(null));

function backend(impl: (name: string, args: Record<string, unknown>) => unknown) {
  const callBackendTool = vi.fn(async (name: string, args: Record<string, unknown>) => impl(name, args));
  setForemanBridge(fakeBridge(callBackendTool).bridge);
  return callBackendTool;
}

const BOX = 'What do you want built?';
const SEND = 'Send to the planner';

describe('IntakeDialog (one box, Plan 10)', () => {
  it('will not send an empty request', () => {
    backend(() => ({ id: 'FM-002' }));
    render(<IntakeDialog onClose={() => {}} onCreated={() => {}} />);
    expect(screen.getByRole('button', { name: SEND })).toBeDisabled();
  });

  it('creates the ticket from one box, titled by its first sentence', async () => {
    const call = backend(() => ({ id: 'FM-002' }));
    render(<IntakeDialog onClose={() => {}} onCreated={() => {}} />);
    await userEvent.type(screen.getByLabelText(BOX), 'Export a session as markdown. One file per session.');
    await userEvent.click(screen.getByRole('button', { name: SEND }));
    expect(call).toHaveBeenCalledWith('create_ticket', {
      title: 'Export a session as markdown', summary: 'Export a session as markdown. One file per session.',
    });
  });

  it('closes and reloads the board once the ticket exists', async () => {
    backend(() => ({ id: 'FM-002' }));
    const onClose = vi.fn();
    const onCreated = vi.fn();
    render(<IntakeDialog onClose={onClose} onCreated={onCreated} />);
    await userEvent.type(screen.getByLabelText(BOX), 'Add session export');
    await userEvent.click(screen.getByRole('button', { name: SEND }));
    expect(onCreated).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps what you typed and names the store when the write fails', async () => {
    backend(() => { throw new Error('EACCES: permission denied'); });
    const onClose = vi.fn();
    render(<IntakeDialog onClose={onClose} onCreated={() => {}} />);
    await userEvent.type(screen.getByLabelText(BOX), 'Add session export');
    await userEvent.click(screen.getByRole('button', { name: SEND }));
    expect(await screen.findByRole('alert')).toHaveTextContent('.foreman/');
    expect(screen.getByLabelText(BOX)).toHaveValue('Add session export');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('starts the planner on the ticket it just created', async () => {
    const call = backend((name) => (name === 'create_ticket' ? { id: 'FM-002' } : { started: true }));
    render(<IntakeDialog onClose={() => {}} onCreated={() => {}} />);
    await userEvent.type(screen.getByLabelText(BOX), 'Add session export');
    await userEvent.click(screen.getByRole('button', { name: SEND }));
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith('start_run', { role: 'ba', id: 'FM-002' }));
  });

  it('has no title field: the box is the whole intake (spec A14)', () => {
    backend(() => ({ id: 'FM-002' }));
    render(<IntakeDialog onClose={() => {}} onCreated={() => {}} />);
    expect(screen.queryByLabelText('Title')).toBeNull();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
  });
});
