// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, rm, writeFile, readFile, access, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  worktreePath, branchName, headOf, ensureWorktree, commitAll,
  currentBranch, mergeBase, mergeInProgress, abortMerge, mergeInto, squashMerge, push, removeWorktree,
} from './worktree';

vi.setConfig({ testTimeout: 30_000 });

const exec = promisify(execFile);
const git = async (cwd: string, args: string[]) =>
  (await exec('git', ['-C', cwd, ...args], { encoding: 'utf8' })).stdout.trim();
const exists = (p: string) => access(p).then(() => true, () => false);
const ok = (p: Promise<unknown>) => p.then(() => true, () => false);

let parent: string;
let root: string;

beforeEach(async () => {
  // realpath: macOS's tmpdir is a symlink, and git reports real paths.
  parent = await realpath(await mkdtemp(path.join(tmpdir(), 'foreman-wt-')));
  root = path.join(parent, 'app');
  await mkdir(root);
});
afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

/** Turn `root` into a repository with one commit. */
async function initRepo(): Promise<string> {
  await git(root, ['init', '-q', '-b', 'main']);
  await writeFile(path.join(root, 'README.md'), '# app\n');
  await git(root, ['add', '-A']);
  await git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init']);
  return git(root, ['rev-parse', 'HEAD']);
}

describe('placement', () => {
  it('puts the worktree beside the project, never inside it', () => {
    expect(worktreePath('/Users/x/code/app', 'FM-003'))
      .toBe('/Users/x/code/.foreman-worktrees/app/FM-003');
  });

  it('names the branch after the ticket', () => {
    expect(branchName('FM-003')).toBe('foreman/FM-003');
  });
});

describe('headOf', () => {
  it('is null for a directory that is not a repository', async () => {
    expect(await headOf(root)).toBeNull();
  });

  it('is null for a repository with no commit yet', async () => {
    await git(root, ['init', '-q']);
    expect(await headOf(root)).toBeNull();
  });

  it('is the current commit otherwise', async () => {
    const head = await initRepo();
    expect(await headOf(root)).toBe(head);
  });
});

describe('ensureWorktree', () => {
  it('returns null and creates nothing outside a repository', async () => {
    expect(await ensureWorktree(root, 'FM-001')).toBeNull();
    expect(await exists(path.join(parent, '.foreman-worktrees'))).toBe(false);
  });

  it('creates the worktree on its branch, cut from HEAD, leaving the project untouched', async () => {
    const head = await initRepo();
    const info = await ensureWorktree(root, 'FM-001');
    expect(info).toEqual({
      worktree: path.join(parent, '.foreman-worktrees', 'app', 'FM-001'),
      branch: 'foreman/FM-001',
      base: head,
    });
    expect(await exists(path.join(info!.worktree, 'README.md'))).toBe(true);
    expect(await git(info!.worktree, ['branch', '--show-current'])).toBe('foreman/FM-001');
    expect(await git(root, ['branch', '--show-current'])).toBe('main');
    expect(await git(root, ['status', '--porcelain'])).toBe('');
  });

  it('is idempotent — a second call returns the same worktree and adds nothing', async () => {
    await initRepo();
    const first = await ensureWorktree(root, 'FM-001');
    const second = await ensureWorktree(root, 'FM-001');
    expect(second).toEqual(first);
    const list = await git(root, ['worktree', 'list', '--porcelain']);
    expect(list.match(/^worktree /gm)).toHaveLength(2); // the project and the one worktree
  });

  it('recreates a worktree whose directory vanished, on the branch that survived', async () => {
    await initRepo();
    const first = await ensureWorktree(root, 'FM-001');
    await writeFile(path.join(first!.worktree, 'a.txt'), 'a\n');
    await commitAll(first!.worktree, 'FM-001: t (engineer)');
    const branchHead = await git(root, ['rev-parse', 'foreman/FM-001']);
    await rm(first!.worktree, { recursive: true, force: true });

    const again = await ensureWorktree(root, 'FM-001');
    expect(again?.worktree).toBe(first!.worktree);
    expect(await exists(path.join(again!.worktree, 'a.txt'))).toBe(true);
    expect(await git(again!.worktree, ['rev-parse', 'HEAD'])).toBe(branchHead);
    expect(again?.base).toBe(first!.base);
  });

  it('gives two tickets two worktrees', async () => {
    await initRepo();
    const a = await ensureWorktree(root, 'FM-001');
    const b = await ensureWorktree(root, 'FM-002');
    expect(a?.worktree).not.toBe(b?.worktree);
    expect(await exists(a!.worktree)).toBe(true);
    expect(await exists(b!.worktree)).toBe(true);
  });
});

describe('commitAll', () => {
  it('returns null and commits nothing when the worktree is clean', async () => {
    await initRepo();
    const { worktree, base } = (await ensureWorktree(root, 'FM-001'))!;
    expect(await commitAll(worktree, 'FM-001: t (engineer)')).toBeNull();
    expect(await git(worktree, ['rev-parse', 'HEAD'])).toBe(base);
  });

  it('commits new and changed files with the message and returns the sha; main does not move', async () => {
    const head = await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    await writeFile(path.join(worktree, 'README.md'), '# app — changed\n');
    await mkdir(path.join(worktree, 'src'));
    await writeFile(path.join(worktree, 'src', 'new.js'), 'export {};\n');

    const sha = await commitAll(worktree, 'FM-001: Add export (engineer)');
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(await git(worktree, ['rev-parse', 'HEAD'])).toBe(sha);
    expect(await git(worktree, ['log', '-1', '--format=%s'])).toBe('FM-001: Add export (engineer)');
    expect(await git(worktree, ['status', '--porcelain'])).toBe('');
    expect(await git(root, ['rev-parse', 'main'])).toBe(head);
  });

  it('never commits node_modules, even in a project with no .gitignore', async () => {
    await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    await mkdir(path.join(worktree, 'node_modules', 'x'), { recursive: true });
    await writeFile(path.join(worktree, 'node_modules', 'x', 'index.js'), '');
    await writeFile(path.join(worktree, 'a.txt'), 'a\n');

    await commitAll(worktree, 'FM-001: t (qa)');
    const files = await git(worktree, ['ls-tree', '-r', '--name-only', 'HEAD']);
    expect(files).toContain('a.txt');
    expect(files).not.toContain('node_modules');
  });

  it('commits even when the person has no git identity configured', async () => {
    await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    await writeFile(path.join(worktree, 'a.txt'), 'a\n');
    const saved = { global: process.env.GIT_CONFIG_GLOBAL, nosystem: process.env.GIT_CONFIG_NOSYSTEM };
    process.env.GIT_CONFIG_GLOBAL = '/dev/null';
    process.env.GIT_CONFIG_NOSYSTEM = '1';
    try {
      expect(await commitAll(worktree, 'FM-001: t (engineer)')).toMatch(/^[0-9a-f]{40}$/);
      expect(await git(worktree, ['log', '-1', '--format=%an <%ae>'])).toBe('Foreman <foreman@localhost>');
    } finally {
      if (saved.global === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = saved.global;
      if (saved.nosystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM; else process.env.GIT_CONFIG_NOSYSTEM = saved.nosystem;
    }
  });
});

// ---------------------------------------------------------------------------
// Plan 9: the ship's verbs.
// ---------------------------------------------------------------------------

/** A commit on the project's main: README gains a line. Returns the sha. */
async function moveMain(line = 'main moved\n'): Promise<string> {
  await writeFile(path.join(root, 'README.md'), `# app\n${line}`);
  await git(root, ['add', '-A']);
  await git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'main moved']);
  return git(root, ['rev-parse', 'HEAD']);
}

describe('currentBranch and mergeBase', () => {
  it('names the checked-out branch, and null when detached or not a repository', async () => {
    expect(await currentBranch(root)).toBeNull();
    const head = await initRepo();
    expect(await currentBranch(root)).toBe('main');
    await git(root, ['checkout', '-q', '--detach', head]);
    expect(await currentBranch(root)).toBeNull();
  });

  it('finds the fork point, which is main\'s head until main moves', async () => {
    const head = await initRepo();
    await ensureWorktree(root, 'FM-001');
    expect(await mergeBase(root, 'main', 'foreman/FM-001')).toBe(head);
    await moveMain();
    expect(await mergeBase(root, 'main', 'foreman/FM-001')).toBe(head);
    expect(await mergeBase(root, 'main', 'nope')).toBeNull();
  });
});

describe('mergeInto', () => {
  it('merges main into the branch cleanly and answers the new head', async () => {
    await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    await writeFile(path.join(worktree, 'a.txt'), 'a\n');
    await commitAll(worktree, 'FM-001: t (engineer)');
    const mainHead = await moveMain();

    const r = await mergeInto(worktree, 'main');
    expect(r).toMatchObject({ ok: true });
    expect(await mergeBase(root, 'main', 'foreman/FM-001')).toBe(mainHead);
    expect(await mergeInProgress(worktree)).toBe(false);
    expect(await git(worktree, ['status', '--porcelain'])).toBe('');
  });

  it('is a no-op when main has not moved', async () => {
    await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    const before = await git(worktree, ['rev-parse', 'HEAD']);
    expect(await mergeInto(worktree, 'main')).toEqual({ ok: true, commit: before });
  });

  it('leaves a conflict in progress and names the files', async () => {
    await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    await writeFile(path.join(worktree, 'README.md'), '# app\nticket side\n');
    await commitAll(worktree, 'FM-001: t (engineer)');
    await moveMain('main side\n');

    const r = await mergeInto(worktree, 'main');
    expect(r).toEqual({ conflict: ['README.md'] });
    expect(await mergeInProgress(worktree)).toBe(true);
    expect(await readFile(path.join(worktree, 'README.md'), 'utf8')).toContain('<<<<<<<');

    // The store's commit of Engineer's resolution completes the merge.
    await writeFile(path.join(worktree, 'README.md'), '# app\nboth sides\n');
    const sha = await commitAll(worktree, 'FM-001: t (engineer)');
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(await mergeInProgress(worktree)).toBe(false);
    expect((await git(worktree, ['log', '-1', '--format=%P'])).split(' ')).toHaveLength(2);
  });

  it('can be abandoned', async () => {
    await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    await writeFile(path.join(worktree, 'README.md'), '# app\nticket side\n');
    await commitAll(worktree, 'FM-001: t (engineer)');
    await moveMain('main side\n');
    await mergeInto(worktree, 'main');
    await abortMerge(worktree);
    expect(await mergeInProgress(worktree)).toBe(false);
    expect(await readFile(path.join(worktree, 'README.md'), 'utf8')).toBe('# app\nticket side\n');
  });
});

describe('squashMerge', () => {
  it('lands the branch on main as one commit with the message, leaving the worktree be', async () => {
    const head = await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    await writeFile(path.join(worktree, 'a.txt'), 'a\n');
    await commitAll(worktree, 'FM-001: t (engineer)');
    await writeFile(path.join(worktree, 'b.txt'), 'b\n');
    await commitAll(worktree, 'FM-001: t (qa)');

    const sha = await squashMerge(root, 'foreman/FM-001', 'FM-001: Add export');
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(await git(root, ['log', '--format=%s', `${head}..main`])).toBe('FM-001: Add export');
    expect((await git(root, ['log', '-1', '--format=%P'])).split(' ')).toHaveLength(1);
    expect(await exists(path.join(root, 'a.txt'))).toBe(true);
    expect(await exists(path.join(root, 'b.txt'))).toBe(true);
    expect(await git(root, ['status', '--porcelain'])).toBe('');
  });

  it('returns null and commits nothing when the branch brought nothing', async () => {
    const head = await initRepo();
    await ensureWorktree(root, 'FM-001');
    expect(await squashMerge(root, 'foreman/FM-001', 'FM-001: t')).toBeNull();
    expect(await git(root, ['rev-parse', 'HEAD'])).toBe(head);
  });

  it('refuses staged changes in the project rather than sweeping them in', async () => {
    await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    await writeFile(path.join(worktree, 'a.txt'), 'a\n');
    await commitAll(worktree, 'FM-001: t (engineer)');
    await writeFile(path.join(root, 'mine.txt'), 'mine\n');
    await git(root, ['add', 'mine.txt']);
    await expect(squashMerge(root, 'foreman/FM-001', 'FM-001: t')).rejects.toThrow(/staged changes/);
  });

  it('lets git refuse when the person\'s unstaged edit would be overwritten, naming the file', async () => {
    await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    await writeFile(path.join(worktree, 'README.md'), '# app\nticket\n');
    await commitAll(worktree, 'FM-001: t (engineer)');
    await writeFile(path.join(root, 'README.md'), '# app\nunsaved\n');
    await expect(squashMerge(root, 'foreman/FM-001', 'FM-001: t')).rejects.toThrow(/README\.md/);
  });

  it('tolerates unrelated dirty files and the untracked store', async () => {
    await initRepo();
    const { worktree } = (await ensureWorktree(root, 'FM-001'))!;
    await writeFile(path.join(worktree, 'a.txt'), 'a\n');
    await commitAll(worktree, 'FM-001: t (engineer)');
    await mkdir(path.join(root, '.foreman', 'FM-001'), { recursive: true });
    await writeFile(path.join(root, '.foreman', 'FM-001', 'ticket.md'), 'x');
    await writeFile(path.join(root, 'scratch.txt'), 'scratch\n');
    expect(await squashMerge(root, 'foreman/FM-001', 'FM-001: t')).toMatch(/^[0-9a-f]{40}$/);
    expect(await git(root, ['status', '--porcelain'])).toContain('?? scratch.txt');
  });
});

describe('push', () => {
  async function bareRemote(): Promise<string> {
    const remote = path.join(parent, 'remote.git');
    await git(parent, ['init', '-q', '--bare', remote]);
    await git(root, ['remote', 'add', 'origin', remote]);
    return remote;
  }

  it('reports no remote as a fact', async () => {
    await initRepo();
    expect(await push(root)).toBe('no-remote');
  });

  it('pushes to the upstream, setting one on the first push', async () => {
    const head = await initRepo();
    const remote = await bareRemote();
    expect(await push(root)).toBe('pushed');
    expect(await git(remote, ['rev-parse', 'main'])).toBe(head);
    const moved = await moveMain();
    expect(await push(root)).toBe('pushed');
    expect(await git(remote, ['rev-parse', 'main'])).toBe(moved);
  });

  it('reports a failed push in git\'s words and leaves the commit local', async () => {
    await initRepo();
    await git(root, ['remote', 'add', 'origin', path.join(parent, 'missing.git')]);
    const r = await push(root);
    expect(r).toMatchObject({ error: expect.stringMatching(/missing\.git|does not appear|not found/i) });
  });
});

describe('removeWorktree', () => {
  it('removes the checkout and the branch, and is fine when they are already gone', async () => {
    await initRepo();
    const { worktree, branch } = (await ensureWorktree(root, 'FM-001'))!;
    await writeFile(path.join(worktree, 'a.txt'), 'a\n'); // dirty: --force covers it
    await removeWorktree(root, worktree, branch);
    expect(await exists(worktree)).toBe(false);
    expect(await ok(git(root, ['rev-parse', '--verify', '--quiet', 'refs/heads/foreman/FM-001']))).toBe(false);
    expect((await git(root, ['worktree', 'list', '--porcelain'])).match(/^worktree /gm)).toHaveLength(1);
    await removeWorktree(root, worktree, branch);
  });
});

