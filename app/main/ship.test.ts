// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, rm, writeFile, readFile, access, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createShips, shellCheck, type Ships, type CheckResult } from './ship';
import type { ChangedEvent } from '../shared/ipc';

// Real repositories, many git spawns per case: the default 5 s is not enough under a full run.
vi.setConfig({ testTimeout: 60_000 });
import {
  createTicket, writeRequirements, prepareRun, finishRun, writeImplNotes, writeTestReport, readTicket,
} from './store/ticketStore';

const exec = promisify(execFile);
const git = async (cwd: string, args: string[]) =>
  (await exec('git', ['-C', cwd, ...args], { encoding: 'utf8' })).stdout.trim();
const exists = (p: string) => access(p).then(() => true, () => false);

let parent: string;
let root: string;
let log: Mock<(line: string) => void>;
let notify: Mock<(e: ChangedEvent) => void>;
let check: Mock<(worktree: string, command: string) => Promise<CheckResult>>;
let ships: Ships;

beforeEach(async () => {
  parent = await realpath(await mkdtemp(path.join(tmpdir(), 'foreman-ship-')));
  root = path.join(parent, 'app');
  await mkdir(root);
  log = vi.fn();
  notify = vi.fn();
  check = vi.fn(async () => ({ ok: true, output: '' }));
  ships = createShips({ root, check, env: async () => ({}), notify, log });
});
afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

async function initRepo(): Promise<string> {
  await git(root, ['init', '-q', '-b', 'main']);
  await writeFile(path.join(root, 'README.md'), '# app\n');
  await git(root, ['add', '-A']);
  await git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init']);
  return git(root, ['rev-parse', 'HEAD']);
}

async function moveMain(file = 'README.md', text = '# app\nmain moved\n'): Promise<string> {
  await writeFile(path.join(root, file), text);
  await git(root, ['add', '-A']);
  await git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'main moved']);
  return git(root, ['rev-parse', 'HEAD']);
}

/** A ticket through Engineer and QA to Review, with one file of its own. */
async function toReview(file: string, opts: { command?: string; content?: string } = {}): Promise<string> {
  const id = await createTicket(root, { title: `Add ${file}`, summary: '' });
  await writeRequirements(root, id, {
    completeness: 'complete', questions: [], assumptions: [],
    criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }],
  });
  const { worktree } = await prepareRun(root, id, 'engineer');
  await writeFile(path.join(worktree!, file), opts.content ?? `${file}\n`);
  await writeImplNotes(root, id, { covers: ['AC-1'] });
  await finishRun(root, id, 's1');
  await prepareRun(root, id, 'qa');
  await writeTestReport(root, id, {
    verdict: 'PASS', results: [{ id: 'AC-1', status: 'verified', evidence: 'read it' }],
    ...('command' in opts ? { command: opts.command } : { command: 'npm test' }),
  });
  await finishRun(root, id, 's2');
  return id;
}

describe('ship', () => {
  it('lands the ticket on main as one squash commit, removes the worktree and branch, and records it', async () => {
    const head = await initRepo();
    const id = await toReview('a.txt');
    const { worktree } = (await readTicket(root, id)).ticket;

    const r = await ships.ship(id);
    expect(r).toMatchObject({ shipped: true, pushed: 'no-remote' });
    expect(await git(root, ['log', '--format=%s', `${head}..main`])).toBe(`${id}: Add a.txt`);
    expect(await readFile(path.join(root, 'a.txt'), 'utf8')).toBe('a.txt\n');
    expect(await exists(worktree!)).toBe(false);
    expect(await git(root, ['branch', '--list', `foreman/${id}`])).toBe('');

    const { ticket } = await readTicket(root, id);
    expect(ticket.stage).toBe('shipped');
    expect(ticket.shipped).toMatchObject({ commit: (r as { commit: string }).commit, onto: 'main', pushed: 'no-remote' });
    expect(ticket.ship).toBeUndefined();
    expect(ticket.worktree).toBeUndefined();
    expect(check).not.toHaveBeenCalled(); // main had not moved: nothing to re-check
    expect(notify).toHaveBeenCalledWith({ reason: 'ship', id });
  });

  it('pushes when there is a remote', async () => {
    await initRepo();
    const remote = path.join(parent, 'remote.git');
    await git(parent, ['init', '-q', '--bare', remote]);
    await git(root, ['remote', 'add', 'origin', remote]);
    const id = await toReview('a.txt');
    expect(await ships.ship(id)).toMatchObject({ shipped: true, pushed: 'pushed' });
    expect(await git(remote, ['rev-parse', 'main'])).toBe(await git(root, ['rev-parse', 'main']));
  });

  it('ships a project that is not a repository with no commit and no refusal', async () => {
    const id = await createTicket(root, { title: 'Plain', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', questions: [], assumptions: [], criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }] });
    await writeImplNotes(root, id, { covers: ['AC-1'] });
    await writeTestReport(root, id, { verdict: 'PASS', results: [{ id: 'AC-1', status: 'verified', evidence: 'e' }] });
    expect(await ships.ship(id)).toEqual({ shipped: true, commit: null, pushed: 'no-git' });
    expect((await readTicket(root, id)).ticket.stage).toBe('shipped');
  });

  it('refuses with the reason when the ticket is not ready, and never touches git', async () => {
    await initRepo();
    const id = await createTicket(root, { title: 'Early', summary: '' });
    expect(await ships.ship(id)).toEqual({ shipped: false, reason: 'Not at Review yet.' });
    expect(await ships.ship('FM-999').catch((e: Error) => e.message)).toMatch(/ENOENT/);
  });

  it('syncs first when main moved, re-runs the recorded command, and ships when it passes', async () => {
    await initRepo();
    const id = await toReview('a.txt');
    const moved = await moveMain();
    const r = await ships.ship(id);
    expect(r).toMatchObject({ shipped: true });
    expect(check).toHaveBeenCalledWith(expect.stringContaining(id), 'npm test');
    // The squash carries the ticket's file on top of the moved main.
    expect(await readFile(path.join(root, 'README.md'), 'utf8')).toBe('# app\nmain moved\n');
    expect(await readFile(path.join(root, 'a.txt'), 'utf8')).toBe('a.txt\n');
    expect(await git(root, ['rev-list', '--count', `${moved}..main`])).toBe('1');
  });

  it('hands off to QA when the recorded command fails after the merge, and does not ship', async () => {
    await initRepo();
    const id = await toReview('a.txt');
    await moveMain();
    check.mockResolvedValueOnce({ ok: false, output: '1 failing' });
    const r = await ships.ship(id);
    expect(r).toMatchObject({ shipped: false, reason: expect.stringContaining('re-check') });
    const { ticket } = await readTicket(root, id);
    expect(ticket.recheck).toMatchObject({ reason: expect.stringContaining('1 failing') });
    expect(ticket.ship).toBeUndefined();
    expect(ticket.stage).toBe('review');
    expect(await exists(ticket.worktree!)).toBe(true);
  });

  it('hands off to QA when QA recorded no command', async () => {
    await initRepo();
    const id = await toReview('a.txt', { command: undefined });
    await moveMain();
    expect(await ships.ship(id)).toMatchObject({ shipped: false });
    expect((await readTicket(root, id)).ticket.recheck?.reason).toContain('no command');
    expect(check).not.toHaveBeenCalled();
  });

  it('hands off to Engineer on a conflict, leaving the merge in progress in the worktree', async () => {
    await initRepo();
    const id = await toReview('README.md', { content: '# app\nticket side\n' });
    await moveMain('README.md', '# app\nmain side\n');
    const r = await ships.ship(id);
    expect(r).toMatchObject({ shipped: false, reason: expect.stringContaining('README.md') });
    const { ticket } = await readTicket(root, id);
    expect(ticket.sync).toMatchObject({ files: ['README.md'] });
    expect(ticket.ship).toBeUndefined();
    expect(await readFile(path.join(ticket.worktree!, 'README.md'), 'utf8')).toContain('<<<<<<<');
    expect(await git(root, ['status', '--porcelain', '--', 'README.md'])).toBe('');
  });

  it('refuses when the person has staged changes, and leaves everything as it was', async () => {
    await initRepo();
    const id = await toReview('a.txt');
    await writeFile(path.join(root, 'mine.txt'), 'mine\n');
    await git(root, ['add', 'mine.txt']);
    expect(await ships.ship(id)).toMatchObject({ shipped: false, reason: expect.stringContaining('staged') });
    const { ticket } = await readTicket(root, id);
    expect(ticket.stage).toBe('review');
    expect(ticket.ship).toBeUndefined();
    expect(await exists(ticket.worktree!)).toBe(true);
  });

  it('re-syncs every other Ready ticket after a ship', async () => {
    await initRepo();
    const a = await toReview('a.txt');
    const b = await toReview('b.txt');
    expect(await ships.ship(a)).toMatchObject({ shipped: true });
    // b's branch was cut before a shipped; the ship merged main into it and re-checked.
    expect(check).toHaveBeenCalledWith(expect.stringContaining(b), 'npm test');
    const rec = await readTicket(root, b);
    expect(rec.ticket.checked_against).toBe(await git(root, ['rev-parse', 'main']));
    expect(rec.ticket.stage).toBe('review');
    expect(await exists(path.join(rec.ticket.worktree!, 'a.txt'))).toBe(true);
    expect(await ships.ship(b)).toMatchObject({ shipped: true });
    expect(check).toHaveBeenCalledTimes(1); // b was fresh by then
  }, 30_000);

  it('runs one ship at a time', async () => {
    await initRepo();
    const a = await toReview('a.txt');
    const b = await toReview('b.txt');
    let release!: () => void;
    check.mockImplementationOnce(() => new Promise((r) => { release = () => r({ ok: true, output: '' }); }));
    await moveMain();
    const first = ships.ship(a);
    await vi.waitFor(() => expect(check).toHaveBeenCalled(), { timeout: 10_000 });
    expect(ships.shipping()).toBe(a);
    expect(await ships.ship(b)).toEqual({ shipped: false, reason: `${a} is shipping. One at a time.` });
    release();
    expect(await first).toMatchObject({ shipped: true });
    expect(ships.shipping()).toBeNull();
  }, 30_000);
});

describe('shellCheck', () => {
  it('runs the command in the worktree and reports exit status with the output tail', async () => {
    const run = shellCheck({ PATH: process.env.PATH ?? '/usr/bin:/bin' });
    expect(await run(parent, 'echo hi && test -d "$PWD"')).toEqual({ ok: true, output: 'hi' });
    const failed = await run(parent, 'echo nope; exit 3');
    expect(failed.ok).toBe(false);
    expect(failed.output).toContain('nope');
  });
});
