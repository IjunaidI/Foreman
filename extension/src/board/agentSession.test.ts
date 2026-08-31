import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runBA, startBA, isBARunning, runRole, startRole, isRoleRunning } from './agentSession';
import { setForemanServices, ForemanBackendUnavailable } from './foremanClient';

beforeEach(() => setForemanServices(null));

type PromptOptions = {
  prompt: string;
  sessionName?: string;
  provider?: 'claude-code' | 'claude' | 'openai' | 'openai-codex';
  model?: string;
};

function withAI() {
  // Typed so `mock.calls[0][0]` is the options object rather than `never` —
  // these assertions are the guard on the provider literal, so they must
  // actually typecheck.
  const sendPrompt = vi.fn(async (_options: PromptOptions) => ({
    sessionId: 'sess-1',
    response: 'done',
  }));
  setForemanServices({ ai: { callBackendTool: async () => ({}), sendPrompt } });
  return sendPrompt;
}

describe('agentSession', () => {
  it('runs BA on the subscription CLI, never the metered API', async () => {
    // Hard constraint 1. The provider enum also accepts 'claude', which is the
    // billed Anthropic API. This assertion is the guard against a one-word slip.
    const sendPrompt = withAI();
    await runBA('FM-001');
    expect(sendPrompt.mock.calls[0][0].provider).toBe('claude-code');
  });

  it('never requests the metered provider under any name', async () => {
    const sendPrompt = withAI();
    await runBA('FM-001');
    const { provider } = sendPrompt.mock.calls[0][0];
    expect(provider).not.toBe('claude');
    expect(provider).not.toBe('openai');
  });

  it('names the ticket in the prompt so BA knows what to work on', async () => {
    const sendPrompt = withAI();
    await runBA('FM-003');
    expect(sendPrompt.mock.calls[0][0].prompt).toContain('FM-003');
  });

  it('addresses the subagent by its namespaced name, which is how the host registers it', async () => {
    // A plugin agent is `<plugin>:<name>`. A bare `ba` resolves to nothing, and
    // the main session would then do the work with every tool granted.
    const sendPrompt = withAI();
    await runBA('FM-003');
    expect(sendPrompt.mock.calls[0][0].prompt).toContain('foreman:ba');
  });

  it('returns the new session id', async () => {
    withAI();
    await expect(runBA('FM-001')).resolves.toBe('sess-1');
  });

  it('says the store is unreachable when the host gave us no ai service', async () => {
    await expect(runBA('FM-001')).rejects.toBeInstanceOf(ForemanBackendUnavailable);
  });

  it('reports a failed spawn through the callback instead of throwing at the caller', async () => {
    setForemanServices({
      ai: {
        callBackendTool: async () => ({}),
        sendPrompt: async (_options: PromptOptions) => { throw new Error('no provider configured'); },
      },
    });
    const onError = vi.fn();
    startBA('FM-001', onError);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('no provider configured'));
  });
  it('refuses a second run for a ticket that already has one in flight', async () => {
    // Two sessions on one ticket means two agents writing the same
    // requirements.md, and the second silently overwrites the first.
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const sendPrompt = vi.fn(async (_o: PromptOptions) => {
      await gate;
      return { sessionId: 's1', response: '' };
    });
    setForemanServices({ ai: { callBackendTool: async () => ({}), sendPrompt } });

    expect(startBA('FM-001', () => {})).toBe(true);
    expect(startBA('FM-001', () => {})).toBe(false);
    expect(sendPrompt).toHaveBeenCalledTimes(1);

    release!();
    await vi.waitFor(() => expect(isBARunning('FM-001')).toBe(false));
  });

  it('does not block a different ticket while one is in flight', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const sendPrompt = vi.fn(async (_o: PromptOptions) => {
      await gate;
      return { sessionId: 's1', response: '' };
    });
    setForemanServices({ ai: { callBackendTool: async () => ({}), sendPrompt } });

    expect(startBA('FM-001', () => {})).toBe(true);
    expect(startBA('FM-002', () => {})).toBe(true);
    expect(sendPrompt).toHaveBeenCalledTimes(2);

    release!();
    await vi.waitFor(() => expect(isBARunning('FM-002')).toBe(false));
  });

  it('allows a re-run once the previous run has finished', async () => {
    const sendPrompt = withAI();
    expect(startBA('FM-003', () => {})).toBe(true);
    await vi.waitFor(() => expect(isBARunning('FM-003')).toBe(false));
    expect(startBA('FM-003', () => {})).toBe(true);
    expect(sendPrompt).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(isBARunning('FM-003')).toBe(false));
  });

  it('clears the in-flight mark when a run fails, so it can be retried', async () => {
    setForemanServices({
      ai: {
        callBackendTool: async () => ({}),
        sendPrompt: async (_o: PromptOptions) => { throw new Error('nope'); },
      },
    });
    const onError = vi.fn();
    expect(startBA('FM-004', onError)).toBe(true);
    await vi.waitFor(() => expect(onError).toHaveBeenCalled());
    expect(isBARunning('FM-004')).toBe(false);
  });
});

describe('startRole', () => {
  it('spawns every role on the subscription CLI, never the metered API', async () => {
    const sendPrompt = withAI();
    await runRole('engineer', 'FM-001');
    await runRole('qa', 'FM-001');
    expect(sendPrompt.mock.calls[0][0].provider).toBe('claude-code');
    expect(sendPrompt.mock.calls[1][0].provider).toBe('claude-code');
  });

  it('addresses each subagent by its namespaced name', async () => {
    // A bare `engineer` resolves to nothing and the main session does the work
    // with every tool granted. The failure is silent, so it is asserted here.
    const sendPrompt = withAI();
    await runRole('engineer', 'FM-001');
    expect(sendPrompt.mock.calls[0][0].prompt).toContain('foreman:engineer');
    await runRole('qa', 'FM-002');
    expect(sendPrompt.mock.calls[1][0].prompt).toContain('foreman:qa');
  });

  it('refuses a second run of the same role on the same ticket', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const sendPrompt = vi.fn(async (_o: PromptOptions) => {
      await gate;
      return { sessionId: 's1', response: '' };
    });
    setForemanServices({ ai: { callBackendTool: async () => ({}), sendPrompt } });

    expect(startRole('qa', 'FM-010', () => {})).toBe(true);
    expect(startRole('qa', 'FM-010', () => {})).toBe(false);
    expect(sendPrompt).toHaveBeenCalledTimes(1);

    release!();
    await vi.waitFor(() => expect(isRoleRunning('qa', 'FM-010')).toBe(false));
  });

  // The roles are independent: Engineer running must not block QA on the same
  // ticket, and neither blocks the same role on another ticket.
  it('keeps roles and tickets independent', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const sendPrompt = vi.fn(async (_o: PromptOptions) => {
      await gate;
      return { sessionId: 's1', response: '' };
    });
    setForemanServices({ ai: { callBackendTool: async () => ({}), sendPrompt } });

    expect(startRole('engineer', 'FM-011', () => {})).toBe(true);
    expect(startRole('qa', 'FM-011', () => {})).toBe(true);
    expect(startRole('engineer', 'FM-012', () => {})).toBe(true);
    expect(sendPrompt).toHaveBeenCalledTimes(3);

    release!();
    await vi.waitFor(() => expect(isRoleRunning('engineer', 'FM-011')).toBe(false));
  });

  it('clears the mark when a run fails, so it can be retried', async () => {
    setForemanServices({
      ai: {
        callBackendTool: async () => ({}),
        sendPrompt: async (_o: PromptOptions) => { throw new Error('no session'); },
      },
    });
    const onError = vi.fn();

    expect(startRole('engineer', 'FM-013', onError)).toBe(true);
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('no session'));
    expect(isRoleRunning('engineer', 'FM-013')).toBe(false);
  });
});
