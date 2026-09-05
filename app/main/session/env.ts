/**
 * The environment a role's session is spawned with, and where its binary and
 * plugin live. The rules, each learned the expensive way by someone:
 *
 * - API keys are stripped from every source. A key overrides the subscription
 *   and bills per token; a .env key once cost a Claude Code user $100+.
 * - PATH comes from the login shell. A GUI app starts with launchd's PATH, and
 *   an agent then cannot find git or npm.
 * - `CLAUDE_CODE_ENTRYPOINT=cli`: `sdk-ts` traffic is classed third-party and
 *   throttled first; `cli` is what a Max login is rate-limited as.
 * - The MCP idle watchdog is off: our server is in-process; a hung tool is our
 *   bug, not a flaky network.
 * - The binary must never replace itself under us.
 */
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { RoleId } from '../../shared/types';

export const STRIPPED_KEYS = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'] as const;

export class KeySurvivedError extends Error {
  constructor(key: string) {
    super(`${key} survived stripping — refusing to spawn a session with it.`);
    this.name = 'KeySurvivedError';
  }
}

export function withoutKeys(env: NodeJS.ProcessEnv | Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if ((STRIPPED_KEYS as readonly string[]).includes(k) || v === undefined) continue;
    out[k] = v;
  }
  return out;
}

export type ExecFn = (file: string, args: string[], opts: { env: Record<string, string>; timeout: number; maxBuffer: number }) => Promise<{ stdout: string }>;

const defaultExec: ExecFn = async (file, args, opts) => {
  const { stdout } = await promisify(execFile)(file, args, { ...opts, encoding: 'utf8' });
  return { stdout: String(stdout) };
};

export function parseNullSeparatedEnv(stdout: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const entry of stdout.split('\0')) {
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const key = entry.slice(0, eq);
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) env[key] = entry.slice(eq + 1);
  }
  return env;
}

/** Sources the login shell once and returns its environment. Empty on failure, never throws. */
export async function loginShellEnv(exec: ExecFn = defaultExec, shell: string = process.env.SHELL || '/bin/zsh'): Promise<Record<string, string>> {
  const home = os.homedir();
  const rc = path.basename(shell) === 'zsh'
    ? `source /etc/zprofile 2>/dev/null || true; source ${home}/.zprofile 2>/dev/null || true; source /etc/zshrc 2>/dev/null || true; source ${home}/.zshrc 2>/dev/null || true; `
    : `source /etc/profile 2>/dev/null || true; source ${home}/.bash_profile 2>/dev/null || true; source ${home}/.bashrc 2>/dev/null || true; `;
  try {
    const { stdout } = await exec(shell, ['-c', `${rc}env -0`], { env: { HOME: home }, timeout: 5000, maxBuffer: 1024 * 1024 });
    return parseNullSeparatedEnv(stdout);
  } catch {
    return {};
  }
}

export function buildSpawnEnv(
  processEnv: NodeJS.ProcessEnv,
  shellEnv: Record<string, string>,
  role: RoleId,
  worktree?: string
): Record<string, string> {
  const env: Record<string, string> = {
    ...withoutKeys(processEnv),
    ...withoutKeys(shellEnv),
    CLAUDE_CODE_ENTRYPOINT: 'cli',
    CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '0',
    DISABLE_AUTOUPDATER: '1',
    DISABLE_UPDATES: '1',
    // Hook commands are children of the CLI and inherit this; the plugin's
    // guard reads it when the payload carries no agent_type.
    FOREMAN_ROLE: role,
  };
  // The guard confines Engineer and QA writes to exactly this path (Plan 8b).
  // Absent when the store gave no worktree, and the rule then does not apply;
  // a stale value from the parent env must never leak into a run without one.
  delete env.FOREMAN_WORKTREE;
  if (worktree) env.FOREMAN_WORKTREE = worktree;
  if (shellEnv.PATH) env.PATH = shellEnv.PATH;
  for (const k of STRIPPED_KEYS) {
    if (k in env) throw new KeySurvivedError(k);
  }
  return env;
}

/**
 * The SDK's per-platform native binary. In dev, `require.resolve` finds it; in
 * a packaged app it must be read from `app.asar.unpacked`, because a separate
 * process opens it and nothing inside an asar is executable.
 */
export function nativeBinaryPath(o: {
  packaged: boolean;
  resourcesPath: string;
  platform: NodeJS.Platform;
  arch: string;
  resolve(spec: string): string;
}): string {
  const pkg = `@anthropic-ai/claude-agent-sdk-${o.platform}-${o.arch}`;
  const name = o.platform === 'win32' ? 'claude.exe' : 'claude';
  if (o.packaged) return path.join(o.resourcesPath, 'app.asar.unpacked', 'node_modules', pkg, name);
  return o.resolve(`${pkg}/${name}`);
}

/** The Claude Code plugin (agents, hooks, guard). Outside the asar for the same reason. */
export function pluginDir(o: { packaged: boolean; resourcesPath: string; appPath: string }): string {
  return o.packaged ? path.join(o.resourcesPath, 'claude-plugin') : path.join(o.appPath, 'app', 'claude-plugin');
}
