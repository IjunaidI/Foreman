// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { handleCall, isMutating } from './ipc';
import { createTools } from './tools';

async function withTools<T>(fn: (tools: ReturnType<typeof createTools>) => Promise<T>): Promise<T> {
  const root = await mkdtemp(path.join(tmpdir(), 'foreman-ipc-'));
  try {
    return await fn(createTools(root));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe('handleCall', () => {
  it('returns a store error as a value, not a rejection', async () => {
    await withTools(async (tools) => {
      const env = await handleCall(tools, {}, 'get_ticket', {});
      expect(env).toEqual({ ok: false, error: 'id is required' });
    });
  });

  it('names an unknown tool', async () => {
    await withTools(async (tools) => {
      expect(await handleCall(tools, {}, 'nope', {})).toEqual({ ok: false, error: 'Unknown tool: nope' });
    });
  });

  it('routes to an extra handler with its args', async () => {
    await withTools(async (tools) => {
      const start_run = vi.fn(async (a: Record<string, unknown>) => ({ started: true, got: a }));
      const env = await handleCall(tools, { start_run }, 'start_run', { role: 'ba', id: 'FM-001' });
      expect(env).toEqual({ ok: true, value: { started: true, got: { role: 'ba', id: 'FM-001' } } });
    });
  });

  it('answers a store tool', async () => {
    await withTools(async (tools) => {
      const env = await handleCall(tools, {}, 'create_ticket', { title: 'x', summary: '' });
      expect(env).toEqual({ ok: true, value: { id: 'FM-001' } });
    });
  });
});

describe('isMutating', () => {
  it('is true for writes and false for reads', () => {
    expect(isMutating('create_ticket')).toBe(true);
    expect(isMutating('set_design_gate')).toBe(true);
    expect(isMutating('list_tickets')).toBe(false);
    expect(isMutating('get_ticket')).toBe(false);
    expect(isMutating('get_run_log')).toBe(false);
    expect(isMutating('start_run')).toBe(false);
  });
});
