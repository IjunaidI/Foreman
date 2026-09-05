/**
 * Runs: one role on one ticket, bracketed by the store's bookkeeping.
 *
 * `prepare_run` is recorded before the session starts and `finish_run` after
 * it ends however it ends, through the same tool table the board uses, so the
 * store's `ticket.run` is the one truth about what is in flight. One run per
 * role and ticket: a second request while one is in flight is refused with a
 * reason the board can show. Main pushes `run_started` and `run_settled` so
 * the board never waits on its poll.
 */
import type { RoleId } from '../shared/types';
import type { ChangedEvent, StartRunArgs, StartRunResult } from '../shared/ipc';
import type { ToolTable } from './tools';
import type { RunPlace } from './store/ticketStore';
import type { RunRequest, RunOutcome } from './session/runner';
import type { Feed } from './session/feed';
import { ROLES } from './session/roles';

export interface RunsDeps {
  tools: ToolTable;
  runner(req: RunRequest): Promise<RunOutcome>;
  feed: Feed;
  notify(e: ChangedEvent): void;
  log(line: string): void;
}

export type SettledListener = (id: string, role: RoleId, outcome: RunOutcome) => void;

export interface Runs {
  start(a: StartRunArgs): Promise<StartRunResult>;
  /**
   * Close any run the store still shows in flight. A fresh process has
   * nothing in flight, so every such record was left by a process that died
   * mid-run; without this the ticket waits out STALE_RUN_MS before anything
   * restarts. Returns the ids it closed.
   */
  reapOrphans(): Promise<string[]>;
  runningFor(id: string): RoleId | null;
  anyRunning(): boolean;
  onSettled(cb: SettledListener): () => void;
  /** Resolves when nothing is in flight. */
  idle(): Promise<void>;
}

const key = (role: RoleId, id: string) => `${role}:${id}`;

export function createRuns(deps: RunsDeps): Runs {
  const inFlight = new Map<string, Promise<void>>();
  const listeners = new Set<SettledListener>();

  async function execute(role: RoleId, id: string, place: RunPlace, a: StartRunArgs): Promise<void> {
    let outcome: RunOutcome = { status: 'error', error: 'The run never started.' };
    deps.feed.start(id, role);
    try {
      outcome = await deps.runner({
        role, ticketId: id, cwd: place.cwd,
        ...(place.worktree ? { worktree: place.worktree } : {}),
        attempt: a.attempt, limit: a.limit,
        ...(a.task ? { task: a.task, files: a.files } : {}),
      });
    } catch (e) {
      outcome = { status: 'error', error: (e as Error).message };
    } finally {
      deps.feed.end(id);
      // Closing the record must not mask the run's own outcome.
      await deps.tools.finish_run({ id, ...(outcome.sessionId ? { session_id: outcome.sessionId } : {}) })
        .catch((e: Error) => deps.log(`[${id}] finish_run failed: ${e.message}`));
      inFlight.delete(key(role, id));
      deps.notify({ reason: 'run_settled', id });
      for (const cb of listeners) {
        try { cb(id, role, outcome); } catch (e) { deps.log(`[${id}] settled listener threw: ${(e as Error).message}`); }
      }
    }
  }

  return {
    async start(a) {
      const { role, id } = a;
      if (!ROLES[role]) return { started: false, reason: `Unknown role: ${String(role)}` };
      const k = key(role, id);
      if (inFlight.has(k)) return { started: false, reason: `${ROLES[role].label} is already running on ${id}.` };
      // Reserve first: a second request that arrives while prepare_run is
      // still writing must see the run as taken.
      let release!: () => void;
      inFlight.set(k, new Promise<void>((r) => { release = r; }));
      let place: RunPlace;
      try {
        place = await deps.tools.prepare_run({ id, role });
      } catch (e) {
        inFlight.delete(k);
        release();
        return { started: false, reason: (e as Error).message };
      }
      deps.notify({ reason: 'run_started', id });
      const done = execute(role, id, place, a).finally(release);
      inFlight.set(k, done);
      return { started: true };
    },
    async reapOrphans() {
      const { tickets } = await deps.tools.list_tickets() as { tickets: Array<{ ticket: { id: string; run?: { role: RoleId } } }> };
      const closed: string[] = [];
      for (const rec of tickets) {
        if (!rec.ticket.run || inFlight.has(key(rec.ticket.run.role, rec.ticket.id))) continue;
        await deps.tools.finish_run({ id: rec.ticket.id, orphaned: true }).catch((e: Error) => deps.log(`[${rec.ticket.id}] reap failed: ${e.message}`));
        deps.log(`[${rec.ticket.id}] closed a ${rec.ticket.run.role} run left open by an earlier process`);
        closed.push(rec.ticket.id);
      }
      if (closed.length) deps.notify({ reason: 'store' });
      return closed;
    },
    runningFor(id) {
      for (const k of inFlight.keys()) {
        const [role, tid] = k.split(':') as [RoleId, string];
        if (tid === id) return role;
      }
      return null;
    },
    anyRunning: () => inFlight.size > 0,
    onSettled(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    async idle() {
      while (inFlight.size > 0) await Promise.all([...inFlight.values()]);
    },
  };
}
