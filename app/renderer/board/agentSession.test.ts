import { describe, it, expect, vi, beforeEach } from 'vitest';
import { startRole, startBA } from './agentSession';
import { setForemanBridge, ForemanBackendUnavailable } from './foremanClient';
import { fakeBridge } from './testBridge';

// The extension-era guard on the provider literal ('claude-code', never the
// metered API) is now a guard on the session runner: app/main/session tests
// assert the spawn env carries no ANTHROPIC_API_KEY and the entrypoint is
// `cli`. Nothing in the renderer chooses a provider any more.

beforeEach(() => setForemanBridge(null));

describe('startRole', () => {
  it('asks main for the role, the ticket, and the retry position', async () => {
    const call = vi.fn(async () => ({ started: true }));
    setForemanBridge(fakeBridge(call).bridge);
    const r = await startRole('engineer', 'FM-003', { attempt: 1, limit: 3 });
    expect(call).toHaveBeenCalledWith('start_run', { role: 'engineer', id: 'FM-003', attempt: 1, limit: 3 });
    expect(r).toEqual({ started: true });
  });

  it('returns main\'s refusal verbatim so the board can show it', async () => {
    setForemanBridge(fakeBridge(async () => ({ started: false, reason: 'Engineer is already running on FM-003.' })).bridge);
    expect(await startRole('engineer', 'FM-003')).toEqual({ started: false, reason: 'Engineer is already running on FM-003.' });
  });

  it('says the store is unreachable without a bridge', async () => {
    await expect(startRole('ba', 'FM-001')).rejects.toBeInstanceOf(ForemanBackendUnavailable);
  });

  it('startBA is the BA shorthand', async () => {
    const call = vi.fn(async () => ({ started: true }));
    setForemanBridge(fakeBridge(call).bridge);
    await startBA('FM-002');
    expect(call).toHaveBeenCalledWith('start_run', { role: 'ba', id: 'FM-002' });
  });
});
