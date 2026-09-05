import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, access } from 'node:fs/promises';
import path from 'node:path';

/**
 * Foreman's git, in three verbs. This is the only module that runs git: the
 * store calls it, agents never do (spec A13, "Lifecycle"). Every function
 * takes the path it works on and shells out to the `git` on PATH, so it is
 * pure over the filesystem and testable against a temporary repository.
 */

const exec = promisify(execFile);

export interface WorktreeInfo {
  /** Absolute path of the checkout. */
  worktree: string;
  /** `foreman/<id>`. */
  branch: string;
  /** The commit the branch forked from. Plan 9's sync reads it. */
  base: string;
}

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await exec('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return stdout.trim();
}

const ok = (p: Promise<unknown>) => p.then(() => true, () => false);
const exists = (p: string) => access(p).then(() => true, () => false);

/**
 * Beside the project, never inside it. Inside, a project's own tooling would
 * index every worktree as part of the project, and the worktree's copy of
 * `.foreman/` would sit next to the real one.
 */
export function worktreePath(root: string, id: string): string {
  return path.join(path.dirname(root), '.foreman-worktrees', path.basename(root), id);
}

export function branchName(id: string): string {
  return `foreman/${id}`;
}

/** The commit a branch would be cut from, or null when there is no repository or no commit yet. */
export async function headOf(root: string): Promise<string | null> {
  try {
    return await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  } catch {
    return null;
  }
}

/**
 * The ticket's worktree on its branch, created on first call. Null when the
 * project is not a repository with a commit — the role then works in the
 * project and the card says so.
 *
 * Idempotent: an existing directory is reused; a branch whose directory
 * vanished is checked out again rather than re-cut, so work on it survives.
 * `base` is the fork point (`merge-base HEAD <branch>`), which is `HEAD` at
 * creation and stays put as the branch grows.
 */
export async function ensureWorktree(root: string, id: string): Promise<WorktreeInfo | null> {
  if ((await headOf(root)) === null) return null;
  const worktree = worktreePath(root, id);
  const branch = branchName(id);

  if (!(await exists(worktree))) {
    await mkdir(path.dirname(worktree), { recursive: true });
    // A directory removed by hand leaves a stale registration behind.
    await git(root, ['worktree', 'prune']);
    const branchExists = await ok(git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]));
    await git(root, branchExists
      ? ['worktree', 'add', worktree, branch]
      : ['worktree', 'add', '-b', branch, worktree, 'HEAD']);
  }

  const base = await git(root, ['merge-base', 'HEAD', branch]);
  return { worktree, branch, base };
}

/**
 * Stage everything in the worktree and commit it. Returns the new commit, or
 * null when there was nothing to commit — a role that changed nothing gets no
 * empty commit pretending otherwise.
 *
 * `node_modules` is excluded by pathspec rather than trusting the project to
 * ignore it: an Engineer installs into the worktree, and a project with no
 * `.gitignore` would otherwise commit the lot. A person with no git identity
 * still gets a commit, attributed to Foreman, because the alternative is a
 * ticket that can never leave Dev on a machine that has never run git.
 */
export async function commitAll(worktree: string, message: string): Promise<string | null> {
  await git(worktree, ['add', '-A', '--', '.', ':(exclude)node_modules']);
  const clean = await ok(git(worktree, ['diff', '--cached', '--quiet']));
  if (clean) return null;
  const hasIdentity = await ok(git(worktree, ['config', '--get', 'user.email']));
  const identity = hasIdentity ? [] : ['-c', 'user.name=Foreman', '-c', 'user.email=foreman@localhost'];
  await git(worktree, [...identity, 'commit', '-q', '-m', message]);
  return git(worktree, ['rev-parse', 'HEAD']);
}
