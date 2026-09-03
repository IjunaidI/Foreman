import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ForemanDialog } from './ForemanDialog';

/** Mirrors the real tree: the dialog lives inside .foreman-root, opened by a card. */
function Harness({ onClose }: { onClose?: () => void } = {}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="foreman-root">
      <button type="button" onClick={() => setOpen(true)}>Open FM-001</button>
      {open ? (
        <ForemanDialog
          labelledBy="dialog-title"
          testId="ticket-modal"
          onClose={() => { setOpen(false); onClose?.(); }}
        >
          <h2 id="dialog-title">Add session export</h2>
          <button type="button">First</button>
          <button type="button">Last</button>
        </ForemanDialog>
      ) : null}
    </div>
  );
}

async function open() {
  await userEvent.click(screen.getByRole('button', { name: 'Open FM-001' }));
}

describe('ForemanDialog', () => {
  it('is a modal dialog labelled by the ticket title', async () => {
    render(<Harness />);
    await open();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName('Add session export');
  });

  it('scrims the board only, so the host gutter stays usable', async () => {
    render(<Harness />);
    await open();
    const scrim = screen.getByTestId('ticket-modal-scrim');
    expect(scrim.closest('.foreman-root')).not.toBeNull();
  });

  it('moves focus into the dialog on open', async () => {
    render(<Harness />);
    await open();
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('closes on Escape', async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await open();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('closes when the scrim is clicked but not when the dialog is', async () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    await open();
    await userEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByTestId('ticket-modal-scrim'));
    expect(onClose).toHaveBeenCalled();
  });

  it('returns focus to the card that opened it', async () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open FM-001' });
    await open();
    await userEvent.keyboard('{Escape}');
    expect(opener).toHaveFocus();
  });

  it('traps Tab inside the dialog', async () => {
    render(<Harness />);
    await open();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
  });
});
