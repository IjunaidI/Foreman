// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTools, TOOL_DESCRIPTORS, WITHHELD_FROM_AGENTS, MUTATING } from './tools';

async function start() {
  const root = await mkdtemp(path.join(tmpdir(), 'foreman-be-'));
  const mod = { methods: createTools(root) };
  return { root, mod };
}

describe('the tool table', () => {
  it('exposes a method for every registered tool name', async () => {
    const { root, mod } = await start();
    for (const t of TOOL_DESCRIPTORS) {
      expect(typeof mod.methods[t.name as keyof typeof mod.methods]).toBe('function');
    }
    await rm(root, { recursive: true, force: true });
  });

  it('answers every withheld tool too, because the board must reach them', async () => {
    const { root, mod } = await start();
    for (const name of WITHHELD_FROM_AGENTS) {
      expect(typeof mod.methods[name]).toBe('function');
    }
    await rm(root, { recursive: true, force: true });
  });

  it('marks every write as mutating and the three reads as not', () => {
    const reads = TOOL_DESCRIPTORS.map((t) => t.name).filter((n) => !MUTATING.has(n));
    expect(reads.sort()).toEqual(['get_run_log', 'get_ticket', 'list_tickets']);
  });

  it('names the tools the roles plan must deny to agents', () => {
    expect([...WITHHELD_FROM_AGENTS].sort()).toEqual(
      ['advance_stage', 'answer_question', 'finish_run', 'prepare_run', 'recall_ticket', 'send_message', 'set_design_gate']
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

  it('withholds the five human decisions and the two run bookkeeping tools', () => {
    expect([...WITHHELD_FROM_AGENTS]).toEqual([
      'answer_question', 'set_design_gate', 'recall_ticket', 'send_message', 'advance_stage',
      'prepare_run', 'finish_run',
    ]);
  });

  it('declares reply on write_requirements and send_message as the person\'s verb (Plan 12)', () => {
    const req = TOOL_DESCRIPTORS.find((t) => t.name === 'write_requirements')!;
    const props = (req.inputSchema as { properties: Record<string, unknown> }).properties;
    expect(props.reply).toBeDefined();
    const send = TOOL_DESCRIPTORS.find((t) => t.name === 'send_message')!;
    expect(send.inputSchema.required).toEqual(['id', 'text']);
    expect(MUTATING.has('send_message')).toBe(true);
  });

  it('declares effort on write_requirements, with the three values in its description', () => {
    const tool = TOOL_DESCRIPTORS.find((t) => t.name === 'write_requirements')!;
    const props = (tool.inputSchema as { properties: Record<string, { description: string }> }).properties;
    expect(props.effort).toBeDefined();
    for (const v of ['small', 'standard', 'full']) expect(props.effort.description).toContain(v);
  });

  it('does not let create_ticket set effort — the person never picks', () => {
    const tool = TOOL_DESCRIPTORS.find((t) => t.name === 'create_ticket')!;
    const props = (tool.inputSchema as { properties: Record<string, unknown> }).properties;
    expect(props.effort).toBeUndefined();
  });
});

describe('write_requirements and effort', () => {
  it('passes effort through to the store, which raises it to fit', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'Fix readme', summary: '' });
    await mod.methods.write_requirements({
      id,
      completeness: 'complete',
      effort: 'small',
      criteria: Array.from({ length: 5 }, (_, i) => ({
        id: `AC-${i + 1}`, text: `c${i}`, status: 'not_verified' as const,
      })),
    });
    // The handlers' return types are inferred from the store, so no cast is needed.
    const rec = await mod.methods.get_ticket({ id });
    expect(rec.requirements?.effort).toBe('standard');
    expect(rec.requirements?.effort_declared).toBe('small');
    await rm(root, { recursive: true, force: true });
  });
});

describe('run bookkeeping tools', () => {
  it('prepare_run answers where the role works and finish_run closes it', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'Fix readme', summary: '' });
    const prepared = await mod.methods.prepare_run({ id, role: 'engineer' });
    expect(prepared).toEqual({ cwd: root });
    expect((await mod.methods.get_ticket({ id })).ticket.run?.role).toBe('engineer');
    await mod.methods.finish_run({ id, session_id: 'sess-1' });
    const rec = await mod.methods.get_ticket({ id });
    expect(rec.ticket.run).toBeUndefined();
    expect(rec.ticket.runs?.[0].session_id).toBe('sess-1');
    await rm(root, { recursive: true, force: true });
  });

  it('finish_run leaves updated alone, unless the run was orphaned', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'x', summary: '' });
    const before = (await mod.methods.get_ticket({ id })).ticket.updated;
    await mod.methods.prepare_run({ id, role: 'qa' });
    await mod.methods.finish_run({ id });
    expect((await mod.methods.get_ticket({ id })).ticket.updated).toBe(before);
    await mod.methods.prepare_run({ id, role: 'qa' });
    await new Promise((r) => setTimeout(r, 5));
    await mod.methods.finish_run({ id, orphaned: true });
    expect((await mod.methods.get_ticket({ id })).ticket.updated > before).toBe(true);
    await rm(root, { recursive: true, force: true });
  });

  it('prepare_run requires a role', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'x', summary: '' });
    await expect(mod.methods.prepare_run({ id })).rejects.toThrow(/role/);
    await rm(root, { recursive: true, force: true });
  });
});

describe('get_run_log', () => {
  it('is registered, reports no run and no events for a fresh ticket, and is not withheld', async () => {
    const { root, mod } = await start();
    const { id } = await mod.methods.create_ticket({ title: 'x', summary: '' });
    const log = await mod.methods.get_run_log({ id });
    expect(log).toEqual({ role: null, running: false, events: [] });
    expect(WITHHELD_FROM_AGENTS).not.toContain('get_run_log');
    await rm(root, { recursive: true, force: true });
  });
});
