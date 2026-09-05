// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { buildOptions, run, type RunnerDeps, type RunRequest } from './runner';
import { ROLES, allowedTools } from './roles';

type Msg = Record<string, unknown>;

/** A scripted query: yields the messages, exposes an interrupt spy. */
function fakeQuery(messages: Msg[], opts: { hang?: boolean; reject?: Error } = {}) {
  const interrupt = vi.fn(async () => undefined);
  const q = {
    interrupt,
    [Symbol.asyncIterator]() {
      let i = 0;
      return {
        next: async (): Promise<IteratorResult<SDKMessage>> => {
          if (i < messages.length) return { done: false, value: messages[i++] as unknown as SDKMessage };
          if (opts.reject) throw opts.reject;
          if (opts.hang) return new Promise(() => {});
          return { done: true, value: undefined as never };
        },
      };
    },
  };
  return { q, interrupt };
}

const server = { type: 'sdk', name: 'foreman', instance: {} } as unknown as ReturnType<RunnerDeps['server']>;

function deps(q: unknown, over: Partial<RunnerDeps> = {}): RunnerDeps & { events: unknown[] } {
  const events: unknown[] = [];
  return {
    query: vi.fn(() => q) as unknown as RunnerDeps['query'],
    server: () => server,
    env: async () => ({ PATH: '/x', CLAUDE_CODE_ENTRYPOINT: 'cli' }),
    binary: '/bin/claude',
    pluginDir: '/repo/app/claude-plugin',
    onEvent: (_id, ev) => events.push(ev),
    log: vi.fn(),
    events,
    ...over,
  };
}

const req: RunRequest = { role: 'ba', ticketId: 'FM-001', cwd: '/work' };

afterEach(() => vi.useRealTimers());

describe('buildOptions', () => {
  const opts = buildOptions(req, deps(null), { PATH: '/x' });

  it('spawns with an env that carries no API key', () => {
    expect(opts.env).not.toHaveProperty('ANTHROPIC_API_KEY');
    expect(opts.env).not.toHaveProperty('OPENAI_API_KEY');
  });

  it('runs the role as the main-thread agent with an explicit model', () => {
    expect(opts.agent).toBe('foreman:ba');
    expect(opts.model).toBe(ROLES.ba.model);
  });

  it('mounts only the role\'s server and reads only the project settings', () => {
    expect(Object.keys(opts.mcpServers ?? {})).toEqual(['foreman']);
    expect(opts.strictMcpConfig).toBe(true);
    expect(opts.settingSources).toEqual(['project']);
  });

  it('grants exactly the role\'s tools and refuses everything else with a reason', async () => {
    expect(opts.allowedTools).toEqual(allowedTools('ba'));
    expect(opts.permissionMode).toBe('default');
    const r = await opts.canUseTool!('WebFetch', {}, { signal: new AbortController().signal, suggestions: [] } as never);
    expect(r).toEqual({ behavior: 'deny', message: expect.stringContaining('WebFetch') });
  });

  it('points at the binary, the plugin, and the worktree', () => {
    expect(opts.pathToClaudeCodeExecutable).toBe('/bin/claude');
    expect(opts.plugins).toEqual([{ type: 'local', path: '/repo/app/claude-plugin' }]);
    expect(opts.cwd).toBe('/work');
    expect(opts.maxTurns).toBe(ROLES.ba.maxTurns);
  });
});

describe('run', () => {
  it('turns assistant tool calls into feed events and reports success', async () => {
    const { q } = fakeQuery([
      { type: 'system', subtype: 'init', model: 'm1', apiKeySource: 'none', mcp_servers: [{ name: 'foreman', status: 'connected' }], plugins: [] },
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/work/README.md' } }] } },
      { type: 'result', subtype: 'success', is_error: false, session_id: 's1', num_turns: 3, total_cost_usd: 0.1, result: 'done' },
    ]);
    const d = deps(q);
    const onInit = vi.fn();
    const out = await run(req, { ...d, onInit });
    expect(out).toMatchObject({ status: 'success', sessionId: 's1', turns: 3, model: 'm1' });
    expect(d.events).toEqual([expect.objectContaining({ kind: 'tool', summary: 'Editing README.md' })]);
    expect(onInit).toHaveBeenCalledWith('FM-001', expect.objectContaining({ apiKeySource: 'none' }));
    expect((d.query as ReturnType<typeof vi.fn>).mock.calls[0][0].prompt).toBe('Write requirements for Foreman ticket FM-001.');
  });

  it('builds the env with the worktree and names it in the prompt (Plan 8b)', async () => {
    const { q } = fakeQuery([
      { type: 'result', subtype: 'success', is_error: false, session_id: 's9', num_turns: 1, total_cost_usd: 0, result: 'done' },
    ]);
    const env = vi.fn(async () => ({ PATH: '/x' }));
    const d = deps(q, { env });
    const wt = '/x/.foreman-worktrees/app/FM-001';
    await run({ role: 'engineer', ticketId: 'FM-001', cwd: wt, worktree: wt }, d);
    expect(env).toHaveBeenCalledWith('engineer', wt);
    const { prompt, options } = (d.query as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(prompt).toContain(`worktree at ${wt}`);
    expect(options.cwd).toBe(wt);
  });

  it('reports an error result by its subtype', async () => {
    const { q } = fakeQuery([
      { type: 'result', subtype: 'error_max_turns', is_error: true, session_id: 's2', num_turns: 60, total_cost_usd: 1, errors: [] },
    ]);
    expect(await run(req, deps(q))).toMatchObject({ status: 'error', sessionId: 's2' });
  });

  it('interrupts and reports a stall when the stream goes silent', async () => {
    vi.useFakeTimers();
    const { q, interrupt } = fakeQuery([], { hang: true });
    const p = run(req, deps(q, { stallMs: 1000 }));
    await vi.advanceTimersByTimeAsync(1100);
    const out = await p;
    expect(out.status).toBe('stalled');
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('interrupts and reports the time box when a run goes on too long', async () => {
    vi.useFakeTimers();
    const { q, interrupt } = fakeQuery([], { hang: true });
    const p = run(req, deps(q, { stallMs: 60_000, timeBoxMs: 5_000 }));
    await vi.advanceTimersByTimeAsync(5_100);
    const out = await p;
    expect(out.status).toBe('time_boxed');
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('interrupts and reports interrupted when the signal aborts (Plan 12)', async () => {
    const { q, interrupt } = fakeQuery([], { hang: true });
    const controller = new AbortController();
    const p = run({ ...req, signal: controller.signal }, deps(q, { stallMs: 60_000, timeBoxMs: 60_000 }));
    controller.abort();
    const out = await p;
    expect(out.status).toBe('interrupted');
    expect(out.error).toMatch(/the person wrote/);
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('reports interrupted at once when the signal was already aborted', async () => {
    const { q } = fakeQuery([], { hang: true });
    const controller = new AbortController();
    controller.abort();
    const out = await run({ ...req, signal: controller.signal }, deps(q, { stallMs: 60_000, timeBoxMs: 60_000 }));
    expect(out.status).toBe('interrupted');
  });

  it('classifies a native crash from the exit code', async () => {
    const { q } = fakeQuery([], { reject: new Error('Claude Code process exited with code 139') });
    const out = await run(req, deps(q));
    expect(out.status).toBe('crashed');
    expect(out.error).toMatch(/139|segmentation|crash/i);
  });

  it('reports a failed env build without spawning', async () => {
    const { q } = fakeQuery([]);
    const d = deps(q, { env: async () => { throw new Error('ANTHROPIC_API_KEY survived stripping'); } });
    expect(await run(req, d)).toMatchObject({ status: 'error', error: expect.stringContaining('survived') });
    expect(d.query).not.toHaveBeenCalled();
  });
});
