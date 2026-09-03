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
    expect(call).toHaveBeenCalledWith('create_ticket', {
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
  it('starts BA on the ticket it just created', async () => {
    const call = backend((name) => (name === 'create_ticket' ? { id: 'FM-002' } : { started: true }));
    render(<IntakeDialog onClose={() => {}} onCreated={() => {}} />);
    await userEvent.type(screen.getByLabelText('Title'), 'Add session export');
    await userEvent.click(screen.getByRole('button', { name: 'Create ticket' }));
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith('start_run', { role: 'ba', id: 'FM-002' }));
  });
});
