// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { mkdtemp, rm, realpath } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRuns } from './runs';
import { stalled } from '../shared/transitions';
import { createTools } from './tools';
import { Feed } from './session/feed';
import type { RunOutcome, RunRequest } from './session/runner';

async function harness(runner?: (req: RunRequest) => Promise<RunOutcome>) {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'foreman-runs-')));
  const tools = createTools(root);
  const { id } = await tools.create_ticket({ title: 'Add export', summary: '' });
  const feed = new Feed();
  const notify = vi.fn();
  const log = vi.fn();
  const gate = { release: () => {} };
  const defaultRunner = vi.fn(async (_req: RunRequest): Promise<RunOutcome> => {
    await new Promise<void>((r) => { gate.release = r; });
    return { status: 'success', sessionId: 'sess-7' };
  });
  const runs = createRuns({ tools, runner: runner ?? defaultRunner, feed, notify, log });
  const cleanup = () => rm(root, { recursive: true, force: true });
  return { root, tools, id, feed, notify, log, runs, gate, runner: defaultRunner, cleanup };
}

describe('runs', () => {
  it('records prepare_run before the runner and finish_run with the session id after', async () => {
    const h = await harness();
    try {
      const r = await h.runs.start({ role: 'engineer', id: h.id });
      expect(r).toEqual({ started: true });
      await vi.waitFor(() => expect(h.runner).toHaveBeenCalledTimes(1));
      expect((await h.tools.get_ticket({ id: h.id })).ticket.run?.role).toBe('engineer');
      expect(h.runner.mock.calls[0][0]).toMatchObject({ role: 'engineer', ticketId: h.id, cwd: h.root });
      h.gate.release();
      await h.runs.idle();
      const rec = await h.tools.get_ticket({ id: h.id });
      expect(rec.ticket.run).toBeUndefined();
      expect(rec.ticket.runs?.[0].session_id).toBe('sess-7');
    } finally { await h.cleanup(); }
  });

  it('refuses a second start for the same role and ticket, with a reason', async () => {
    const h = await harness();
    try {
      await h.runs.start({ role: 'engineer', id: h.id });
      expect(await h.runs.start({ role: 'engineer', id: h.id }))
        .toEqual({ started: false, reason: `Engineer is already running on ${h.id}.` });
      expect(h.runs.runningFor(h.id)).toBe('engineer');
      expect(h.runs.anyRunning()).toBe(true);
      h.gate.release();
      await h.runs.idle();
      expect(h.runs.runningFor(h.id)).toBeNull();
      expect(h.runs.anyRunning()).toBe(false);
    } finally { await h.cleanup(); }
  });

  it('closes the run and still settles when the runner rejects', async () => {
    const h = await harness(async () => { throw new Error('spawn failed'); });
    try {
      const settled = vi.fn();
      h.runs.onSettled(settled);
      await h.runs.start({ role: 'ba', id: h.id });
      await h.runs.idle();
      expect((await h.tools.get_ticket({ id: h.id })).ticket.run).toBeUndefined();
      expect(settled).toHaveBeenCalledWith(h.id, 'ba', expect.objectContaining({ status: 'error', error: 'spawn failed' }));
    } finally { await h.cleanup(); }
  });

  it('pushes run_started then run_settled, and the feed reports running in between', async () => {
    const h = await harness();
    try {
      await h.runs.start({ role: 'qa', id: h.id });
      expect(h.notify).toHaveBeenCalledWith({ reason: 'run_started', id: h.id });
      await vi.waitFor(() => expect(h.feed.read(h.id).running).toBe(true));
      h.gate.release();
      await h.runs.idle();
      expect(h.feed.read(h.id).running).toBe(false);
      expect(h.notify).toHaveBeenLastCalledWith({ reason: 'run_settled', id: h.id });
    } finally { await h.cleanup(); }
  });

  it('refuses when prepare_run fails, without reserving the slot', async () => {
    const h = await harness();
    try {
      expect(await h.runs.start({ role: 'ba', id: 'FM-999' })).toMatchObject({ started: false, reason: expect.stringMatching(/ENOENT|no such/i) });
      expect(h.runs.anyRunning()).toBe(false);
    } finally { await h.cleanup(); }
  });

  it('passes the retry position to the runner', async () => {
    const h = await harness();
    try {
      await h.runs.start({ role: 'engineer', id: h.id, attempt: 1, limit: 3 });
      await vi.waitFor(() => expect(h.runner).toHaveBeenCalledTimes(1));
      expect(h.runner.mock.calls[0][0]).toMatchObject({ attempt: 1, limit: 3 });
      h.gate.release();
      await h.runs.idle();
    } finally { await h.cleanup(); }
  });

  it('hands the runner the worktree when the project is a repository (Plan 8b)', async () => {
    const h = await harness();
    try {
      const git = (args: string[]) => execFile('git', ['-C', h.root, ...args]);
      await new Promise<void>((res, rej) => git(['init', '-q']).on('exit', (c) => (c ? rej(new Error('init')) : res())));
      await new Promise<void>((res, rej) => git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init']).on('exit', (c) => (c ? rej(new Error('commit')) : res())));
      await h.runs.start({ role: 'engineer', id: h.id });
      await vi.waitFor(() => expect(h.runner).toHaveBeenCalledTimes(1));
      const req = h.runner.mock.calls[0][0];
      const wt = path.join(path.dirname(h.root), '.foreman-worktrees', path.basename(h.root), h.id);
      expect(req).toMatchObject({ cwd: wt, worktree: wt });
      h.gate.release();
      await h.runs.idle();
    } finally { await h.cleanup(); await rm(path.join(path.dirname(h.root), '.foreman-worktrees', path.basename(h.root)), { recursive: true, force: true }); }
  });

  it('reaps a run left open by an earlier process, but never one it owns', async () => {
    const h = await harness();
    try {
      await h.tools.prepare_run({ id: h.id, role: 'qa' });           // an orphan from a dead process
      const { id: other } = await h.tools.create_ticket({ title: 'Other', summary: '' });
      await h.runs.start({ role: 'engineer', id: other });          // ours, in flight
      expect(await h.runs.reapOrphans()).toEqual([h.id]);
      const reaped = await h.tools.get_ticket({ id: h.id });
      expect(reaped.ticket.run).toBeUndefined();
      // A reaped run died; it must not count as a role that ended with no evidence.
      expect(stalled(reaped)).toBe(false);
      expect((await h.tools.get_ticket({ id: other })).ticket.run?.role).toBe('engineer');
      h.gate.release();
      await h.runs.idle();
    } finally { await h.cleanup(); }
  });
});

describe('runs and a sync conflict (Plan 9)', () => {
  it('passes the resolve task and its files to the runner', async () => {
    const h = await harness();
    try {
      await h.runs.start({ role: 'engineer', id: h.id, task: 'resolve', files: ['a.js'] });
      await vi.waitFor(() => expect(h.runner).toHaveBeenCalledTimes(1));
      expect(h.runner.mock.calls[0][0]).toMatchObject({ task: 'resolve', files: ['a.js'] });
      h.gate.release();
      await h.runs.idle();
    } finally { await h.cleanup(); }
  });

  it('interrupts a run in flight and resolves once it has settled (Plan 12)', async () => {
    const h = await harness(async (req) => {
      await new Promise<void>((r) => req.signal!.addEventListener('abort', () => r(), { once: true }));
      return { status: 'interrupted', error: 'Interrupted: the person wrote on the ticket.' };
    });
    try {
      const settled = vi.fn();
      h.runs.onSettled(settled);
      await h.runs.start({ role: 'ba', id: h.id });
      expect(h.runs.runningFor(h.id)).toBe('ba');
      await h.runs.interrupt('ba', h.id);
      expect(h.runs.runningFor(h.id)).toBeNull();
      expect(settled).toHaveBeenCalledWith(h.id, 'ba', expect.objectContaining({ status: 'interrupted' }));
      expect((await h.tools.get_ticket({ id: h.id })).ticket.run).toBeUndefined();
      expect(h.log).toHaveBeenCalledWith(expect.stringMatching(/interrupting BA/));
    } finally { await h.cleanup(); }
  });

  it('resolves at once when nothing is in flight, and never touches another role', async () => {
    const h = await harness();
    try {
      await h.runs.interrupt('ba', h.id);
      await h.runs.start({ role: 'engineer', id: h.id });
      await h.runs.interrupt('ba', h.id);
      expect(h.runs.runningFor(h.id)).toBe('engineer');
      h.gate.release();
      await h.runs.idle();
    } finally { await h.cleanup(); }
  });

  it('passes the reply task to the runner', async () => {
    const h = await harness();
    try {
      await h.runs.start({ role: 'ba', id: h.id, task: 'reply' });
      await vi.waitFor(() => expect(h.runner).toHaveBeenCalledTimes(1));
      expect(h.runner.mock.calls[0][0]).toMatchObject({ role: 'ba', task: 'reply' });
      h.gate.release();
      await h.runs.idle();
    } finally { await h.cleanup(); }
  });
});
