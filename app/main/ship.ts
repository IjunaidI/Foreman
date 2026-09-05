/**
 * The ship (Plan 9): a Ready ticket onto the project's branch, pushed, with
 * its worktree gone; and the sync that keeps every other Ready ticket green
 * as the project's branch moves.
 *
 * Orchestration only. Git is `store/worktree.ts`; every write to ticket.md is
 * a named store function. One ship at a time, because each moves the branch
 * the next must see. Nothing here throws for a ship that cannot happen: it
 * answers with the reason, in words a person reads on the board.
 */
import { execFile } from 'node:child_process';
import type { TicketRecord, Shipped } from '../shared/ticketSchema';
import type { ChangedEvent } from '../shared/ipc';
import { shippable } from '../shared/transitions';
import {
  readTicket, listTickets,
  beginShip, endShip, markSyncConflict, markRecheck, markSynced, markShipped,
} from './store/ticketStore';
import {
  headOf, currentBranch, mergeBase, mergeInProgress, abortMerge, mergeInto, squashMerge, push, removeWorktree,
} from './store/worktree';

/** A recorded QA command this long is not a check; it matches the runner's time box. */
export const CHECK_TIME_BOX_MS = 10 * 60 * 1000;

export interface CheckResult {
  ok: boolean;
  /** The last lines of what it said, for the ticket's record. */
  output: string;
}

export interface ShipDeps {
  root: string;
  /** Run QA's recorded command in the worktree. Injectable for tests; the default is `sh -c` under the login shell's env. */
  check?(worktree: string, command: string): Promise<CheckResult>;
  env(): Promise<Record<string, string>>;
  notify(e: ChangedEvent): void;
  log(line: string): void;
}

export type ShipResult =
  | { shipped: true; commit: string | null; pushed: Shipped['pushed'] }
  | { shipped: false; reason: string };

export type SyncStatus =
  | { status: 'fresh' | 'synced' | 'none' }
  | { status: 'conflict'; files: string[] }
  | { status: 'recheck'; reason: string };

export interface Ships {
  ship(id: string): Promise<ShipResult>;
  /** Step 3 alone: merge the project's branch in and re-check. */
  sync(id: string): Promise<SyncStatus>;
  shipping(): string | null;
}

const tail = (s: string, lines = 20) => s.trim().split('\n').slice(-lines).join('\n');

/** The default check: the command as QA ran it, in the worktree, time-boxed. */
export function shellCheck(env: Record<string, string>): NonNullable<ShipDeps['check']> {
  return (worktree, command) => new Promise((resolve) => {
    execFile('/bin/sh', ['-c', command], {
      cwd: worktree, env, timeout: CHECK_TIME_BOX_MS, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8',
    }, (err, stdout, stderr) => {
      const output = tail(`${stdout}\n${stderr}`);
      if (!err) resolve({ ok: true, output });
      else resolve({ ok: false, output: output || err.message });
    });
  });
}

export function createShips(deps: ShipDeps): Ships {
  const { root } = deps;
  let current: string | null = null;

  async function check(worktree: string, command: string): Promise<CheckResult> {
    if (deps.check) return deps.check(worktree, command);
    return shellCheck(await deps.env())(worktree, command);
  }

  /**
   * Bring the ticket's branch up to the project's. Fresh means nothing to do;
   * synced means merged and the recorded command still passes; the other two
   * are hand-offs the store has already recorded, and the autopilot picks
   * them up from the ticket.
   */
  async function syncRecord(rec: TicketRecord): Promise<SyncStatus> {
    const t = rec.ticket;
    if (typeof t.worktree !== 'string' || typeof t.branch !== 'string') return { status: 'none' };
    const onto = await currentBranch(root);
    if (!onto) throw new Error('The project is not on a branch. Check one out, then try again.');
    const main = await headOf(root);
    if (!main) return { status: 'none' };

    // A merge a crashed session left half done is abandoned; the sync starts over.
    if (await mergeInProgress(t.worktree)) await abortMerge(t.worktree);

    if ((await mergeBase(root, onto, t.branch)) === main) return { status: 'fresh' };

    const merged = await mergeInto(t.worktree, onto);
    if ('conflict' in merged) {
      await markSyncConflict(root, t.id, { files: merged.conflict, main });
      deps.log(`[${t.id}] sync: ${onto} moved and the merge has conflicts in ${merged.conflict.join(', ')}`);
      return { status: 'conflict', files: merged.conflict };
    }

    const command = rec.testReport?.command?.trim();
    if (!command) {
      const reason = 'QA recorded no command to re-run.';
      await markRecheck(root, t.id, { main, reason });
      deps.log(`[${t.id}] sync: merged ${onto}; ${reason}`);
      return { status: 'recheck', reason };
    }
    const result = await check(t.worktree, command);
    if (!result.ok) {
      const reason = `After merging ${onto}, \`${command}\` failed:\n${result.output}`;
      await markRecheck(root, t.id, { main, reason });
      deps.log(`[${t.id}] sync: merged ${onto}; the recorded command failed`);
      return { status: 'recheck', reason };
    }
    await markSynced(root, t.id, { main });
    deps.log(`[${t.id}] sync: merged ${onto}; \`${command}\` still passes`);
    return { status: 'synced' };
  }

  async function resyncOthers(except: string): Promise<void> {
    const records = await listTickets(root);
    for (const rec of records) {
      const t = rec.ticket;
      if (t.id === except || t.stage !== 'review' || t.ship || t.run || typeof t.branch !== 'string') continue;
      try {
        const s = await syncRecord(rec);
        if (s.status !== 'fresh') deps.notify({ reason: 'ship', id: t.id });
      } catch (e) {
        deps.log(`[${t.id}] sync failed: ${(e as Error).message}`);
      }
    }
  }

  return {
    shipping: () => current,

    async sync(id) {
      return syncRecord(await readTicket(root, id));
    },

    async ship(id) {
      if (current) return { shipped: false, reason: `${current} is shipping. One at a time.` };
      const rec = await readTicket(root, id);
      const can = shippable(rec);
      if (!can.ok) return { shipped: false, reason: can.reason };
      const t = rec.ticket;
      current = id;
      try {
        // Not a repository: the work was done in the project itself. Nothing to merge.
        if (typeof t.worktree !== 'string' || typeof t.branch !== 'string') {
          await markShipped(root, id, { at: new Date().toISOString(), commit: null, onto: null, pushed: 'no-git' });
          deps.notify({ reason: 'ship', id });
          deps.log(`[${id}] shipped: the project is not a git repository, the work is already in place`);
          return { shipped: true, commit: null, pushed: 'no-git' };
        }

        await beginShip(root, id);
        deps.notify({ reason: 'ship', id });
        let result: ShipResult;
        try {
          const synced = await syncRecord(rec);
          if (synced.status === 'conflict') {
            result = { shipped: false, reason: `Main moved and the merge has conflicts in ${synced.files.join(', ')}. Engineer will resolve them; ship again after QA passes.` };
          } else if (synced.status === 'recheck') {
            result = { shipped: false, reason: 'Main moved and the ticket needs a re-check. QA will run again; ship after it passes.' };
          } else {
            const onto = (await currentBranch(root))!;
            const commit = await squashMerge(root, t.branch, `${id}: ${t.title}`);
            const pushed = await push(root);
            await removeWorktree(root, t.worktree, t.branch);
            const shipped: Shipped = {
              at: new Date().toISOString(),
              commit,
              onto,
              pushed: pushed === 'pushed' ? 'pushed' : pushed === 'no-remote' ? 'no-remote' : 'failed',
              ...(typeof pushed === 'object' ? { push_error: pushed.error } : {}),
            };
            await markShipped(root, id, shipped);
            deps.log(`[${id}] shipped onto ${onto}${commit ? ` as ${commit.slice(0, 7)}` : ' (nothing new)'}; ${shipped.pushed}${shipped.push_error ? `: ${shipped.push_error}` : ''}`);
            result = { shipped: true, commit, pushed: shipped.pushed };
          }
        } catch (e) {
          result = { shipped: false, reason: (e as Error).message };
          deps.log(`[${id}] ship failed: ${(e as Error).message}`);
        } finally {
          await endShip(root, id).catch((e: Error) => deps.log(`[${id}] endShip failed: ${e.message}`));
          deps.notify({ reason: 'ship', id });
        }
        if (result.shipped) await resyncOthers(id);
        return result;
      } finally {
        current = null;
      }
    },
  };
}
