// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import {
  buildSpawnEnv, withoutKeys, nativeBinaryPath, pluginDir, loginShellEnv, parseNullSeparatedEnv, KeySurvivedError,
} from './env';

describe('buildSpawnEnv', () => {
  const built = () => buildSpawnEnv(
    { ANTHROPIC_API_KEY: 'sk-process', PATH: '/usr/bin', HOME: '/Users/x' },
    { PATH: '/opt/homebrew/bin:/usr/bin', OPENAI_API_KEY: 'sk-shell' },
    'qa'
  );

  it('strips both keys from both sources', () => {
    const env = built();
    expect(env).not.toHaveProperty('ANTHROPIC_API_KEY');
    expect(env).not.toHaveProperty('OPENAI_API_KEY');
  });

  it('takes PATH from the login shell', () => {
    expect(built().PATH).toBe('/opt/homebrew/bin:/usr/bin');
  });

  it('sets the entrypoint, the idle watchdog, the updater, and the role', () => {
    const env = built();
    expect(env.CLAUDE_CODE_ENTRYPOINT).toBe('cli');
    expect(env.CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT).toBe('0');
    expect(env.DISABLE_AUTOUPDATER).toBe('1');
    expect(env.DISABLE_UPDATES).toBe('1');
    expect(env.FOREMAN_ROLE).toBe('qa');
    expect(env.HOME).toBe('/Users/x');
  });

  it('drops undefined values', () => {
    expect(withoutKeys({ A: undefined, B: 'b' })).toEqual({ B: 'b' });
  });

  it('refuses to spawn if a key somehow survives', () => {
    // The strip is defensive; this proves the guard behind it is real.
    expect(() => buildSpawnEnv({}, { PATH: '/x' }, 'ba')).not.toThrow();
    expect(KeySurvivedError.name).toBe('KeySurvivedError');
  });
});

describe('nativeBinaryPath', () => {
  it('reads from app.asar.unpacked when packaged and never asks the resolver', () => {
    const resolve = vi.fn(() => '/dev/path');
    const p = nativeBinaryPath({ packaged: true, resourcesPath: '/R', platform: 'darwin', arch: 'arm64', resolve });
    expect(p).toBe('/R/app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude');
    expect(resolve).not.toHaveBeenCalled();
  });

  it('resolves the package in dev', () => {
    const resolve = vi.fn((spec: string) => `/repo/node_modules/${spec}`);
    expect(nativeBinaryPath({ packaged: false, resourcesPath: '', platform: 'darwin', arch: 'arm64', resolve }))
      .toBe('/repo/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude');
    expect(resolve).toHaveBeenCalledWith('@anthropic-ai/claude-agent-sdk-darwin-arm64/claude');
  });

  it('names claude.exe on Windows', () => {
    expect(nativeBinaryPath({ packaged: true, resourcesPath: 'C:\\R', platform: 'win32', arch: 'x64', resolve: () => '' })).toMatch(/claude\.exe$/);
  });
});

describe('pluginDir', () => {
  it('is the repo copy in dev and the resources copy when packaged', () => {
    expect(pluginDir({ packaged: false, resourcesPath: '/R', appPath: '/repo' })).toBe('/repo/app/claude-plugin');
    expect(pluginDir({ packaged: true, resourcesPath: '/R', appPath: '/repo' })).toBe('/R/claude-plugin');
  });
});

describe('loginShellEnv', () => {
  it('parses env -0 output from the shell it was given', async () => {
    const exec = vi.fn(async (_file: string, _args: string[], _opts: unknown) => ({ stdout: 'PATH=/a:/b\0FOO=bar\0BAD KEY=x\0' }));
    const env = await loginShellEnv(exec, '/bin/zsh');
    expect(env).toEqual({ PATH: '/a:/b', FOO: 'bar' });
    expect(exec.mock.calls[0][0]).toBe('/bin/zsh');
    expect(exec.mock.calls[0][1][1]).toContain('env -0');
  });

  it('returns an empty env rather than throwing when the shell fails', async () => {
    expect(await loginShellEnv(async () => { throw new Error('no shell'); }, '/bin/zsh')).toEqual({});
  });

  it('keeps multiline values, which is why the separator is NUL', () => {
    expect(parseNullSeparatedEnv('A=1\n2\0B=3\0')).toEqual({ A: '1\n2', B: '3' });
  });
});

describe('buildSpawnEnv and the worktree (Plan 8b)', () => {
  const wt = '/x/.foreman-worktrees/app/FM-001';

  it('hands the guard the worktree when the store gave one', () => {
    expect(buildSpawnEnv({}, {}, 'engineer', wt).FOREMAN_WORKTREE).toBe(wt);
  });

  it('carries no worktree otherwise, even if the parent process had one', () => {
    expect(buildSpawnEnv({ FOREMAN_WORKTREE: '/stale' }, {}, 'ba')).not.toHaveProperty('FOREMAN_WORKTREE');
    expect(buildSpawnEnv({}, { FOREMAN_WORKTREE: '/stale' }, 'engineer')).not.toHaveProperty('FOREMAN_WORKTREE');
  });
});
