import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseFrontmatter } from './store/frontmatter';
import { WITHHELD_FROM_AGENTS } from './backend';
import { BA_MCP_TOOLS, BA_NATIVE_TOOLS } from './board/agentTools';

const PLUGIN = path.join(import.meta.dirname, '..', 'claude-plugin');
const read = (rel: string) => readFileSync(path.join(PLUGIN, rel), 'utf8');

function grantedTools(): string[] {
  const { data } = parseFrontmatter<{ tools?: string }>(read('agents/ba.md'));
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
    const script = read('hooks/guard-store.sh');
    for (const withheld of WITHHELD_FROM_AGENTS) {
      expect(script, `guard must name ${withheld}`).toContain(withheld);
    }
  });

  it('denies direct edits to the store', () => {
    expect(read('hooks/guard-store.sh')).toContain('.foreman/');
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

  it('is contributed by the extension manifest', () => {
    const manifest = JSON.parse(
      readFileSync(path.join(import.meta.dirname, '..', 'manifest.json'), 'utf8')
    ) as { contributions: { claudePlugin?: { path: string } } };
    expect(manifest.contributions.claudePlugin?.path).toBe('claude-plugin');
  });
});
