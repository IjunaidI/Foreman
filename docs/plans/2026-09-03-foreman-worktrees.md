# Foreman Worktrees (Plan 8b) Implementation Plan

> **Superseded 2026-09-05** by `2026-09-05-foreman-worktrees.md`, the same
> plan rewritten for the app: the worktree is the session's `cwd`, the guard
> reads `FOREMAN_WORKTREE`, and the autopilot takes `isolated`. Kept for the
> reasoning; the paths below are the extension era's.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every ticket that reaches Engineer gets its own branch and git worktree beside the workspace; the store commits each role's work; Engineer and QA are confined to the worktree by the guard; and because tickets no longer share files, the one-ticket-at-a-time rule 8a needed goes away.

**Architecture:** A new pure-over-git module, `store/worktree.ts`, owns three verbs: where a ticket's worktree lives, ensure it exists on its branch, and commit everything in it. `prepareRun` calls the first two for Engineer and QA and records `worktree`, `branch` and `base` on `ticket.md`; `writeImplNotes` and `writeTestReport` call the third before they write, so a role's notes always describe a commit. The session's cwd stays the workspace (host contract: `sendPrompt` has no cwd), so the boundary is path-shaped: the rubric reads the worktree from `get_ticket`, the prompt repeats it, and `guard-store.sh` denies any Engineer or QA write whose target is not under `/.foreman-worktrees/`. The autopilot serialises writing roles only until a ticket on the board proves the workspace gives out worktrees.

**Tech Stack:** TypeScript, `node:child_process` (`execFile`, promisified) over the `git` on PATH, React 18, vitest + Testing Library, bash + python3 for the hook, plain markdown agent files.

**Spec:** `docs/specs/2026-09-02-foreman-autopilot-design.md` — the "Worktrees (Plan 8b)" section, plus its "Where a role works: `prepare_run`" section. Host facts: `docs/archive/host-contracts/2026-09-02-sendprompt-cwd-and-transcripts.md` (no cwd on `sendPrompt`; `agent_type` on a `PreToolUse` payload).

## Global Constraints

- **Node 24** (`nvm use 24`). `npm run test:run` and `npm run typecheck` must both be clean before every commit; the Stop hook enforces this. Capture exit codes (`cmd > log; T=$?`); never pipe a test run into `grep`.
- **Never set `ANTHROPIC_API_KEY`** anywhere. The provider literal stays `'claude-code'`.
- **Pipeline logic stays out of components** (constraint 5). `worktree.ts` is a pure module over `execFile`; nothing in `board/` runs git.
- **Placement, verbatim:** `<parent of workspace>/.foreman-worktrees/<workspace basename>/<ticket id>` on branch `foreman/<ticket id>`, cut from the workspace's current `HEAD`. Never inside the workspace.
- **`ticket.md` records `worktree`, `branch`, `base`** (`base` is the commit the branch was cut from; Plan 9's sync reads it). Written by `prepare_run` with `touch: false` — bookkeeping never bumps `updated`.
- **BA never gets a worktree.** It is read-only and reads the workspace.
- **Commit message, verbatim:** `<id>: <title> (<role>)`. The store commits; **agents never run git.** Nothing to commit means no commit, not an empty one.
- **A worktree is never removed by this plan** — not on failure, not on recall. Removal is Plan 9's (ship) and ticket deletion's.
- **Guard marker, verbatim:** a write target must contain `/.foreman-worktrees/`. Applies to `foreman:engineer` and `foreman:qa` only, for `Write`, `Edit`, `NotebookEdit`, and Bash redirection / `tee` targets. Reads are never denied. The QA test-path rule still applies on top.
- **The prompt sentence, verbatim:** `Work only inside <worktree>. Start every shell command with \`cd <worktree> &&\`.`
- **A workspace that is not a git repository gets no worktree**: `prepare_run` returns the workspace, nothing is recorded, and the card says `NO BRANCH`. Plan 9 initialises repositories.
- **Every CSS selector is scoped under `.foreman-root`.**
- **Commit messages end with** `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.
- Never edit anything under `.foreman/` by hand.

---

## File map

| File | Responsibility |
|---|---|
| `extension/src/store/worktree.ts` (new) | `worktreePath`, `branchName`, `headOf`, `ensureWorktree`, `commitAll`. The only module that runs git. |
| `extension/src/store/worktree.test.ts` (new) | Against real temporary repositories. |
| `extension/src/store/ticketSchema.ts` | `worktree`, `branch`, `base` on `TicketFile`; `commit` on `ImplNotesFile` and `TestReportFile`. |
| `extension/src/store/ticketStore.ts` | `prepareRun` creates and records the worktree; `writeImplNotes` / `writeTestReport` commit first. |
| `extension/src/backend.ts` | `prepare_run` description says where a role works now. |
| `extension/claude-plugin/hooks/guard-store.sh` | The worktree rule; the `.foreman` Bash match narrowed so worktree paths pass. |
| `extension/src/guardStore.test.ts` (new) | The guard run for real over piped payloads. |
| `extension/src/claudePlugin.test.ts` | Structural: the marker and both roles named; rubrics name the worktree. |
| `extension/src/board/foremanClient.ts` | `prepareRun` returns `RunPlace`. |
| `extension/src/board/agentSession.ts` | The prompt carries the worktree sentence. |
| `extension/src/board/autopilot.ts` | Serialise writing roles only until a worktree exists on the board. |
| `extension/src/board/types.ts`, `Chip.tsx`, `TicketCard.tsx` | The branch chip; `NO BRANCH`. |
| `extension/src/board/TicketModal.tsx` | One line saying where the work is. |
| `extension/src/styles/board.css` | The branch chip. |
| `extension/claude-plugin/agents/engineer.md`, `qa.md` | "Where you work". |
| `STATUS.md`, the spec | Plan 8b recorded; live results. |

---

### Task 1: `worktree.ts` — the only module that runs git

**Files:**
- Create: `extension/src/store/worktree.ts`
- Test: `extension/src/store/worktree.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface WorktreeInfo { worktree: string; branch: string; base: string }
  export function worktreePath(root: string, id: string): string;   // <parent>/.foreman-worktrees/<basename>/<id>
  export function branchName(id: string): string;                    // foreman/<id>
  export function headOf(root: string): Promise<string | null>;      // null: not a repo, or no commit yet
  export function ensureWorktree(root: string, id: string): Promise<WorktreeInfo | null>;
  export function commitAll(worktree: string, message: string): Promise<string | null>; // sha, or null when clean
  ```

- [ ] **Step 1: Failing tests**

Create `extension/src/store/worktree.test.ts`:

```ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { worktreePath, branchName, headOf, ensureWorktree, commitAll } from './worktree';

const exec = promisify(execFile);
const git = async (cwd: string, args: string[]) =>
  (await exec('git', ['-C', cwd, ...args], { encoding: 'utf8' })).stdout.trim();
const exists = (p: string) => access(p).then(() => true, () => false);

let parent: string;
let root: string;

beforeEach(async () => {
  parent = await mkdtemp(path.join(tmpdir(), 'foreman-wt-'));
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
  it('puts the worktree beside the workspace, never inside it', () => {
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

  it('creates the worktree on its branch, cut from HEAD, leaving the workspace untouched', async () => {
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
    expect(list.match(/^worktree /gm)).toHaveLength(2); // the workspace and the one worktree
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
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test:run -- extension/src/store/worktree.test.ts`
Expected: FAIL — `Failed to resolve import "./worktree"`.

- [ ] **Step 3: Implement**

Create `extension/src/store/worktree.ts`:

```ts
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
 * Beside the workspace, never inside it. Inside, the host's workspace watcher
 * would index every worktree as if it were the project, and the worktree's own
 * copy of `.foreman/` would shadow the real one.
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
 * workspace is not a repository with a commit — the role then works in the
 * workspace and the card says so.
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
```

- [ ] **Step 4: Run to verify they pass**

Run: `npm run test:run -- extension/src/store/worktree.test.ts`
Expected: PASS, 13 tests. If `commits even when the person has no git identity configured` fails with `Author identity unknown`, the `-c` pair is in the wrong position: it must come **after** `-C <cwd>` and **before** `commit`, which is what `[...identity, 'commit', …]` inside `git()` produces.

Run: `npm run typecheck` — expected: clean.

- [ ] **Step 5: Commit**

```bash
git add extension/src/store/worktree.ts extension/src/store/worktree.test.ts
git commit -m "feat: worktree.ts — placement, ensure, and commit over git

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 2: The store gives out worktrees and commits into them

**Files:**
- Modify: `extension/src/store/ticketSchema.ts`
- Modify: `extension/src/store/ticketStore.ts` — imports, `prepareRun`, `writeImplNotes`, `writeTestReport`, one new helper
- Modify: `extension/src/backend.ts` — the `prepare_run` description only
- Test: `extension/src/store/ticketStore.test.ts`

**Interfaces:**
- Consumes: `ensureWorktree`, `commitAll` from Task 1.
- Produces:
  ```ts
  // ticketSchema.ts — TicketFile gains
  worktree?: string; branch?: string; base?: string;
  // ImplNotesFile and TestReportFile gain
  commit?: string;
  // ticketStore.ts
  export interface RunPlace { cwd: string; worktree?: string; branch?: string }
  export function prepareRun(root: string, id: string, role: RoleId): Promise<RunPlace>;
  ```

- [ ] **Step 1: Schema**

In `extension/src/store/ticketSchema.ts`, in `TicketFile` after `runs?: RunRecord[];`, add:

```ts
  /**
   * Where Engineer and QA work (Plan 8b, spec A13). Set by `prepare_run` on
   * the first such run in a git workspace, and absent when the workspace is
   * not a repository — the roles then work in the workspace itself.
   */
  worktree?: string;
  /** `foreman/<id>`. */
  branch?: string;
  /** The commit the branch was cut from. Plan 9's sync reads it. */
  base?: string;
```

In `ImplNotesFile`, replace the `branch?: string;` line and its comment with:

```ts
  /** The branch the work sits on. The store fills it from the ticket when there is a worktree. */
  branch?: string;
  /** The store's commit of the worktree when these notes were written. Absent when nothing had changed. */
  commit?: string;
```

In `TestReportFile`, after `command?: string;`, add:

```ts
  /** The store's commit of the worktree when this report was written. Absent when nothing had changed. */
  commit?: string;
```

- [ ] **Step 2: Failing store tests**

First, make the suite's temporary root nested so worktrees — which land *beside* the root — are cleaned up with it. In `extension/src/store/ticketStore.test.ts`, replace the `let root` block and the two hooks with:

```ts
let parent: string;
let root: string;

beforeEach(async () => {
  // Nested, because a worktree lands beside the workspace and must be removed with it.
  parent = await mkdtemp(path.join(tmpdir(), 'foreman-'));
  root = path.join(parent, 'app');
  await mkdir(root);
});
afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});
```

Add to the imports at the top:

```ts
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
```

Then append at the end of the file:

```ts
describe('worktrees (Plan 8b)', () => {
  const exec = promisify(execFile);
  const git = async (cwd: string, args: string[]) =>
    (await exec('git', ['-C', cwd, ...args], { encoding: 'utf8' })).stdout.trim();

  /** Make the shared root a repository with one commit, before any ticket exists. */
  async function initRepo(): Promise<string> {
    await git(root, ['init', '-q', '-b', 'main']);
    await writeFile(path.join(root, 'README.md'), '# app\n');
    await git(root, ['add', '-A']);
    await git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init']);
    return git(root, ['rev-parse', 'HEAD']);
  }

  const expectedWorktree = () => path.join(parent, '.foreman-worktrees', 'app', 'FM-001');

  it('gives Engineer a worktree on the first run and records it, without touching updated', async () => {
    const head = await initRepo();
    await seed({ completeness: 'complete', criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }] });
    const before = (await readTicket(root, 'FM-001')).ticket.updated;

    const place = await prepareRun(root, 'FM-001', 'engineer');
    expect(place).toEqual({ cwd: expectedWorktree(), worktree: expectedWorktree(), branch: 'foreman/FM-001' });

    const { ticket } = await readTicket(root, 'FM-001');
    expect(ticket.worktree).toBe(expectedWorktree());
    expect(ticket.branch).toBe('foreman/FM-001');
    expect(ticket.base).toBe(head);
    expect(ticket.run).toMatchObject({ role: 'engineer' });
    expect(ticket.updated).toBe(before);
    expect(await git(expectedWorktree(), ['branch', '--show-current'])).toBe('foreman/FM-001');
  });

  it('gives QA the same worktree', async () => {
    await initRepo();
    await seed({ completeness: 'complete', criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }] });
    await prepareRun(root, 'FM-001', 'engineer');
    await finishRun(root, 'FM-001', 's1');
    const place = await prepareRun(root, 'FM-001', 'qa');
    expect(place.cwd).toBe(expectedWorktree());
    const list = await git(root, ['worktree', 'list', '--porcelain']);
    expect(list.match(/^worktree /gm)).toHaveLength(2);
  });

  it('gives BA nothing — it reads the workspace', async () => {
    await initRepo();
    await createTicket(root, { title: 'Add export', summary: '' });
    const place = await prepareRun(root, 'FM-001', 'ba');
    expect(place).toEqual({ cwd: root });
    const { ticket } = await readTicket(root, 'FM-001');
    expect(ticket.worktree).toBeUndefined();
    expect(ticket.branch).toBeUndefined();
  });

  it('returns the workspace and records nothing when it is not a repository', async () => {
    await seed({ completeness: 'complete', criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }] });
    const place = await prepareRun(root, 'FM-001', 'engineer');
    expect(place).toEqual({ cwd: root });
    const { ticket } = await readTicket(root, 'FM-001');
    expect(ticket.worktree).toBeUndefined();
    expect(ticket.branch).toBeUndefined();
    expect(ticket.base).toBeUndefined();
  });

  it('commits the worktree when Engineer writes notes, and the notes name the commit and branch', async () => {
    const head = await initRepo();
    await seed({ completeness: 'complete', criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }] });
    const { worktree } = await prepareRun(root, 'FM-001', 'engineer');
    await writeFile(path.join(worktree!, 'src.js'), 'export const x = 1;\n');

    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'], notes: 'Added x.' });

    const sha = await git(worktree!, ['rev-parse', 'HEAD']);
    expect(await git(worktree!, ['log', '-1', '--format=%s'])).toBe('FM-001: Add session export (engineer)');
    expect(await git(worktree!, ['status', '--porcelain'])).toBe('');
    const { implNotes, ticket } = await readTicket(root, 'FM-001');
    expect(implNotes?.commit).toBe(sha);
    expect(implNotes?.branch).toBe('foreman/FM-001');
    expect(ticket.stage).toBe('qa');
    // The workspace's own branch did not move and its tree was not touched.
    expect(await git(root, ['rev-parse', 'main'])).toBe(head);
    expect(await git(root, ['status', '--porcelain', '--', 'README.md'])).toBe('');
  });

  it('commits as QA when the report is written', async () => {
    await initRepo();
    await seed({ completeness: 'complete', criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }] });
    const { worktree } = await prepareRun(root, 'FM-001', 'engineer');
    await writeFile(path.join(worktree!, 'src.js'), 'export const x = 1;\n');
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'] });
    await writeFile(path.join(worktree!, 'src.test.js'), 'test\n');

    await writeTestReport(root, 'FM-001', {
      verdict: 'PASS',
      results: [{ id: 'AC-1', status: 'verified', evidence: 'src.test.js' }],
    });

    expect(await git(worktree!, ['log', '-1', '--format=%s'])).toBe('FM-001: Add session export (qa)');
    expect((await readTicket(root, 'FM-001')).testReport?.commit)
      .toBe(await git(worktree!, ['rev-parse', 'HEAD']));
  });

  it('records no commit when the role changed nothing', async () => {
    await initRepo();
    await seed({ completeness: 'complete', criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }] });
    const { worktree } = await prepareRun(root, 'FM-001', 'engineer');
    const before = await git(worktree!, ['rev-parse', 'HEAD']);
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'] });
    expect(await git(worktree!, ['rev-parse', 'HEAD'])).toBe(before);
    expect((await readTicket(root, 'FM-001')).implNotes?.commit).toBeUndefined();
  });

  it('writes notes as before when the ticket has no worktree', async () => {
    await seed({ completeness: 'complete', criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }] });
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'], branch: 'hand-made' });
    const { implNotes, ticket } = await readTicket(root, 'FM-001');
    expect(implNotes?.branch).toBe('hand-made');
    expect(implNotes?.commit).toBeUndefined();
    expect(ticket.stage).toBe('qa');
  });
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `npm run test:run -- extension/src/store/ticketStore.test.ts`
Expected: the eight new tests FAIL (`place` equals `{ cwd: root }`, no `worktree` on the ticket, no commit). Every earlier test still passes with the nested root — if one does not, it hard-coded `root` as the mkdtemp path; fix that test, not the hook.

- [ ] **Step 4: Implement**

In `extension/src/store/ticketStore.ts`, add to the imports:

```ts
import { ensureWorktree, commitAll } from './worktree';
```

Replace the whole of `prepareRun` (its doc comment through its closing brace) with:

```ts
/** Where a role's session works. `worktree` and `branch` are present only when the store gave it one. */
export interface RunPlace {
  cwd: string;
  worktree?: string;
  branch?: string;
}

/**
 * Record that a role's session is starting and say where it works: the
 * workspace for BA, the ticket's worktree for Engineer and QA when the
 * workspace is a git repository (Plan 8b, spec A13). The worktree is created
 * on the first such call and recorded on the ticket with its branch and base,
 * so `get_ticket` can tell the role where to work and Plan 9 can sync it.
 * Withheld from agents: an agent that could mark itself running could also
 * hide itself.
 */
export async function prepareRun(root: string, id: string, role: RoleId): Promise<RunPlace> {
  if (!ROLES.has(role)) throw new Error(`Unknown role: ${String(role)}`);
  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );

  let place: RunPlace = { cwd: root };
  if (role !== 'ba') {
    const wt = await ensureWorktree(root, id);
    if (wt) {
      ticket.worktree = wt.worktree;
      ticket.branch = wt.branch;
      ticket.base = wt.base;
      place = { cwd: wt.worktree, worktree: wt.worktree, branch: wt.branch };
    }
  }

  ticket.run = { role, started_at: now() };
  await writeTicketFile(root, id, ticket, body, { touch: false });
  return place;
}

/**
 * The store's commit of a role's work — the record that the notes about to be
 * written describe what is on the branch. Runs before the notes are written,
 * so a git failure leaves the ticket where it was. A ticket with no worktree
 * has nothing to commit.
 */
async function commitRoleWork(ticket: TicketFile, role: RoleId): Promise<string | undefined> {
  if (typeof ticket.worktree !== 'string') return undefined;
  const sha = await commitAll(ticket.worktree, `${ticket.id}: ${ticket.title} (${role})`);
  return sha ?? undefined;
}
```

In `writeImplNotes`, replace the block from `const existing = await readRoleFile…` through `if (input.branch?.trim()) data.branch = input.branch.trim();` with:

```ts
  const commit = await commitRoleWork(ticket, 'engineer');

  const existing = await readRoleFile<Record<string, unknown>>(dir, IMPL_NOTES);
  const writtenAt = now();
  const data: Record<string, unknown> = {
    ...(existing && existing !== 'unparseable' ? existing : {}),
    covers: input.covers,
    written_at: writtenAt,
  };
  if (typeof ticket.branch === 'string') data.branch = ticket.branch;
  else if (input.branch?.trim()) data.branch = input.branch.trim();
  if (commit) data.commit = commit;
  else delete data.commit;
```

In `writeTestReport`, replace the two lines

```ts
  const reportData: Record<string, unknown> = { verdict, results };
  if (input.command?.trim()) reportData.command = input.command.trim();
```

with:

```ts
  const commit = await commitRoleWork(ticket, 'qa');
  const reportData: Record<string, unknown> = { verdict, results };
  if (input.command?.trim()) reportData.command = input.command.trim();
  if (commit) reportData.commit = commit;
```

In `extension/src/backend.ts`, change the `prepare_run` descriptor's description to:

```
'Record that a role is starting on a ticket and return where it works: the workspace for BA, the ticket\'s worktree for Engineer and QA when the project is a git repository. Bookkeeping for the board, not for agents.'
```

- [ ] **Step 5: Run to verify they pass**

Run: `npm run test:run -- extension/src/store/ticketStore.test.ts`
Expected: PASS, all tests including the eight new ones.

Run the whole suite and the typecheck as two separate commands, capturing exit codes:

```bash
npm run test:run > /tmp/t.log 2>&1; echo "tests=$?"; tail -5 /tmp/t.log
npm run typecheck > /tmp/tc.log 2>&1; echo "typecheck=$?"
```

Expected: both `0`. `foremanClient.test.ts` and `agentSession.test.ts` still pass — the panel side reads only `cwd` until Task 4.

- [ ] **Step 6: Commit**

```bash
git add extension/src/store/ticketSchema.ts extension/src/store/ticketStore.ts extension/src/store/ticketStore.test.ts extension/src/backend.ts
git commit -m "feat: prepare_run gives Engineer and QA a worktree; role writes commit into it

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 3: The guard confines Engineer and QA to the worktree

**Files:**
- Modify: `extension/claude-plugin/hooks/guard-store.sh`
- Create: `extension/src/guardStore.test.ts` — the script run for real over piped payloads
- Modify: `extension/src/claudePlugin.test.ts` — structural

**Interfaces:**
- Consumes: the `PreToolUse` payload shape `{ tool_name, agent_type?, tool_input: { file_path? , command? } }` — `agent_type` is the namespaced agent for a subagent call and absent for the main session (host contract `2026-09-01-codex-and-subagent-identity.md`).
- Produces: a deny (JSON on stdout) for an Engineer or QA write outside `/.foreman-worktrees/`; nothing on stdout for an allow.

**Why the `.foreman` Bash rule must change too:** the existing pattern `*/.foreman*` matches *any* command that mentions `/.foreman-worktrees/`, so the moment a worktree exists every `cd <worktree> && …` would be denied as "touching the store". It is narrowed to `.foreman` not followed by a word character or a hyphen.

- [ ] **Step 1: Failing piped tests**

Create `extension/src/guardStore.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * The guard, run for real: bash reads the payload on stdin exactly as the
 * Claude CLI pipes it. Empty stdout is an allow; a deny is JSON naming the
 * reason. Needs bash and python3 on PATH, which the CLI needs too.
 */
const SCRIPT = path.join(import.meta.dirname, '..', 'claude-plugin', 'hooks', 'guard-store.sh');

type Payload = { tool_name: string; agent_type?: string; tool_input: Record<string, string> };

function decide(payload: Payload): 'allow' | string {
  const out = spawnSync('bash', [SCRIPT], { input: JSON.stringify(payload), encoding: 'utf8' });
  expect(out.status, out.stderr).toBe(0);
  if (!out.stdout.trim()) return 'allow';
  const parsed = JSON.parse(out.stdout) as {
    hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
  };
  expect(parsed.hookSpecificOutput.permissionDecision).toBe('deny');
  return parsed.hookSpecificOutput.permissionDecisionReason;
}

const WT = '/Users/x/code/.foreman-worktrees/app/FM-001';
const WS = '/Users/x/code/app';
const write = (agent: string | undefined, file_path: string): Payload =>
  ({ tool_name: 'Write', ...(agent ? { agent_type: agent } : {}), tool_input: { file_path } });
const bash = (agent: string | undefined, command: string): Payload =>
  ({ tool_name: 'Bash', ...(agent ? { agent_type: agent } : {}), tool_input: { command } });

describe('the worktree rule (Plan 8b)', () => {
  it('lets Engineer write inside the worktree', () => {
    expect(decide(write('foreman:engineer', `${WT}/src/app.js`))).toBe('allow');
    expect(decide({ tool_name: 'Edit', agent_type: 'foreman:engineer', tool_input: { file_path: `${WT}/README.md` } })).toBe('allow');
  });

  it('denies Engineer a write into the workspace, naming the worktree', () => {
    const reason = decide(write('foreman:engineer', `${WS}/src/app.js`));
    expect(reason).toContain('worktree');
    expect(reason).toContain('.foreman-worktrees');
  });

  it('denies a relative path — it would resolve against the workspace cwd', () => {
    expect(decide(write('foreman:engineer', 'src/app.js'))).not.toBe('allow');
  });

  it('applies the QA test-path rule on top: a test file inside passes, source inside does not', () => {
    expect(decide(write('foreman:qa', `${WT}/src/app.test.js`))).toBe('allow');
    expect(decide(write('foreman:qa', `${WT}/src/app.js`))).toContain('QA writes tests');
    expect(decide(write('foreman:qa', `${WS}/src/app.test.js`))).toContain('worktree');
  });

  it('does not bind the main session or BA — the rule is keyed on the role', () => {
    expect(decide(write(undefined, `${WS}/src/app.js`))).toBe('allow');
    expect(decide(write('foreman:ba', `${WS}/notes.md`))).toBe('allow');
  });

  describe('through the shell', () => {
    it('allows a command that cds into the worktree and writes relative to it', () => {
      expect(decide(bash('foreman:engineer', `cd ${WT} && npm test > out.log`))).toBe('allow');
      expect(decide(bash('foreman:engineer', `cd "${WT}" && echo x >> notes.txt`))).toBe('allow');
      expect(decide(bash('foreman:engineer', `cd ${WT}; npm test 2>&1 | tail -20`))).toBe('allow');
    });

    it('allows reads and commands that write nothing', () => {
      expect(decide(bash('foreman:engineer', `cd ${WT} && npm test`))).toBe('allow');
      expect(decide(bash('foreman:engineer', `cat ${WS}/package.json`))).toBe('allow');
      expect(decide(bash('foreman:engineer', 'ls -la'))).toBe('allow');
    });

    it('denies a relative write with no cd into the worktree', () => {
      expect(decide(bash('foreman:engineer', 'npm test > out.log'))).toContain('outside');
      expect(decide(bash('foreman:engineer', `cd ${WS} && echo x > a.txt`))).toContain('outside');
    });

    it('denies an absolute write outside the worktree even after a cd into it', () => {
      expect(decide(bash('foreman:engineer', `cd ${WT} && echo x > ${WS}/README.md`))).toContain('outside');
      expect(decide(bash('foreman:engineer', `cd ${WT} && npm test | tee ~/log.txt`))).toContain('outside');
    });

    it('allows an in-place edit inside the worktree for Engineer, and still refuses it for QA', () => {
      expect(decide(bash('foreman:engineer', `cd ${WT} && sed -i '' 's/a/b/' src/app.js`))).toBe('allow');
      expect(decide(bash('foreman:engineer', `sed -i '' 's/a/b/' src/app.js`))).not.toBe('allow');
      expect(decide(bash('foreman:qa', `cd ${WT} && sed -i '' 's/a/b/' src/app.test.js`))).toContain('in-place');
    });
  });
});

describe('the store rule still holds, and no longer catches worktree paths', () => {
  it('allows a worktree path that merely contains ".foreman-"', () => {
    expect(decide(bash('foreman:engineer', `cd ${WT} && ls`))).toBe('allow');
    expect(decide(bash(undefined, `ls ${WT}`))).toBe('allow');
  });

  it('still denies the store directory through the shell, in every spelling', () => {
    for (const cmd of [
      'cat .foreman/FM-001/ticket.md',
      `ls ${WS}/.foreman`,
      `cat '${WS}/.foreman/FM-001/ticket.md'`,
      `echo x > ${WT}/.foreman/FM-001/ticket.md`,
    ]) {
      expect(decide(bash('foreman:engineer', cmd)), cmd).toContain('store tools');
    }
  });

  it('still denies direct edits to the store, including the worktree copy of it', () => {
    expect(decide(write('foreman:engineer', `${WT}/.foreman/FM-001/impl-notes.md`))).toContain('store');
    expect(decide(write(undefined, `${WS}/.foreman/FM-001/ticket.md`))).toContain('store');
  });

  it('still denies the withheld tools by suffix', () => {
    expect(decide({ tool_name: 'mcp__nimbalyst-foreman__foreman_prepare_run', tool_input: { id: 'FM-001' } }))
      .toContain('human decision');
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test:run -- extension/src/guardStore.test.ts`
Expected: FAIL. In particular `allows a worktree path that merely contains ".foreman-"` fails with `store tools` (the over-broad pattern), and every "denies … outside" test gets `allow`.

- [ ] **Step 3: Narrow the store rule**

In `extension/claude-plugin/hooks/guard-store.sh`, insert after the `qa_bash_offender()` function:

```bash
# Whether a shell command names the store directory: `.foreman` not followed
# by a word character or a hyphen, so `.foreman/`, a bare `.foreman`, and a
# quoted one all match while `.foreman-worktrees/` (Plan 8b) does not.
mentions_store() {
  printf '%s' "$1" | python3 -c "
import re, sys
print('yes' if re.search(r'\.foreman(?![\w-])', sys.stdin.read()) else '')
"
}
```

Then replace the Bash store rule — the block beginning `case "$tool" in` / `Bash)` / `cmd="$(field command)"` through its `esac` — with:

```bash
case "$tool" in
  Bash)
    if [ -n "$(mentions_store "$(field command)")" ]; then
      deny "Tickets are read and written through the Foreman store tools, never through the shell. Use get_ticket, write_impl_notes, or write_test_report."
    fi
    ;;
esac
```

- [ ] **Step 4: Add the worktree rule**

Insert after the `mentions_store()` function:

```bash
# The first shell write target outside the ticket's worktree, or nothing.
#
# Relative targets resolve against the command's own `cd`, if it has one:
# `cd <worktree> && npm test > out.log` is fine, `npm test > out.log` is not,
# because the session's real cwd is the workspace — the host has no way to
# start it anywhere else. An absolute target must carry the marker wherever
# the cd went. In-place editors are allowed only after a cd into the worktree.
worktree_bash_offender() {
  printf '%s' "$1" | python3 -c "
import re, sys

cmd = sys.stdin.read()
MARK = '/.foreman-worktrees/'

m = re.match(r'\s*cd\s+(?:\"([^\"]+)\"|\'([^\']+)\'|(\S+))\s*(?:&&|;)', cmd)
cwd = (m.group(1) or m.group(2) or m.group(3)) if m else ''
inside = MARK in cwd

if re.search(r'\b(sed|perl|ruby)\b[^;|&]*\s-i\b', cmd) or re.search(r'\bdd\b[^;|&]*\bof=', cmd):
    if not inside:
        print('an in-place edit'); raise SystemExit

targets = re.findall(r'>>?\s*(?!&)([^\s;|&<>]+)', cmd)
targets += re.findall(r'\btee\b\s+(?:-a\s+)?([^\s;|&<>]+)', cmd)

for t in targets:
    t = t.strip('\'\"')
    if t == '/dev/null':
        continue
    if t.startswith('/') or t.startswith('~'):
        if MARK not in t:
            print(t); break
    elif not inside:
        print(t); break
"
}
```

Then insert this block **before** the `if [ "$(field agent_type)" = "foreman:qa" ]; then` block:

```bash
# Engineer and QA work in the ticket's worktree (Plan 8b, spec A13). Their
# session's cwd is still the workspace — sendPrompt has no cwd — so the
# boundary is the path: a write whose target is not under
# /.foreman-worktrees/ is denied. Reads are not: an agent that reads the
# workspace copy builds against stale code, and QA catches that. Path-shaped
# and ticket-independent like every other rule here.
agent="$(field agent_type)"
if [ "$agent" = "foreman:engineer" ] || [ "$agent" = "foreman:qa" ]; then
  case "$tool" in
    Write|Edit|NotebookEdit)
      case "$(field file_path)" in
        */.foreman-worktrees/*) ;;
        *)
          deny "Engineer and QA work only inside the ticket's worktree under .foreman-worktrees/ — get_ticket names it. This path is outside it. Write to the worktree's copy of the file, by its full path."
          ;;
      esac
      ;;
    Bash)
      offender="$(worktree_bash_offender "$(field command)")"
      if [ -n "$offender" ]; then
        deny "This command writes to $offender, which is outside the ticket's worktree. Start the command with cd <worktree> && and write only under .foreman-worktrees/."
      fi
      ;;
  esac
fi
```

Order matters and is now: withheld tools → store paths (`Write`/`Edit`) → store mentions (`Bash`) → worktree (Engineer, QA) → QA test paths. The first deny wins; the QA test-path rule runs only for writes already inside the worktree, which is what "still applies on top" means.

- [ ] **Step 5: Run to verify they pass**

Run: `npm run test:run -- extension/src/guardStore.test.ts`
Expected: PASS, 15 tests.

If `denies the store directory … in every spelling` fails on the quoted spelling, the regex lost its lookahead in transit — check the python source in the script still reads `\.foreman(?![\w-])`. If the shell tests fail on `2>&1`, the `(?!&)` in the redirection regex was dropped.

- [ ] **Step 6: Structural assertions**

In `extension/src/claudePlugin.test.ts`, append:

```ts
describe('the guard on the worktree (Plan 8b)', () => {
  it('confines Engineer and QA writes to the worktree marker, by tool and through the shell', () => {
    const script = read('hooks/guard-store.sh');
    expect(script).toContain('/.foreman-worktrees/');
    expect(script).toContain('foreman:engineer');
    expect(script).toContain('worktree_bash_offender');
  });

  // The store rule used to match `*/.foreman*`, which every worktree path
  // satisfies. The piped tests prove the behaviour; this guards the shape.
  it('no longer matches the store by a bare prefix', () => {
    expect(read('hooks/guard-store.sh')).not.toContain('*/.foreman*');
  });
});
```

Run: `npm run test:run -- extension/src/claudePlugin.test.ts` — expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add extension/claude-plugin/hooks/guard-store.sh extension/src/guardStore.test.ts extension/src/claudePlugin.test.ts
git commit -m "feat: guard confines Engineer and QA writes to the worktree; store rule no longer catches worktree paths

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 4: The runner tells the role where to work

**Files:**
- Modify: `extension/src/board/foremanClient.ts` — `prepareRun`
- Modify: `extension/src/board/agentSession.ts` — `promptFor`, `runRole`
- Test: `extension/src/board/foremanClient.test.ts`, `extension/src/board/agentSession.test.ts`

**Interfaces:**
- Consumes: `prepare_run` now answers `{ cwd, worktree?, branch? }` (Task 2).
- Produces:
  ```ts
  // foremanClient.ts
  export interface RunPlace { cwd: string; worktree?: string; branch?: string }
  export function prepareRun(id: string, role: RoleId): Promise<RunPlace>;
  ```
  The Engineer / QA prompt, when a worktree came back:
  `Use the foreman:engineer subagent to implement Foreman ticket FM-001. Work only inside <worktree>. Start every shell command with \`cd <worktree> &&\`.`
  The re-run prompt gets the same two sentences appended. BA's prompt never does.

- [ ] **Step 1: Failing client test**

In `extension/src/board/foremanClient.test.ts`, add `prepareRun` to the import list and append inside `describe('foremanClient', …)`:

```ts
  it('passes the worktree and branch through from prepare_run, and drops anything that is not a string', async () => {
    const callBackendTool = vi.fn(async () => ({
      cwd: '/x/.foreman-worktrees/app/FM-001', worktree: '/x/.foreman-worktrees/app/FM-001', branch: 'foreman/FM-001',
    }));
    setForemanServices({ ai: { callBackendTool } });
    expect(await prepareRun('FM-001', 'engineer')).toEqual({
      cwd: '/x/.foreman-worktrees/app/FM-001', worktree: '/x/.foreman-worktrees/app/FM-001', branch: 'foreman/FM-001',
    });

    const bare = vi.fn(async () => ({ cwd: '/x/app', worktree: null }));
    setForemanServices({ ai: { callBackendTool: bare } });
    expect(await prepareRun('FM-001', 'ba')).toEqual({ cwd: '/x/app' });
  });
```

- [ ] **Step 2: Failing runner tests**

In `extension/src/board/agentSession.test.ts`, add after `withAI()` a variant that answers `prepare_run` with a place:

```ts
/** Like withAI, but the store hands Engineer and QA a worktree. */
function withWorktree(worktree: string) {
  const sendPrompt = vi.fn(async (_options: PromptOptions) => ({ sessionId: 'sess-1', response: 'done' }));
  const callBackendTool = vi.fn(async (name: string, args: Record<string, unknown>) =>
    name === 'foreman.prepare_run' && args.role !== 'ba'
      ? { cwd: worktree, worktree, branch: 'foreman/FM-001' }
      : {});
  setForemanServices({ ai: { callBackendTool, sendPrompt } });
  return sendPrompt;
}
```

and append inside `describe('agentSession', …)`:

```ts
  it('tells Engineer where to work when the store gave it a worktree', async () => {
    const wt = '/x/.foreman-worktrees/app/FM-001';
    const sendPrompt = withWorktree(wt);
    await runRole('engineer', 'FM-001');
    const { prompt } = sendPrompt.mock.calls[0][0];
    expect(prompt).toContain('foreman:engineer');
    expect(prompt).toContain(`Work only inside ${wt}.`);
    expect(prompt).toContain(`Start every shell command with \`cd ${wt} &&\`.`);
  });

  it('tells a re-run Engineer the same', async () => {
    const wt = '/x/.foreman-worktrees/app/FM-001';
    const sendPrompt = withWorktree(wt);
    await runRole('engineer', 'FM-001', { attempt: 1, limit: 3 });
    const { prompt } = sendPrompt.mock.calls[0][0];
    expect(prompt).toContain('QA failed Foreman ticket FM-001 on attempt 1 of 3');
    expect(prompt).toContain(`Work only inside ${wt}.`);
  });

  it('says nothing about a worktree to BA, or when the store gave none', async () => {
    const sendPrompt = withWorktree('/x/.foreman-worktrees/app/FM-001');
    await runRole('ba', 'FM-001');
    expect(sendPrompt.mock.calls[0][0].prompt).not.toContain('Work only inside');

    const plain = withAI();
    await runRole('engineer', 'FM-001');
    expect(plain.mock.calls[0][0].prompt).not.toContain('Work only inside');
  });
```

- [ ] **Step 3: Run to verify they fail**

Run: `npm run test:run -- extension/src/board/foremanClient.test.ts extension/src/board/agentSession.test.ts`
Expected: the client test FAILS (`worktree` and `branch` absent from the result); the two worktree prompt tests FAIL (`Work only inside` missing).

- [ ] **Step 4: Implement the client**

In `extension/src/board/foremanClient.ts`, replace `prepareRun` with:

```ts
/** Where a role's session works. `worktree` and `branch` are present only when the store gave it one. */
export interface RunPlace {
  cwd: string;
  worktree?: string;
  branch?: string;
}

export async function prepareRun(id: string, role: RoleId): Promise<RunPlace> {
  const res = await call<Partial<RunPlace>>('prepare_run', { id, role });
  return {
    cwd: typeof res?.cwd === 'string' ? res.cwd : '',
    ...(typeof res?.worktree === 'string' ? { worktree: res.worktree } : {}),
    ...(typeof res?.branch === 'string' ? { branch: res.branch } : {}),
  };
}
```

- [ ] **Step 5: Implement the prompt**

In `extension/src/board/agentSession.ts`, replace `promptFor` with:

```ts
/**
 * The sentence that summons a role. The re-run form names the failure so
 * Engineer reads the report first. When the store gave the role a worktree
 * the prompt says so — the rubric also reads it from `get_ticket`, and the
 * guard enforces it; the prompt is the first of three ways the role learns
 * where to work, not the only one.
 */
function promptFor(role: RoleId, ticketId: string, opts: RunOptions, worktree?: string): string {
  const { agent, verb } = ROLES[role];
  let prompt: string;
  if (role === 'engineer' && opts.attempt && opts.attempt > 0) {
    const limit = opts.limit ?? 3;
    prompt = `QA failed Foreman ticket ${ticketId} on attempt ${opts.attempt} of ${limit}. Use the ${agent} subagent to fix it.`;
  } else {
    prompt = `Use the ${agent} subagent to ${verb} Foreman ticket ${ticketId}.`;
  }
  if (worktree) {
    prompt += ` Work only inside ${worktree}. Start every shell command with \`cd ${worktree} &&\`.`;
  }
  return prompt;
}
```

In `runRole`, change

```ts
  await prepareRun(ticketId, role);
```

to

```ts
  const place = await prepareRun(ticketId, role);
```

and the `prompt:` line to

```ts
      prompt: promptFor(role, ticketId, opts, place.worktree),
```

- [ ] **Step 6: Run to verify they pass**

Run: `npm run test:run -- extension/src/board/foremanClient.test.ts extension/src/board/agentSession.test.ts`
Expected: PASS.

Run: `npm run typecheck > /tmp/tc.log 2>&1; echo "typecheck=$?"` — expected `0`.

- [ ] **Step 7: Commit**

```bash
git add extension/src/board/foremanClient.ts extension/src/board/foremanClient.test.ts extension/src/board/agentSession.ts extension/src/board/agentSession.test.ts
git commit -m "feat: the prompt names the worktree the store gave the role

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---
