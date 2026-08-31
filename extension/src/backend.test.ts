import { describe, it, expect, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { activate, TOOL_DESCRIPTORS, WITHHELD_FROM_AGENTS } from './backend';

async function start() {
  const root = await mkdtemp(path.join(tmpdir(), 'foreman-be-'));
  type ToolArg = Array<{ name: string; description?: string; inputSchema?: unknown }>;
  const registerMcpTools = vi.fn(async (_tools: ToolArg) => ({ registered: [] as string[] }));
  const mod = await activate({
    services: {
      workspacePath: root,
      extensionPath: '/ext',
      dataDir: path.join(root, '.data'),
      log: () => {},
      registerMcpTools,
    },
  });
  return { root, mod, registerMcpTools };
}

describe('backend module', () => {
  it('registers every declared tool', async () => {
    const { root, registerMcpTools } = await start();
    const registered = (registerMcpTools.mock.calls[0]?.[0] ?? []).map((t) => t.name);
    expect(registered.sort()).toEqual(TOOL_DESCRIPTORS.map((t) => t.name).sort());
    await rm(root, { recursive: true, force: true });
  });

  it('exposes a method for every registered tool name', async () => {
    const { root, mod } = await start();
    for (const t of TOOL_DESCRIPTORS) {
      expect(typeof mod.methods[t.name as keyof typeof mod.methods]).toBe('function');
    }
    await rm(root, { recursive: true, force: true });
  });

  it('registers the withheld tools too, because the panel must reach them', async () => {
    const { root, registerMcpTools } = await start();
    const registered = (registerMcpTools.mock.calls[0]?.[0] ?? []).map((t) => t.name);
    for (const name of WITHHELD_FROM_AGENTS) {
      expect(registered).toContain(name);
    }
    await rm(root, { recursive: true, force: true });
  });

  it('names exactly the four tools the roles plan must deny to agents', () => {
    expect([...WITHHELD_FROM_AGENTS].sort()).toEqual(
      ['advance_stage', 'answer_question', 'recall_ticket', 'set_design_gate']
    );
  });

  it('creates and lists a ticket end to end', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'Add export', summary: 'Export it.' });
    const { tickets } = await mod.methods.list_tickets();
    expect(tickets).toHaveLength(1);
    expect(tickets[0].ticket.id).toBe(id);
    await rm(root, { recursive: true, force: true });
  });

  it('surfaces a store error as a thrown error rather than a silent success', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.get_ticket({ id: 'FM-999' })).rejects.toThrow();
    await rm(root, { recursive: true, force: true });
  });
});

describe('write_impl_notes', () => {
  it('requires an id', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.write_impl_notes({ covers: ['AC-1'] }))
      .rejects.toThrow(/id is required/);
    await rm(root, { recursive: true, force: true });
  });

  it('requires at least one covered criterion', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.write_impl_notes({ id: 'FM-001', covers: [] }))
      .rejects.toThrow(/covers/i);
    await rm(root, { recursive: true, force: true });
  });
});

describe('write_test_report', () => {
  it('requires an id', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.write_test_report({ verdict: 'PASS', results: [] }))
      .rejects.toThrow(/id is required/);
    await rm(root, { recursive: true, force: true });
  });

  it('rejects a verdict outside the QA set', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.write_test_report({ id: 'FM-001', verdict: 'LGTM', results: [] }))
      .rejects.toThrow(/verdict must be/i);
    await rm(root, { recursive: true, force: true });
  });

  // The gate an agent must never be able to give itself.
  it('rejects a waiver from an agent', async () => {
    const { root, mod } = await start();
    await expect(mod.methods.write_test_report({ id: 'FM-001', verdict: 'WAIVED', results: [] }))
      .rejects.toThrow(/verdict must be/i);
    await rm(root, { recursive: true, force: true });
  });
});

describe('the registered tool set', () => {
  it('registers the two role tools', () => {
    const names = TOOL_DESCRIPTORS.map((t) => t.name);
    expect(names).toContain('write_impl_notes');
    expect(names).toContain('write_test_report');
  });

  it('still withholds exactly the four human decisions', () => {
    expect([...WITHHELD_FROM_AGENTS]).toEqual([
      'answer_question', 'set_design_gate', 'recall_ticket', 'advance_stage',
    ]);
  });
});
