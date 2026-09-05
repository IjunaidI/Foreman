/**
 * One role's session, from `query()` to its outcome.
 *
 * The role is the session's main-thread agent (`agent: 'foreman:<role>'`). S1
 * showed why: an in-process MCP server is only serviced while the query's
 * turn is alive, and a role delegated through the Agent tool can go to the
 * background and outlive it, after which every store call fails. With the
 * role as the main thread there is no hop to go async, and the role's
 * `tools:` allowlist binds the session itself.
 *
 * Everything the SDK is told is in `buildOptions`, which is pure and tested.
 * `run` never throws for a run failure: it reports an outcome.
 */
import type { Options, Query, SDKMessage, SDKSystemMessage, McpSdkServerConfigWithInstance, query as sdkQuery } from '@anthropic-ai/claude-agent-sdk';
import type { RoleId } from '../../shared/types';
import type { RunEvent } from '../../shared/ipc';
import { ROLES, allowedTools, promptFor } from './roles';
import { eventsFromAssistant } from '../store/runLog';
import { DEFAULT_STREAM_STALL_MS, raceNextChunkWithStallWatchdog } from './vendor/streamStallWatchdog';
import { classifyAbnormalChildExit } from './vendor/abnormalExit';
import { extractResultChunkErrorMessage, isAuthenticationSummary } from './vendor/resultChunkUtils';

/** A run this long is not working; it matches the store's staleness rule. */
export const RUN_TIME_BOX_MS = 30 * 60 * 1000;

export interface RunRequest {
  role: RoleId;
  ticketId: string;
  /** Where the session runs. The ticket's worktree when the store gave one, else the project. */
  cwd: string;
  /** Set when `cwd` is a worktree (Plan 8b): named in the prompt and handed to the guard through the env. */
  worktree?: string;
  attempt?: number;
  limit?: number;
  /** Engineer started to resolve a sync conflict (Plan 9); BA started because the person wrote (Plan 12). */
  task?: 'resolve' | 'reply';
  files?: string[];
  /** Aborted by main when the person writes on the ticket (Plan 12): the run ends as `interrupted`. */
  signal?: AbortSignal;
}

export interface RunnerDeps {
  query: typeof sdkQuery;
  server(role: RoleId): McpSdkServerConfigWithInstance;
  env(role: RoleId, worktree?: string): Promise<Record<string, string>>;
  binary: string;
  pluginDir: string;
  onEvent(ticketId: string, ev: RunEvent): void;
  onInit?(ticketId: string, m: SDKSystemMessage): void;
  log(line: string): void;
  stallMs?: number;
  timeBoxMs?: number;
  hooks?: Options['hooks'];
}

export type RunStatus = 'success' | 'error' | 'stalled' | 'time_boxed' | 'crashed' | 'auth' | 'interrupted';

export interface RunOutcome {
  status: RunStatus;
  sessionId?: string;
  error?: string;
  model?: string;
  turns?: number;
  costUsd?: number;
}

export function buildOptions(req: RunRequest, deps: RunnerDeps, env: Record<string, string>): Options {
  const spec = ROLES[req.role];
  const stderrLines: string[] = [];
  return {
    cwd: req.cwd,
    env,
    pathToClaudeCodeExecutable: deps.binary,
    plugins: [{ type: 'local', path: deps.pluginDir }],
    mcpServers: { foreman: deps.server(req.role) },
    // Without this the session also mounts every MCP server the person has
    // configured for themselves — claude.ai connectors included.
    strictMcpConfig: true,
    agent: spec.agent,
    model: spec.model,
    allowedTools: allowedTools(req.role),
    permissionMode: 'default',
    // Nothing else is granted and nobody is watching: a tool outside the list
    // is refused with a reason rather than left waiting for a person.
    canUseTool: async (name) => ({
      behavior: 'deny',
      message: `${name} is not granted to a headless Foreman ${spec.label} run.`,
    }),
    // The target project's settings, never the person's own.
    settingSources: ['project'],
    maxTurns: spec.maxTurns,
    stderr: (d) => {
      stderrLines.push(d);
      deps.log(`[${req.ticketId} stderr] ${d.trimEnd()}`);
    },
    ...(deps.hooks ? { hooks: deps.hooks } : {}),
  };
}

export async function run(req: RunRequest, deps: RunnerDeps): Promise<RunOutcome> {
  const stallMs = deps.stallMs ?? DEFAULT_STREAM_STALL_MS;
  const timeBoxMs = deps.timeBoxMs ?? RUN_TIME_BOX_MS;
  const stderrLines: string[] = [];

  let env: Record<string, string>;
  try {
    env = await deps.env(req.role, req.worktree);
  } catch (e) {
    return { status: 'error', error: (e as Error).message };
  }
  const options = buildOptions(req, deps, env);
  const baseStderr = options.stderr;
  options.stderr = (d) => { stderrLines.push(d); baseStderr?.(d); };

  const prompt = promptFor(req.role, req.ticketId, req);
  deps.log(`[${req.ticketId}] ${req.role} starting: ${prompt}`);

  let q: Query;
  try {
    q = deps.query({ prompt, options });
  } catch (e) {
    return { status: 'crashed', error: (e as Error).message };
  }
  const it = q[Symbol.asyncIterator]();

  let interrupt!: () => void;
  const interruptPromise = new Promise<'interrupted'>((r) => { interrupt = () => r('interrupted'); });
  let status: RunStatus | null = null;
  const timeBox = setTimeout(() => { status = 'time_boxed'; interrupt(); }, timeBoxMs);
  // The person wrote on the ticket (Plan 12): the run is cut so the role can
  // start again having read the message. Only main ever aborts, and only BA.
  const onAbort = () => { status = 'interrupted'; interrupt(); };
  if (req.signal?.aborted) onAbort();
  else req.signal?.addEventListener('abort', onAbort, { once: true });

  const outcome: RunOutcome = { status: 'error' };
  let producedOutput = false;
  let resultSeen = false;

  try {
    while (true) {
      const raced = await raceNextChunkWithStallWatchdog<SDKMessage>({
        nextPromise: it.next(),
        interruptPromise,
        // Any silence this long before the result is a stall; tool progress
        // frames keep a long Bash command from looking like one.
        watchdogActive: !resultSeen,
        stallMs,
      });
      if (raced.kind === 'interrupted') {
        await q.interrupt().catch(() => undefined);
        // `status` is set from closures, which narrowing cannot see.
        outcome.status = (status as RunStatus | null) ?? 'time_boxed';
        outcome.error = outcome.status === 'interrupted'
          ? 'Interrupted: the person wrote on the ticket.'
          : `The run hit its time box of ${Math.round(timeBoxMs / 60000)} minutes.`;
        break;
      }
      if (raced.kind === 'stalled') {
        await q.interrupt().catch(() => undefined);
        outcome.status = 'stalled';
        outcome.error = `No output for ${Math.round(stallMs / 1000)} s.`;
        break;
      }
      if (raced.kind === 'chunk-error') {
        const errorMessage = String((raced.error as Error)?.message ?? raced.error);
        const crash = classifyAbnormalChildExit({ errorMessage, stderrLines, producedOutput });
        outcome.status = crash ? 'crashed' : 'error';
        outcome.error = crash?.message ?? errorMessage;
        break;
      }
      if (raced.result.done) break;
      producedOutput = true;
      const m = raced.result.value;
      switch (m.type) {
        case 'system':
          if (m.subtype === 'init') {
            outcome.model = m.model;
            deps.onInit?.(req.ticketId, m);
          }
          break;
        case 'assistant':
          for (const ev of eventsFromAssistant(m.message, new Date().toISOString(), req.cwd)) {
            deps.onEvent(req.ticketId, ev);
          }
          break;
        case 'result': {
          resultSeen = true;
          outcome.sessionId = m.session_id;
          outcome.turns = m.num_turns;
          outcome.costUsd = m.total_cost_usd;
          if (m.permission_denials?.length) {
            deps.log(`[${req.ticketId}] denied: ${m.permission_denials.map((d) => d.tool_name).join(', ')}`);
          }
          if (m.subtype === 'success' && !m.is_error) {
            outcome.status = 'success';
          } else {
            const message = extractResultChunkErrorMessage(m) || m.subtype;
            outcome.status = isAuthenticationSummary(message) ? 'auth' : 'error';
            outcome.error = message;
          }
          break;
        }
        default:
          break;
      }
    }
  } finally {
    clearTimeout(timeBox);
    req.signal?.removeEventListener('abort', onAbort);
  }

  deps.log(`[${req.ticketId}] ${req.role} ${outcome.status}${outcome.error ? `: ${outcome.error}` : ''}`);
  return outcome;
}

/**
 * A PreToolUse hook that logs what the guard would see — tool name and
 * agent_type — for the first few calls of a run. Diagnostic only; returns
 * nothing, so it never affects a decision. On when FOREMAN_DIAG_HOOKS=1.
 */
export function diagnosticHooks(log: (line: string) => void, limit = 3): NonNullable<Options['hooks']> {
  let seen = 0;
  return {
    PreToolUse: [{
      hooks: [async (input) => {
        if (seen < limit && input.hook_event_name === 'PreToolUse') {
          seen += 1;
          const agentType = (input as { agent_type?: string }).agent_type;
          log(`[diag] PreToolUse tool=${input.tool_name} agent_type=${agentType ?? '(absent)'} session=${input.session_id}`);
        }
        return {};
      }],
    }],
  };
}
