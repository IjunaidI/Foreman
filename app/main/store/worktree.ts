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
  try {
    const { stdout } = await exec('git', ['-C', cwd, ...args], { encoding: 'utf8' });
    return stdout.trim();
  } catch (e) {
    // execFile's error carries git's own words; those are what a person needs to read.
    const err = e as Error & { stderr?: string };
    const stderr = String(err.stderr ?? '').trim();
    throw new Error(stderr || err.message);
  }
}

/**
 * A person with no git identity still gets a commit, attributed to Foreman,
 * because the alternative is a ticket that can never leave Dev on a machine
 * that has never run git.
 */
async function identityArgs(cwd: string): Promise<string[]> {
  const hasIdentity = await ok(git(cwd, ['config', '--get', 'user.email']));
  return hasIdentity ? [] : ['-c', 'user.name=Foreman', '-c', 'user.email=foreman@localhost'];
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
  await git(worktree, [...(await identityArgs(worktree)), 'commit', '-q', '-m', message]);
  return git(worktree, ['rev-parse', 'HEAD']);
}

// ---------------------------------------------------------------------------
// Plan 9: the ship. Sync, squash, push, remove. Still the store's git only.
// ---------------------------------------------------------------------------

/** The branch a repository has checked out, or null when detached or not a repository. */
export async function currentBranch(root: string): Promise<string | null> {
  try {
    return (await git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'])) || null;
  } catch {
    return null;
  }
}

/** The fork point of two refs, or null when either is unknown. */
export async function mergeBase(root: string, a: string, b: string): Promise<string | null> {
  try {
    return await git(root, ['merge-base', a, b]);
  } catch {
    return null;
  }
}

/** Whether a merge is half done in this checkout — `MERGE_HEAD` exists. */
export async function mergeInProgress(worktree: string): Promise<boolean> {
  return ok(git(worktree, ['rev-parse', '--quiet', '--verify', 'MERGE_HEAD']));
}

export async function abortMerge(worktree: string): Promise<void> {
  await git(worktree, ['merge', '--abort']).catch(() => undefined);
}

export type MergeResult =
  | { ok: true; commit: string }
  | { conflict: string[] };

/**
 * Merge `branch` into the checkout at `worktree`. A clean merge (or an
 * up-to-date one) answers with the resulting head. A conflict is left in
 * progress — the files carry markers and `MERGE_HEAD` stands — and the
 * conflicted paths are returned, because the next thing to happen is an
 * Engineer session in that worktree, and the store's commit of its work is
 * what completes the merge.
 */
export async function mergeInto(worktree: string, branch: string): Promise<MergeResult> {
  try {
    await git(worktree, [...(await identityArgs(worktree)), 'merge', '--no-edit', branch]);
  } catch (e) {
    const conflicted = (await git(worktree, ['diff', '--name-only', '--diff-filter=U']).catch(() => ''))
      .split('\n').filter(Boolean);
    if (conflicted.length === 0) throw e;
    return { conflict: conflicted };
  }
  return { ok: true, commit: await git(worktree, ['rev-parse', 'HEAD']) };
}

/**
 * One commit on the project's own branch carrying everything on `branch`.
 * Refuses when the project has staged changes, because `git commit` would
 * sweep them into the ship; git itself refuses when unstaged changes would
 * be overwritten, and its message names the files. Returns null when the
 * branch brought nothing new, so the caller never writes an empty commit.
 */
export async function squashMerge(root: string, branch: string, message: string): Promise<string | null> {
  if (!(await ok(git(root, ['diff', '--cached', '--quiet'])))) {
    throw new Error('The project has staged changes. Commit or unstage them, then ship again.');
  }
  await git(root, ['merge', '--squash', branch]);
  if (await ok(git(root, ['diff', '--cached', '--quiet']))) return null;
  await git(root, [...(await identityArgs(root)), 'commit', '-q', '-m', message]);
  return git(root, ['rev-parse', 'HEAD']);
}

export type PushResult = 'pushed' | 'no-remote' | { error: string };

/**
 * Push the project's branch to its upstream, or to the first remote when it
 * has none yet. No remote at all is a fact, not a failure; a push that fails
 * is reported and the ship stands locally.
 */
export async function push(root: string): Promise<PushResult> {
  const remotes = (await git(root, ['remote']).catch(() => '')).split('\n').filter(Boolean);
  if (remotes.length === 0) return 'no-remote';
  const branch = await currentBranch(root);
  if (!branch) return { error: 'The project is not on a branch.' };
  const hasUpstream = await ok(git(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']));
  try {
    await git(root, hasUpstream ? ['push', '--quiet'] : ['push', '--quiet', '-u', remotes[0], branch]);
    return 'pushed';
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Remove a ticket's worktree and branch. Nothing here throws: what is already gone is fine. */
export async function removeWorktree(root: string, worktree: string, branch: string): Promise<void> {
  await git(root, ['worktree', 'remove', '--force', worktree]).catch(() => undefined);
  await git(root, ['worktree', 'prune']).catch(() => undefined);
  await git(root, ['branch', '-D', branch]).catch(() => undefined);
}
