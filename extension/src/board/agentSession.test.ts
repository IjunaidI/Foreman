import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runBA, startBA } from './agentSession';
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
});
