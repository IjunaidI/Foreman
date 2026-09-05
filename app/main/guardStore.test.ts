// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * The guard, run for real: bash reads the payload on stdin exactly as the
 * Claude CLI pipes it, with FOREMAN_ROLE and FOREMAN_WORKTREE in the env
 * exactly as Foreman's runner spawns it. Empty stdout is an allow; a deny is
 * JSON naming the reason. Needs bash and python3 on PATH, which the CLI needs
 * too.
 */
// One process per decision, but a case with twenty decisions needs more than 5 s under a full run.
vi.setConfig({ testTimeout: 30_000 });

const SCRIPT = path.join(import.meta.dirname, '..', 'claude-plugin', 'hooks', 'guard-store.sh');

type Payload = { tool_name: string; agent_type?: string; cwd?: string; tool_input: Record<string, string> };
type Env = { FOREMAN_ROLE?: string; FOREMAN_WORKTREE?: string };

function decide(payload: Payload, env: Env = {}): 'allow' | string {
  const { FOREMAN_ROLE: _r, FOREMAN_WORKTREE: _w, ...clean } = process.env;
  const out = spawnSync('bash', [SCRIPT], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...clean, ...env } as NodeJS.ProcessEnv,
  });
  expect(out.status, out.stderr).toBe(0);
  if (!out.stdout.trim()) return 'allow';
  const parsed = JSON.parse(out.stdout) as {
    hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string };
  };
  expect(parsed.hookSpecificOutput.permissionDecision).toBe('deny');
  return parsed.hookSpecificOutput.permissionDecisionReason;
}

// Paths that do not exist: realpath resolves what it can and keeps the rest.
const WT = '/Users/x/code/.foreman-worktrees/app/FM-001';
const OTHER = '/Users/x/code/.foreman-worktrees/app/FM-002';
const WS = '/Users/x/code/app';
const ENG: Env = { FOREMAN_ROLE: 'engineer', FOREMAN_WORKTREE: WT };
const QA: Env = { FOREMAN_ROLE: 'qa', FOREMAN_WORKTREE: WT };

const write = (file_path: string, tool = 'Write', cwd = WT): Payload => ({ tool_name: tool, cwd, tool_input: { file_path } });
const bash = (command: string, cwd = WT): Payload => ({ tool_name: 'Bash', cwd, tool_input: { command } });

describe('the worktree rule (Plan 8b)', () => {
  it('lets Engineer write inside the worktree, by absolute or relative path', () => {
    expect(decide(write(`${WT}/src/app.js`), ENG)).toBe('allow');
    expect(decide(write(`${WT}/README.md`, 'Edit'), ENG)).toBe('allow');
    expect(decide(write('src/app.js'), ENG)).toBe('allow');
    expect(decide(write('./src/app.js'), ENG)).toBe('allow');
  });

  it('denies Engineer a write into the project, naming the worktree', () => {
    const reason = decide(write(`${WS}/src/app.js`), ENG);
    expect(reason).toContain(WT);
    expect(reason).toContain('outside');
  });

  it('denies a write into another ticket\'s worktree — the rule is exact, not a marker', () => {
    expect(decide(write(`${OTHER}/src/app.js`), ENG)).toContain('outside');
  });

  it('resolves a relative path against the payload cwd, and .. cannot escape', () => {
    expect(decide(write('src/app.js', 'Write', WS), ENG)).toContain('outside');
    expect(decide(write('../FM-002/src/app.js'), ENG)).toContain('outside');
    expect(decide(write('~/notes.md'), ENG)).toContain('outside');
  });

  it('applies the QA test-path rule on top: a test file inside passes, source inside does not', () => {
    expect(decide(write(`${WT}/src/app.test.js`), QA)).toBe('allow');
    expect(decide(write(`${WT}/src/app.js`), QA)).toContain('QA writes tests');
    expect(decide(write(`${WS}/src/app.test.js`), QA)).toContain('outside');
  });

  it('does not apply when the store gave no worktree', () => {
    expect(decide(write(`${WS}/src/app.js`), { FOREMAN_ROLE: 'engineer' })).toBe('allow');
    expect(decide(write(`${WS}/notes.md`, 'Write', WS))).toBe('allow');
  });

  describe('through the shell', () => {
    it('allows a relative write — the cwd is the worktree', () => {
      expect(decide(bash('npm test > out.log'), ENG)).toBe('allow');
      expect(decide(bash('echo x >> notes.txt'), ENG)).toBe('allow');
      expect(decide(bash('npm test 2>&1 | tail -20'), ENG)).toBe('allow');
      expect(decide(bash('cat > src/new.js <<EOF\nexport {};\nEOF'), ENG)).toBe('allow');
    });

    it('allows reads and commands that write nothing', () => {
      expect(decide(bash('npm test'), ENG)).toBe('allow');
      expect(decide(bash(`cat ${WS}/package.json`), ENG)).toBe('allow');
      expect(decide(bash('ls -la'), ENG)).toBe('allow');
      expect(decide(bash('npm test > /dev/null'), ENG)).toBe('allow');
    });

    it('honours a leading cd, absolute or relative', () => {
      expect(decide(bash(`cd ${WT} && npm test > out.log`), ENG)).toBe('allow');
      expect(decide(bash(`cd "${WT}/src" && echo x > a.js`), ENG)).toBe('allow');
      expect(decide(bash('cd src && echo x > a.js'), ENG)).toBe('allow');
      expect(decide(bash(`cd ${WS} && echo x > a.txt`), ENG)).toContain('outside');
      expect(decide(bash('cd ../FM-002 && echo x > a.txt'), ENG)).toContain('outside');
      expect(decide(bash('cd .. && echo x > a.txt'), ENG)).toContain('outside');
    });

    it('denies an absolute write outside the worktree, including through tee', () => {
      expect(decide(bash(`echo x > ${WS}/README.md`), ENG)).toContain('outside');
      expect(decide(bash('npm test | tee ~/log.txt'), ENG)).toContain('outside');
      expect(decide(bash(`echo x > ${OTHER}/a.txt`), ENG)).toContain('outside');
    });

    it('allows an in-place edit inside the worktree for Engineer, refuses it elsewhere, and still refuses it for QA', () => {
      expect(decide(bash("sed -i '' 's/a/b/' src/app.js"), ENG)).toBe('allow');
      expect(decide(bash(`cd ${WS} && sed -i '' 's/a/b/' src/app.js`), ENG)).toContain('in-place');
      expect(decide(bash("sed -i '' 's/a/b/' src/app.test.js"), QA)).toContain('in-place');
    });
  });

  describe('git', () => {
    it('denies Engineer and QA a git command that moves refs or the tree', () => {
      for (const cmd of [
        'git commit -am "wip"',
        'git checkout main',
        'git switch -c other',
        'git reset --hard HEAD~1',
        'git stash',
        'git push origin HEAD',
        'git branch -D foreman/FM-001',
        `cd ${WT} && git add -A && git commit -m x`,
        'npm test && git checkout .',
        'git -C /Users/x/code/app commit -m x',
      ]) {
        expect(decide(bash(cmd), ENG), cmd).toContain('never run git');
        expect(decide(bash(cmd), QA), cmd).toContain('never run git');
      }
    });

    // Seen live (Plan 12): the space inside the quoted -c value ended the
    // option matcher before `commit`, and an Engineer committed its own work.
    it('sees through quoted option values with spaces', () => {
      const cmd = 'git add -A && git -c user.email="a@b.c" -c user.name="Mohammad Junaid" commit -q -F - <<\'EOF\'\nFM-001: x\nEOF';
      expect(decide(bash(cmd), ENG)).toMatch(/git commit/);
      expect(decide(bash("git -c core.pager='less -R' log --oneline"), ENG)).toBe('allow');
    });

    it('allows reading git', () => {
      for (const cmd of ['git status', 'git diff', 'git log --oneline -5', 'git show HEAD', 'git blame src/app.js', 'git branch --show-current', 'git diff > /dev/null']) {
        expect(decide(bash(cmd), ENG), cmd).toBe('allow');
      }
    });

    it('does not apply outside a worktree run', () => {
      expect(decide(bash('git commit -m x'), { FOREMAN_ROLE: 'engineer' })).toBe('allow');
      expect(decide(bash('git commit -m x', WS))).toBe('allow');
    });
  });
});

describe('the store rule still holds, and no longer catches worktree paths', () => {
  it('allows a worktree path that merely contains ".foreman-"', () => {
    expect(decide(bash(`cd ${WT} && ls`), ENG)).toBe('allow');
    expect(decide(bash(`ls ${WT}`, WS))).toBe('allow');
  });

  it('still denies the store directory through the shell, in every spelling', () => {
    for (const cmd of [
      'cat .foreman/FM-001/ticket.md',
      `ls ${WS}/.foreman`,
      `cat '${WS}/.foreman/FM-001/ticket.md'`,
      `echo x > ${WT}/.foreman/FM-001/ticket.md`,
    ]) {
      expect(decide(bash(cmd), ENG), cmd).toContain('store tools');
    }
  });

  it('still denies direct edits to the store, including the worktree copy of it', () => {
    expect(decide(write(`${WT}/.foreman/FM-001/impl-notes.md`), ENG)).toContain('store');
    expect(decide(write(`${WS}/.foreman/FM-001/ticket.md`, 'Write', WS))).toContain('store');
  });

  it('still denies the withheld tools by suffix', () => {
    expect(decide({ tool_name: 'mcp__foreman__prepare_run', tool_input: { id: 'FM-001' } }))
      .toContain('human decision');
  });
});
