import { useCallback, useEffect, useRef, useState } from 'react';
import { getAutopilot, setAutopilot, getAutoShip, setAutoShip, onChanged } from './foremanClient';
import type { ChangedReason } from '../../shared/ipc';

/**
 * A boolean setting that lives in main, mirrored here and flipped from here.
 * The loop or the ship it governs runs in main so it outlives the window.
 */
function useMainToggle(
  read: () => Promise<boolean>,
  write: (on: boolean) => Promise<void>,
  reason: ChangedReason,
  initial: boolean
): [boolean, (on: boolean) => void] {
  const [on, setOnState] = useState(initial);
  // A read that started before a local write must not overwrite it when it
  // lands; the write is the newer fact.
  const writes = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      const seen = writes.current;
      read()
        .then((v) => { if (!cancelled && writes.current === seen) setOnState(v); })
        .catch(() => undefined);
    };
    refresh();
    const off = onChanged((e) => { if (e.reason === reason) refresh(); });
    return () => { cancelled = true; off(); };
  }, [read, write, reason]);

  const setOn = useCallback((v: boolean) => {
    writes.current += 1;
    setOnState(v);
    void write(v).catch(() => undefined);
  }, [write]);

  return [on, setOn];
}

/** The Auto toggle: whether roles chain on their own. On by default (A11). */
export function useAutopilot(): { auto: boolean; setAuto: (on: boolean) => void } {
  const [auto, setAuto] = useMainToggle(getAutopilot, setAutopilot, 'autopilot', true);
  return { auto, setAuto };
}

/** The Auto-ship toggle (Plan 9): whether a fresh PASS ships itself. Off by default, per project. */
export function useAutoShip(): { autoShip: boolean; setAutoShip: (on: boolean) => void } {
  const [autoShip, set] = useMainToggle(getAutoShip, setAutoShip, 'ship', false);
  return { autoShip, setAutoShip: set };
}
