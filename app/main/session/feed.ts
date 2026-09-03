/**
 * The activity feed, in memory: a ring of the last FEED_LIMIT events per
 * ticket for the run in flight and for the run before it. Fed from the SDK
 * message stream by the runner; read by `get_run_log`. Nothing reads
 * `~/.claude` any more.
 */
import type { RoleId } from '../../shared/types';
import type { RunEvent, RunLog } from '../../shared/ipc';

export const FEED_LIMIT = 60;

interface RunFeed {
  role: RoleId;
  events: RunEvent[];
}

export class Feed {
  private current = new Map<string, RunFeed>();
  private last = new Map<string, RunFeed>();

  start(ticketId: string, role: RoleId): void {
    const prev = this.current.get(ticketId);
    if (prev) this.last.set(ticketId, prev);
    this.current.set(ticketId, { role, events: [] });
  }

  push(ticketId: string, ev: RunEvent): void {
    const run = this.current.get(ticketId);
    if (!run) return;
    run.events.push(ev);
    if (run.events.length > FEED_LIMIT) run.events.splice(0, run.events.length - FEED_LIMIT);
  }

  end(ticketId: string): void {
    const run = this.current.get(ticketId);
    if (!run) return;
    this.last.set(ticketId, run);
    this.current.delete(ticketId);
  }

  read(ticketId: string): RunLog {
    const run = this.current.get(ticketId);
    if (run) return { role: run.role, running: true, events: [...run.events] };
    const done = this.last.get(ticketId);
    if (done) return { role: done.role, running: false, events: [...done.events] };
    return { role: null, running: false, events: [] };
  }
}
