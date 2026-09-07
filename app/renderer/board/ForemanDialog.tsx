import { useCallback, useEffect, useRef } from 'react';
import type {
  ReactNode,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * The overlay shell for everything Foreman opens over the board.
 *
 * The scrim is absolutely positioned inside `.foreman-root`, never fixed to the
 * viewport: the masthead stays visible and usable behind it. That was the
 * extension-era no-reach-out rule and is still the correct reading — a ticket
 * belongs to Foreman's canvas, not to the window.
 */
export function ForemanDialog({
  labelledBy,
  testId,
  onClose,
  children,
  layout = 'sheet',
}: {
  labelledBy: string;
  testId: string;
  onClose: () => void;
  children: ReactNode;
  /** `order` (Plan 10): the work order, filling the board. `sheet`: a centred dialog. */
  layout?: 'sheet' | 'order';
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  // Focus moves in on open and returns to whatever opened it on close, so a
  // keyboard user is never dropped back at the top of the document.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => opener?.focus?.();
  }, []);

  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;

      const nodes = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;

      // The dialog itself is the wrap point, so Tab from it enters the content
      // and Shift+Tab from the first control leaves via the last.
      if (e.shiftKey && (active === first || active === dialogRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose]
  );

  return (
    <div
      className="foreman-scrim"
      data-layout={layout}
      data-testid={`${testId}-scrim`}
      onMouseDown={(e: ReactMouseEvent<HTMLDivElement>) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={layout === 'order' ? 'foreman-dialog foreman-dialog--order' : 'foreman-dialog'}
        data-testid={testId}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </div>
  );
}
