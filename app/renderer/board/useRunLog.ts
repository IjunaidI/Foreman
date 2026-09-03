import { useEffect, useState } from 'react';
import { getRunLog, type RunLog } from './foremanClient';

const LIVE_MS = 3000;

/**
 * The feed for one ticket. `wanted` is whether a run has ever been recorded
 * on the ticket — without one there is nothing to read and no call is made.
 * `live` polls while a session is on the ticket. A failed read keeps the
 * last log rather than blanking the section: the transcript can be
 * mid-write.
 */
export function useRunLog(id: string, live: boolean, wanted: boolean): RunLog | null {
  const [log, setLog] = useState<RunLog | null>(null);

  useEffect(() => {
    if (!wanted) {
      setLog(null);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const next = await getRunLog(id);
        if (!cancelled) setLog(next);
      } catch {
        /* keep the last log */
      }
      if (!cancelled && live) timer = setTimeout(() => { void load(); }, LIVE_MS);
    };
    void load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [id, live, wanted]);

  return log;
}
