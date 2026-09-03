import { useCallback, useEffect, useRef, useState } from 'react';
import { getAutopilot, setAutopilot, onChanged } from './foremanClient';

/**
 * The Auto toggle. The loop itself lives in main so it outlives the window;
 * this hook only mirrors the setting and lets the person flip it.
 */
export function useAutopilot(): { auto: boolean; setAuto: (on: boolean) => void } {
  const [auto, setAutoState] = useState(true);
  // A read that started before a local write must not overwrite it when it
  // lands; the write is the newer fact.
  const writes = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const read = () => {
      const seen = writes.current;
      getAutopilot()
        .then((on) => { if (!cancelled && writes.current === seen) setAutoState(on); })
        .catch(() => undefined);
    };
    read();
    const off = onChanged((e) => { if (e.reason === 'autopilot') read(); });
    return () => { cancelled = true; off(); };
  }, []);

  const setAuto = useCallback((on: boolean) => {
    writes.current += 1;
    setAutoState(on);
    void setAutopilot(on).catch(() => undefined);
  }, []);

  return { auto, setAuto };
}
