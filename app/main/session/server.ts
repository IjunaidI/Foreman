/**
 * A role's MCP server: exactly its store tools, in-process, calling the same
 * tool table the board uses. Building the server from the role's list is the
 * tool boundary; there is nothing to withhold because nothing else exists.
 */
import { z, type ZodRawShape } from 'zod';
import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import type { RoleId } from '../../shared/types';
import { TOOL_DESCRIPTORS, type ToolTable } from '../tools';
import { ROLES, MCP_SERVER, type StoreToolName } from './roles';

type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

const text = (v: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(v, null, 2) }] });
const fail = (e: unknown): ToolResult => ({ content: [{ type: 'text', text: String((e as Error)?.message ?? e) }], isError: true });

const criterion = z.object({
  id: z.string().optional().describe('AC-1, AC-2, … — omit and one is assigned'),
  text: z.string().describe('The criterion, as one testable consequence'),
  status: z.string().optional().describe('not_verified unless QA has run'),
});

/** The input shape a role's session sees for each store tool. Descriptions come from TOOL_DESCRIPTORS. */
const SHAPES: Record<StoreToolName, ZodRawShape> = {
  list_tickets: {},
  get_ticket: { id: z.string().describe('Ticket id, e.g. FM-003') },
  write_requirements: {
    id: z.string().describe('Ticket id'),
    completeness: z.enum(['complete', 'partial', 'blocked']),
    criteria: z.array(criterion).describe('Acceptance criteria'),
    assumptions: z.array(z.object({
      id: z.string().optional(),
      text: z.string().describe('The decision taken'),
      basis: z.string().describe('The evidence it rests on'),
    })).optional().describe('Decisions inferred without confirmation'),
    questions: z.array(z.object({
      id: z.string().optional(),
      text: z.string().describe('The question'),
    })).optional().describe('Open questions'),
    reason: z.string().optional().describe('Required when completeness is blocked'),
    context: z.string().optional().describe('Background prose'),
    // Seen live (Plan 12): four BA runs "forgot" reply. Three of them had
    // sent it; this shape had no such key, and zod dropped it on the way in.
    // The MCP schema is the contract the agent reads; TOOL_DESCRIPTORS is
    // the board's. server.test.ts keeps them agreeing.
    reply: z.string().optional().describe("A sentence or two to the person, in the ticket's chat: what changed and what you decided. Required whenever the last chat message is the person's; omit only on a first run."),
    effort: z.enum(['small', 'standard', 'full']).optional()
      .describe('How much process this ticket needs. Decide it first. The store raises it if your counts exceed its cap; it never lowers it.'),
  },
  ask_question: {
    id: z.string().describe('Ticket id'),
    text: z.string().describe('The question'),
  },
  write_impl_notes: {
    id: z.string().describe('Ticket id'),
    covers: z.array(z.string()).describe('Criterion ids this change set satisfies, e.g. ["AC-1","AC-2"]'),
    branch: z.string().optional().describe('Branch the work sits on'),
    notes: z.string().optional().describe('What was built, in prose'),
  },
  write_test_report: {
    id: z.string().describe('Ticket id'),
    verdict: z.enum(['PASS', 'CONCERNS', 'FAIL', 'NOT_VERIFIED']),
    results: z.array(z.object({
      id: z.string().describe('The criterion id this result is for, e.g. AC-1'),
      status: z.enum(['verified', 'failed', 'not_verified']),
      evidence: z.string().describe('What was checked — a test name, a command, an observation'),
    })).describe('One entry per criterion'),
    command: z.string().optional().describe('The command a person can re-run'),
    notes: z.string().optional().describe('What was covered, in prose'),
  },
};

export interface RoleToolDef {
  name: StoreToolName;
  description: string;
  shape: ZodRawShape;
  handler(args: unknown): Promise<ToolResult>;
}

export function roleToolDefinitions(role: RoleId, tools: ToolTable): RoleToolDef[] {
  return ROLES[role].storeTools.map((name) => {
    const descriptor = TOOL_DESCRIPTORS.find((t) => t.name === name);
    if (!descriptor) throw new Error(`No descriptor for store tool ${name}`);
    const fn = tools[name] as (args: unknown) => Promise<unknown>;
    return {
      name,
      description: descriptor.description,
      shape: SHAPES[name],
      handler: async (args: unknown) => {
        try {
          return text(await fn(args ?? {}));
        } catch (e) {
          return fail(e);
        }
      },
    };
  });
}

export function createRoleServer(role: RoleId, tools: ToolTable): McpSdkServerConfigWithInstance {
  return createSdkMcpServer({
    name: MCP_SERVER,
    version: '0.1.0',
    tools: roleToolDefinitions(role, tools).map((d) =>
      tool(d.name, d.description, d.shape, async (args: unknown) => d.handler(args))
    ),
  });
}
