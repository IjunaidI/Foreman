import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parseFrontmatter } from './store/frontmatter';
import { WITHHELD_FROM_AGENTS } from './tools';
import { ROLES, allowedTools, mcpToolName } from './session/roles';

const BA_MCP_TOOLS = ROLES.ba.storeTools.map(mcpToolName);
const BA_NATIVE_TOOLS = ROLES.ba.natives;
const ENGINEER_MCP_TOOLS = ROLES.engineer.storeTools.map(mcpToolName);
const ENGINEER_NATIVE_TOOLS = ROLES.engineer.natives;
const QA_MCP_TOOLS = ROLES.qa.storeTools.map(mcpToolName);
const QA_NATIVE_TOOLS = ROLES.qa.natives;

const PLUGIN = path.join(import.meta.dirname, '..', 'claude-plugin');
const read = (rel: string) => readFileSync(path.join(PLUGIN, rel), 'utf8');
/** The guard is a shell wrapper over a python file; structural checks read both. */
const guard = () => read('hooks/guard-store.sh') + read('hooks/guard-store.py');

function grantedTools(agent = 'ba'): string[] {
  const { data } = parseFrontmatter<{ tools?: string }>(read(`agents/${agent}.md`));
  return (data.tools ?? '').split(',').map((t) => t.trim()).filter(Boolean);
}

describe('the BA subagent allowlist', () => {
  // This is the gate's integrity. Asserting on what registerMcpTools received
  // would prove nothing — every tool is registered. What matters is that BA was
  // never granted these.
  it('grants BA none of the human-only tools', () => {
    const granted = grantedTools();
    for (const withheld of WITHHELD_FROM_AGENTS) {
      const offender = granted.find((g) => g === withheld || g.endsWith(withheld));
      expect(offender, `BA must not be granted ${withheld}`).toBeUndefined();
    }
  });

  it('grants BA no way to write source — it is read-only per spec section 4', () => {
    const granted = grantedTools();
    for (const write of ['Edit', 'Write', 'NotebookEdit', 'Bash']) {
      expect(granted).not.toContain(write);
    }
  });

  it('grants BA exactly the store tools a session actually sees', () => {
    const granted = grantedTools();
    for (const tool of BA_MCP_TOOLS) expect(granted).toContain(tool);
  });

  it('grants BA the read tools it needs for repo context', () => {
    const granted = grantedTools();
    for (const tool of BA_NATIVE_TOOLS) expect(granted).toContain(tool);
  });

  it('names BA so the Task tool can address it', () => {
    const { data } = parseFrontmatter<{ name?: string }>(read('agents/ba.md'));
    expect(data.name).toBe('ba');
  });
});

describe('the PreToolUse guard', () => {
  it('denies every withheld tool by name', () => {
    const script = guard();
    for (const withheld of WITHHELD_FROM_AGENTS) {
      expect(script, `guard must name ${withheld}`).toContain(withheld);
    }
  });

  it('denies direct edits to the store', () => {
    expect(guard()).toContain('.foreman/');
  });

  it('wires the guard on both the file-write and MCP surfaces', () => {
    const hooks = JSON.parse(read('hooks/hooks.json')) as {
      hooks: { PreToolUse: Array<{ matcher: string }> };
    };
    const matchers = hooks.hooks.PreToolUse.map((h) => h.matcher);
    expect(matchers).toContain('Edit|Write|NotebookEdit');
    expect(matchers.some((m) => m.startsWith('mcp__'))).toBe(true);
  });
});

describe('the plugin contribution', () => {
  it('declares itself as the foreman plugin', () => {
    const plugin = JSON.parse(read('.claude-plugin/plugin.json')) as { name: string };
    expect(plugin.name).toBe('foreman');
  });

});

describe.each([
  ['engineer', ENGINEER_MCP_TOOLS, ENGINEER_NATIVE_TOOLS],
  ['qa', QA_MCP_TOOLS, QA_NATIVE_TOOLS],
] as const)('the %s subagent allowlist', (agent, mcpTools, nativeTools) => {
  it('grants none of the human-only tools', () => {
    const granted = grantedTools(agent);
    for (const withheld of WITHHELD_FROM_AGENTS) {
      const offender = granted.find((g) => g === withheld || g.endsWith(withheld));
      expect(offender, `${agent} must not be granted ${withheld}`).toBeUndefined();
    }
  });

  it('grants exactly the store tools a session actually sees', () => {
    const granted = grantedTools(agent);
    for (const tool of mcpTools) expect(granted).toContain(tool);
  });

  it('grants the native tools the role needs', () => {
    const granted = grantedTools(agent);
    for (const tool of nativeTools) expect(granted).toContain(tool);
  });

  it('names itself so the Task tool can address it', () => {
    const { data } = parseFrontmatter<{ name?: string }>(read(`agents/${agent}.md`));
    expect(data.name).toBe(agent);
  });
});

describe('the role boundary between agents', () => {
  it('gives no agent a tool that belongs to another role', () => {
    expect(grantedTools('engineer').join(',')).not.toContain('write_requirements');
    expect(grantedTools('engineer').join(',')).not.toContain('write_test_report');
    expect(grantedTools('qa').join(',')).not.toContain('write_requirements');
    expect(grantedTools('qa').join(',')).not.toContain('write_impl_notes');
    expect(grantedTools('ba').join(',')).not.toContain('write_impl_notes');
    expect(grantedTools('ba').join(',')).not.toContain('write_test_report');
  });

  // QA marking its own tests green by editing the code under test.
  it('does not let QA edit existing source surgically', () => {
    expect(grantedTools('qa')).not.toContain('Edit');
  });
});

describe('the guard on QA', () => {
  // Task 1 established that agent_type carries the namespaced agent name for a
  // subagent call and is absent for the main session.
  it('scopes QA writes by the calling agent', () => {
    const script = guard();
    expect(script).toContain('agent_type');
    expect(script).toContain('foreman:qa');
  });

  // Found live: the path rule matched only Write|Edit|NotebookEdit, so a QA
  // agent could redirect into source through the shell — the same bypass a
  // heredoc gave around the .foreman/ rule.
  it('closes the shell route around that scope', () => {
    expect(guard()).toContain('qa_bash_offender');
  });
});

describe('the guard on Bash', () => {
  it('is wired to the Bash surface', () => {
    const hooks = JSON.parse(read('hooks/hooks.json')) as {
      hooks: { PreToolUse: Array<{ matcher: string }> };
    };
    expect(hooks.hooks.PreToolUse.map((h) => h.matcher)).toContain('Bash');
  });

  it('reads the command out of the payload', () => {
    expect(guard()).toContain('command');
  });
});

describe.each(['ba', 'engineer', 'qa'] as const)('the %s rubric', (agent) => {
  // A rubric that has lost its depth section would quietly make every ticket
  // full again. Naming all three values is the cheapest guard against that.
  it('names every effort level, so its depth section cannot silently vanish', () => {
    const text = read(`agents/${agent}.md`);
    for (const effort of ['small', 'standard', 'full']) {
      expect(text, `${agent}.md must mention ${effort}`).toContain(`\`${effort}\``);
    }
  });

  // Shipped drift: engineer.md and qa.md told every agent "this repo uses
  // npm run test:run", which is true of Foreman and false of every project a
  // person actually opens. The rubric must point at the project's own scripts.
  it("does not name Foreman's own npm scripts as the project's", () => {
    const text = read(`agents/${agent}.md`);
    expect(text).not.toMatch(/test:run/);
    expect(text).not.toMatch(/npm run typecheck/);
  });
});

describe.each(['ba', 'engineer', 'qa'] as const)('the %s agent and the runner agree', (role) => {
  it('grants in its frontmatter exactly what the runner allows', () => {
    expect(new Set(grantedTools(role))).toEqual(new Set(allowedTools(role)));
  });
});

describe('the plugin after the move', () => {
  it('names only the foreman MCP server anywhere', () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]
      );
    for (const f of walk(PLUGIN)) {
      const servers = [...readFileSync(f, 'utf8').matchAll(/mcp__([a-z0-9-]+)__/g)].map((m) => m[1]);
      expect(new Set(servers), f).toEqual(new Set(servers.length ? ['foreman'] : []));
    }
  });

  it('keys the QA rule on FOREMAN_ROLE as well as agent_type', () => {
    const text = guard();
    expect(text).toContain("FOREMAN_ROLE");
    expect(text).toMatch(/agent_type[^\n]*foreman:qa[^\n]* or [^\n]*role/);
    expect(text).toContain("os.environ.get('FOREMAN_ROLE'");
  });
});

describe('the guard on the worktree (Plan 8b)', () => {
  it('confines Engineer and QA writes to FOREMAN_WORKTREE, by tool and through the shell', () => {
    const script = guard();
    expect(script).toContain('FOREMAN_WORKTREE');
    expect(script).toContain('worktree_bash_offender');
    expect(script).toContain('git_offender');
  });

  // The store rule used to match `*/.foreman*`, which every worktree path
  // satisfies. The piped tests prove the behaviour; this guards the shape.
  it('no longer matches the store by a bare prefix', () => {
    expect(guard()).not.toContain('*/.foreman*');
    expect(guard()).toContain('mentions_store');
  });
});

describe.each(['engineer', 'qa'] as const)('the %s rubric and the worktree (Plan 8b)', (agent) => {
  it('tells the role where it works and that the store commits for it', () => {
    const text = read(`agents/${agent}.md`);
    expect(text).toContain('## Where you work');
    expect(text).toContain('`worktree`');
    expect(text).toMatch(/never run git/);
    expect(text).toContain('lockfile');
  });
});

describe('the engineer rubric and a moved main (Plan 9)', () => {
  it('tells Engineer how a merge conflict is resolved and who commits it', () => {
    const text = read('agents/engineer.md');
    expect(text).toContain('## When main moved');
    expect(text).toContain('<<<<<<<');
    expect(text).toContain('write_impl_notes');
  });
});
