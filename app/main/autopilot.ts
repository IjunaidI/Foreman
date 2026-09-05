/**
 * The autopilot loop, in main, so it runs whether or not a window is open.
 *
 * What may start is decided by the pure `tick` in app/shared/autopilot.ts;
 * this module only decides *when* to ask: after a store write, after a run
 * settles, and on a slow backstop interval. One tick at a time; a request
 * during a tick queues exactly one more. On unless a person turned it off.
 */
import { tick, type Started, type RunOptions } from '../shared/autopilot';
import { nextShip } from '../shared/transitions';
import type { TicketRecord } from '../shared/ticketSchema';
import type { RoleId } from '../shared/types';
import type { ChangedEvent } from '../shared/ipc';

export const AUTOPILOT_INTERVAL_MS = 15_000;
export const AUTOPILOT_DEBOUNCE_MS = 250;

export interface AutopilotDeps {
  list(): Promise<TicketRecord[]>;
  start(role: RoleId, id: string, opts: RunOptions): Promise<boolean>;
  /**
   * Whether the project gives each ticket its own worktree (Plan 8b): a git
   * repository with a commit. Asked on every tick, because a project can be
   * initialised while the app runs. Absent means no.
   */
  isolated?(): Promise<boolean> | boolean;
  /** Auto-ship (Plan 9): whether it is on for this project, and how to ship. Absent means never. */
  autoShip?(): boolean;
  ship?(id: string): Promise<unknown>;
  read(): boolean;
  write(on: boolean): void;
  notify(e: ChangedEvent): void;
  log(line: string): void;
  intervalMs?: number;
  debounceMs?: number;
  timers?: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout };
}

export interface Autopilot {
  tick(): Promise<Started[]>;
  schedule(): void;
  isOn(): boolean;
  setOn(on: boolean): void;
  arm(): void;
  stop(): void;
}

export function createAutopilot(deps: AutopilotDeps): Autopilot {
  const intervalMs = deps.intervalMs ?? AUTOPILOT_INTERVAL_MS;
  const debounceMs = deps.debounceMs ?? AUTOPILOT_DEBOUNCE_MS;
  const timers = deps.timers ?? { setTimeout, clearTimeout };

  let ticking: Promise<Started[]> | null = null;
  let queued = false;
  let debounce: ReturnType<typeof setTimeout> | null = null;
  let interval: ReturnType<typeof setTimeout> | null = null;

  async function runTick(): Promise<Started[]> {
    if (!deps.read()) return [];
    let records: TicketRecord[];
    try {
      records = await deps.list();
    } catch (e) {
      deps.log(`autopilot: could not list tickets: ${(e as Error).message}`);
      return [];
    }
    let isolated = false;
    try {
      isolated = Boolean(await deps.isolated?.());
    } catch (e) {
      deps.log(`autopilot: could not tell whether the project is a repository: ${(e as Error).message}`);
    }
    const started = await tick(records, async (role, id, opts) => {
      try {
        return await deps.start(role, id, opts);
      } catch (e) {
        deps.log(`autopilot: ${role} on ${id} did not start: ${(e as Error).message}`);
        return false;
      }
    }, Date.now(), { isolated });
    for (const s of started) deps.log(`autopilot: started ${s.role} on ${s.id}`);
    // A fresh PASS ships itself when the person turned that on. Not awaited:
    // a ship can run QA's command for minutes, and the ticket's own `ship`
    // record plus the one-at-a-time rule in ship.ts keep a second tick from
    // starting another. Its end schedules the next tick.
    if (deps.autoShip?.() && deps.ship) {
      const startedIds = new Set(started.map((s) => s.id));
      const due = records.find((r) => !startedIds.has(r.ticket.id) && nextShip(r));
      if (due) {
        deps.log(`autopilot: shipping ${due.ticket.id}`);
        void deps.ship(due.ticket.id)
          .catch((e: Error) => deps.log(`autopilot: ship of ${due.ticket.id} failed: ${e.message}`))
          .finally(() => self.schedule());
      }
    }
    return started;
  }

  const self: Autopilot = {
    tick() {
      if (ticking) {
        queued = true;
        return ticking;
      }
      ticking = runTick().finally(() => {
        ticking = null;
        if (queued) {
          queued = false;
          void self.tick();
        }
      });
      return ticking;
    },
    schedule() {
      if (debounce) timers.clearTimeout(debounce);
      debounce = timers.setTimeout(() => {
        debounce = null;
        void self.tick();
      }, debounceMs);
    },
    isOn: () => deps.read(),
    setOn(on) {
      deps.write(on);
      deps.notify({ reason: 'autopilot' });
      if (on) void self.tick();
    },
    arm() {
      if (interval) return;
      const loop = () => {
        interval = timers.setTimeout(() => { void self.tick().finally(loop); }, intervalMs);
      };
      loop();
      void self.tick();
    },
    stop() {
      if (interval) timers.clearTimeout(interval);
      interval = null;
      if (debounce) timers.clearTimeout(debounce);
      debounce = null;
    },
  };
  return self;
}
