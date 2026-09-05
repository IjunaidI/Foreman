// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { roleToolDefinitions, createRoleServer } from './server';
import { ROLES } from './roles';
import { TOOL_DESCRIPTORS, type ToolTable } from '../tools';

function fakeTools(over: Partial<Record<string, (a: unknown) => Promise<unknown>>> = {}): ToolTable {
  const t: Record<string, (a: unknown) => Promise<unknown>> = {
    list_tickets: async () => ({ tickets: [] }),
    get_ticket: async () => ({ ticket: { id: 'FM-001' } }),
    write_requirements: async () => ({ ok: true }),
    ask_question: async () => ({ question_id: 'Q-1' }),
    write_impl_notes: async () => ({ ok: true }),
    write_test_report: async () => ({ ok: true }),
    ...over,
  };
  return t as unknown as ToolTable;
}

describe('roleToolDefinitions', () => {
  it('exposes exactly the role\'s store tools, in order', () => {
    for (const role of ['ba', 'engineer', 'qa'] as const) {
      expect(roleToolDefinitions(role, fakeTools()).map((d) => d.name)).toEqual([...ROLES[role].storeTools]);
    }
  });

  it('answers a call with the table\'s JSON', async () => {
    const defs = roleToolDefinitions('ba', fakeTools());
    const r = await defs.find((d) => d.name === 'get_ticket')!.handler({ id: 'FM-001' });
    expect(r.isError).toBeUndefined();
    expect(JSON.parse(r.content[0].text)).toEqual({ ticket: { id: 'FM-001' } });
  });

  it('turns a store error into an isError result with the message, not a throw', async () => {
    const write = vi.fn(async () => { throw new Error('A blocked ticket needs a reason.'); });
    const defs = roleToolDefinitions('ba', fakeTools({ write_requirements: write }));
    const r = await defs.find((d) => d.name === 'write_requirements')!.handler({ id: 'FM-001', completeness: 'blocked', criteria: [] });
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toBe('A blocked ticket needs a reason.');
  });

  it('describes each tool with the descriptor the board registers', () => {
    const defs = roleToolDefinitions('qa', fakeTools());
    expect(defs.find((d) => d.name === 'write_test_report')!.description).toMatch(/verdict/);
  });
});

describe('createRoleServer', () => {
  it('is named foreman, so tools are mcp__foreman__<name>', () => {
    expect(createRoleServer('qa', fakeTools()).name).toBe('foreman');
  });
});

describe('the server\'s shapes and the descriptors agree (Plan 12)', () => {
  // The MCP schema is the contract the agent reads, and zod strips any key it
  // does not name. Seen live: `reply` was in the descriptor and not in the
  // shape, so three BA runs sent a reply that never reached the store.
  it('names in every role\'s shape exactly the properties the descriptor declares', () => {
    const seen = new Set<string>();
    for (const role of Object.keys(ROLES) as Array<keyof typeof ROLES>) {
      for (const def of roleToolDefinitions(role, {} as ToolTable)) {
        if (seen.has(def.name)) continue;
        seen.add(def.name);
        const descriptor = TOOL_DESCRIPTORS.find((t) => t.name === def.name)!;
        const declared = Object.keys((descriptor.inputSchema as { properties: Record<string, unknown> }).properties).sort();
        expect(Object.keys(def.shape).sort(), def.name).toEqual(declared);
      }
    }
  });
});
