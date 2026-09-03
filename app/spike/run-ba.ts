/**
 * S1 spike — does the Claude Agent SDK, called directly from a Node process,
 * run Foreman's BA role against the store on the Max login?
 *
 * This is the one risky part of leaving the Nimbalyst host, proved in a script
 * before any shell code exists. See docs/2026-09-03-standalone-kickoff.md.
 *
 *   npx tsx app/spike/run-ba.ts --project ~/foreman-demo --request "…"
 *
 * What it does, in order:
 *   1. makes a fresh git worktree of --project (the cwd the BA session gets)
 *   2. creates a ticket in that worktree's .foreman/ through the store
 *   3. builds the spawn env the copied Nimbalyst way: API keys stripped from
 *      every source, login-shell PATH, CLAUDE_CODE_ENTRYPOINT=cli, explicit
 *      native binary path, MCP idle watchdog off
 *   4. starts one query() with the claude-plugin (BA agent + PreToolUse guard)
 *      and an in-process MCP server exposing exactly BA's store tools
 *   5. streams every SDK message to stdout as it arrives
 *   6. PASS if requirements.md in the worktree carries a `completeness` field
 *
 * Tool naming: the server is registered as `nimbalyst-foreman` with a
 * `foreman_` prefix on every tool. That is not a host dependency — it is the
 * name agents/ba.md's `tools:` allowlist already expects, and the spike does
 * not edit the plugin. S2 renames both sides together.
 */
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  query, createSdkMcpServer, tool,
  type Options, type SDKMessage,
} from '@anthropic-ai/claude-agent-sdk';
import {
  listTickets, readTicket, createTicket, writeRequirements, askQuestion,
} from '../../extension/src/store/ticketStore';
import type { Criterion, Assumption, Question } from '../../extension/src/store/ticketSchema';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');
const PLUGIN_DIR = path.join(repoRoot, 'extension/claude-plugin');

// ---------------------------------------------------------------- arguments

function arg(name: string, fallback?: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i !== -1 && process.argv[i + 1]) return process.argv[i + 1];
  if (fallback !== undefined) return fallback;
  console.error(`missing --${name}`);
  process.exit(2);
}

const project = path.resolve(arg('project').replace(/^~/, os.homedir()));
const request = arg('request', 'Add a footer to every page with the app name and the year.');
const title = arg('title', request.slice(0, 60));
const maxMinutes = Number(arg('max-minutes', '15'));
// Which settings files the session reads. `project` alone keeps the person's
// global MCP servers and plugins (~/.claude/settings.json) out of a role's
// session; the login itself lives in the keychain, not in settings.
const settingSources = arg('settings', 'project').split(',').filter(Boolean) as Options['settingSources'];

// ------------------------------------------------------------------- output

const t0 = Date.now();
function log(line: string) {
  const s = ((Date.now() - t0) / 1000).toFixed(1).padStart(6);
  console.log(`[${s}s] ${line}`);
}

// ------------------------------------------------------------------- 1. cwd

async function freshWorktree(repo: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'foreman-spike-'));
  const branch = `foreman/spike-${path.basename(dir).replace('foreman-spike-', '')}`;
  await execFileAsync('git', ['-C', repo, 'worktree', 'add', '-b', branch, dir], { encoding: 'utf8' });
  return dir;
}

// ------------------------------------------------------------------- 3. env

/**
 * A macOS GUI app starts with launchd's PATH (no nvm, no Homebrew), so agents
 * cannot find git or npm. Nimbalyst sources the login shell once and keeps the
 * result; this is that, trimmed. Under tsx we already have a shell PATH, but
 * the spike proves the mechanism the app will rely on.
 */
async function loginShellEnv(): Promise<Record<string, string>> {
  const shell = process.env.SHELL || '/bin/zsh';
  const home = os.homedir();
  const rc = path.basename(shell) === 'zsh'
    ? `source /etc/zprofile 2>/dev/null || true; source ${home}/.zprofile 2>/dev/null || true; source /etc/zshrc 2>/dev/null || true; source ${home}/.zshrc 2>/dev/null || true; `
    : `source /etc/profile 2>/dev/null || true; source ${home}/.bash_profile 2>/dev/null || true; source ${home}/.bashrc 2>/dev/null || true; `;
  const { stdout } = await execFileAsync(shell, ['-c', `${rc}env -0`], {
    env: { HOME: home }, timeout: 5000, maxBuffer: 1024 * 1024, encoding: 'utf8',
  });
  const env: Record<string, string> = {};
  for (const entry of stdout.split('\0')) {
    const eq = entry.indexOf('=');
    if (eq <= 0) continue;
    const key = entry.slice(0, eq);
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) env[key] = entry.slice(eq + 1);
  }
  return env;
}

const STRIPPED = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'] as const;

function withoutKeys<T extends Record<string, string | undefined>>(env: T): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if ((STRIPPED as readonly string[]).includes(k) || v === undefined) continue;
    out[k] = v;
  }
  return out;
}

async function spawnEnv(): Promise<Record<string, string>> {
  const shell = await loginShellEnv();
  const env: Record<string, string> = {
    ...withoutKeys(process.env),
    ...withoutKeys(shell),
    // `sdk-ts` traffic is classed third-party and throttled first; `cli` is
    // what the official CLI sends and what a Max login is rate-limited as.
    CLAUDE_CODE_ENTRYPOINT: 'cli',
    // The binary kills an MCP tool call idle for 300 s. Our servers are
    // in-process; a hung tool is our bug, not a flaky network.
    CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '0',
    // We pin the binary; it must never replace itself under us.
    DISABLE_AUTOUPDATER: '1',
    DISABLE_UPDATES: '1',
  };
  if (shell.PATH) env.PATH = shell.PATH;
  for (const k of STRIPPED) {
    if (k in env) throw new Error(`${k} survived stripping — refusing to spawn`);
  }
  return env;
}

/** asar cannot find the per-platform binary by require.resolve; resolve it here. */
function nativeBinary(): string {
  const pkg = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`;
  const name = process.platform === 'win32' ? 'claude.exe' : 'claude';
  return require.resolve(`${pkg}/${name}`);
}

// ------------------------------------------------------------ 4. MCP server

const text = (v: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v, null, 2) }] });
const fail = (e: unknown) => ({ content: [{ type: 'text' as const, text: String((e as Error)?.message ?? e) }], isError: true });

function baServer(root: string) {
  return createSdkMcpServer({
    name: 'nimbalyst-foreman',
    version: '0.0.1',
    tools: [
      tool('foreman_list_tickets', 'List every Foreman ticket with its gate state.', {},
        async () => text({ tickets: await listTickets(root) })),

      tool('foreman_get_ticket', 'Read one ticket: summary, criteria, questions, gates.',
        { id: z.string().describe('Ticket id, e.g. FM-003') },
        async ({ id }) => { try { return text(await readTicket(root, id)); } catch (e) { return fail(e); } }),

      tool('foreman_write_requirements',
        'Write acceptance criteria, assumptions, open questions, and whether the requirements are complete.',
        {
          id: z.string().describe('Ticket id'),
          completeness: z.enum(['complete', 'partial', 'blocked']),
          criteria: z.array(z.object({
            id: z.string().optional().describe('AC-1, AC-2, … — omit and one is assigned'),
            text: z.string().describe('The criterion, as one testable consequence'),
            status: z.string().optional().describe('not_verified unless QA has run'),
          })).describe('Acceptance criteria'),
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
          effort: z.enum(['small', 'standard', 'full']).optional()
            .describe('How much process this ticket needs. Decide it first. The store raises it if your counts exceed its cap; it never lowers it.'),
        },
        async (p) => {
          try {
            if (p.completeness === 'blocked' && !p.reason?.trim()) throw new Error('A blocked ticket needs a reason.');
            await writeRequirements(root, p.id, {
              completeness: p.completeness,
              criteria: p.criteria as Criterion[],
              assumptions: p.assumptions as Assumption[] | undefined,
              questions: p.questions as Question[] | undefined,
              reason: p.reason, context: p.context, effort: p.effort,
            });
            return text({ ok: true });
          } catch (e) { return fail(e); }
        }),

      tool('foreman_ask_question', 'Raise an open question on a ticket. Use only for a decision the repository cannot answer.',
        { id: z.string(), text: z.string() },
        async ({ id, text: q }) => {
          try { return text({ question_id: await askQuestion(root, id, q) }); } catch (e) { return fail(e); }
        }),
    ],
  });
}

const BA_TOOLS = [
  'mcp__nimbalyst-foreman__foreman_list_tickets',
  'mcp__nimbalyst-foreman__foreman_get_ticket',
  'mcp__nimbalyst-foreman__foreman_write_requirements',
  'mcp__nimbalyst-foreman__foreman_ask_question',
];

// ----------------------------------------------------------- 5. the stream

function describe(m: SDKMessage): string {
  const who = 'parent_tool_use_id' in m && m.parent_tool_use_id ? 'sub  ' : 'ba   ';
  switch (m.type) {
    case 'system':
      return `system/${m.subtype}` + (m.subtype === 'init'
        ? ` session=${m.session_id} model=${m.model} auth=${m.apiKeySource} claude=${m.claude_code_version} cwd=${m.cwd}\n         mcp servers=${JSON.stringify(m.mcp_servers)}\n         mcp tools=${m.tools.filter((t) => t.startsWith('mcp__')).join(', ') || '(no mcp tools)'}\n         agents=${m.agents?.join(', ') ?? '?'}\n         plugins=${m.plugins.map((p) => `${p.name}@${p.path}`).join(', ')}`
        : '');
    case 'assistant': {
      const parts = m.message.content.map((b) => {
        if (b.type === 'text') return `text: ${b.text.replace(/\s+/g, ' ').slice(0, 300)}`;
        if (b.type === 'tool_use') return `tool_use ${b.name} ${JSON.stringify(b.input).slice(0, 400)}`;
        if (b.type === 'thinking') return 'thinking…';
        return b.type;
      });
      return `${who}assistant ${parts.join(' | ')}`;
    }
    case 'user': {
      const c = m.message.content;
      if (typeof c === 'string') return `${who}user ${c.slice(0, 200)}`;
      const parts = c.map((b) => {
        if (b.type === 'tool_result') {
          const body = typeof b.content === 'string' ? b.content
            : Array.isArray(b.content) ? b.content.map((x) => ('text' in x ? x.text : x.type)).join(' ') : '';
          return `tool_result${b.is_error ? ' ERROR' : ''}: ${body.replace(/\s+/g, ' ').slice(0, 300)}`;
        }
        return b.type === 'text' ? `text: ${b.text.slice(0, 200)}` : b.type;
      });
      return `${who}user ${parts.join(' | ')}`;
    }
    case 'result':
      return `result/${m.subtype} turns=${m.num_turns} ${m.duration_ms}ms cost=$${m.total_cost_usd?.toFixed(4)}` +
        ('errors' in m && m.errors?.length ? ` errors=${JSON.stringify(m.errors)}` : '') +
        ('result' in m ? `\n         ${String(m.result).replace(/\s+/g, ' ').slice(0, 500)}` : '');
    case 'rate_limit_event': {
      const r = m.rate_limit_info;
      return `rate_limit ${r.status} type=${r.rateLimitType ?? '?'} utilization=${r.utilization ?? '?'} overage=${r.isUsingOverage ?? false}`;
    }
    default:
      return `${m.type}${'subtype' in m ? '/' + (m as { subtype: string }).subtype : ''}`;
  }
}

// ------------------------------------------------------------------- main

async function main() {
  log(`sdk 0.3.257 node ${process.version}`);
  const cwd = await freshWorktree(project);
  log(`worktree ${cwd}`);

  const id = await createTicket(cwd, { title, summary: request });
  log(`ticket ${id} created via store`);

  const env = await spawnEnv();
  const bin = nativeBinary();
  log(`binary ${bin}`);
  log(`env: PATH from ${process.env.SHELL}; keys stripped=${STRIPPED.join(',')}; entrypoint=${env.CLAUDE_CODE_ENTRYPOINT}`);

  const options: Options = {
    cwd,
    env,
    pathToClaudeCodeExecutable: bin,
    plugins: [{ type: 'local', path: PLUGIN_DIR }],
    mcpServers: { 'nimbalyst-foreman': baServer(cwd) },
    // Without this the session also mounts every MCP server the person has
    // configured for themselves — claude.ai connectors included, Gmail among
    // them (seen live 2026-09-03). The role's server is the whole tool surface.
    strictMcpConfig: true,
    // BA *is* the session, not a subagent of it. Run 3 (2026-09-03) showed why:
    // a main session that delegates through the Agent tool may launch the role
    // in the background and end its own turn, and the in-process MCP server
    // is only serviced while the query's turn is alive — every store call
    // after that failed "interrupted before a result was received". With the
    // role as the main thread there is no hop to go async, and the role's
    // `tools:` allowlist binds the session itself, which is what
    // hooks/guard-store.sh existed to approximate.
    agent: 'foreman:ba',
    allowedTools: ['Read', 'Grep', 'Glob', ...BA_TOOLS],
    permissionMode: 'default',
    // Nothing else is granted, and nobody is watching: a tool outside the list
    // is refused with a reason rather than left waiting for a person.
    canUseTool: async (name) => {
      log(`DENIED ${name} (not granted to this run)`);
      return { behavior: 'deny', message: `${name} is not granted to a headless Foreman run.` };
    },
    settingSources,
    maxTurns: 60,
    stderr: (d) => process.stderr.write(`[claude stderr] ${d}`),
  };

  const prompt = `Write requirements for Foreman ticket ${id}.`;
  log(`settings sources: ${JSON.stringify(settingSources)}`);
  log(`prompt: ${prompt}`);

  const q = query({ prompt, options });
  const killer = setTimeout(() => {
    log(`time box of ${maxMinutes} min hit — interrupting`);
    void q.interrupt();
  }, maxMinutes * 60_000);

  try {
    for await (const m of q) log(describe(m));
  } finally {
    clearTimeout(killer);
  }

  // ---- verdict
  const rec = await readTicket(cwd, id);
  const reqPath = path.join(cwd, '.foreman', id, 'requirements.md');
  const raw = await readFile(reqPath, 'utf8').catch(() => null);
  const completeness = rec.requirements?.completeness ?? null;
  console.log('\n----- verdict -----');
  console.log(`worktree:      ${cwd}`);
  console.log(`ticket:        ${id}  stage=${rec.ticket.stage}  design gate=${rec.ticket.gates.design?.verdict ?? 'none'}`);
  console.log(`requirements:  ${raw ? reqPath : '(not written)'}`);
  console.log(`completeness:  ${completeness ?? '(missing)'}`);
  console.log(`effort:        ${JSON.stringify(rec.requirements?.effort ?? null)}`);
  console.log(`criteria:      ${rec.requirements?.criteria?.length ?? 0}  assumptions: ${rec.requirements?.assumptions?.length ?? 0}  questions: ${rec.requirements?.questions?.length ?? 0}`);
  if (raw) console.log(`\n${raw}`);
  const pass = completeness !== null;
  console.log(`\n${pass ? 'PASS' : 'FAIL'}: BA ${pass ? 'wrote' : 'did not write'} requirements with a completeness field, via the SDK, no API key.`);
  process.exit(pass ? 0 : 1);
}

main().catch((e) => {
  console.error('spike crashed:', e);
  process.exit(1);
});
