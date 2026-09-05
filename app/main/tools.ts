/**
 * Foreman — the store's tool table.
 *
 * Runs in the Electron main process. It is the only writer of `.foreman/`,
 * which lives in the person's project (never in userData — that is for
 * machine-local rebuildable state and must never hold tickets).
 *
 * The board reaches every tool here over `foreman:call`. A role's session
 * reaches only the tools its per-role MCP server was built from; the tools in
 * WITHHELD_FROM_AGENTS are never built into any role's server, and the
 * plugin's PreToolUse guard denies them as defence in depth.
 */
import type { RunLog } from '../shared/ipc';
import {
  listTickets, readTicket, createTicket, writeRequirements,
  answerQuestion, setDesignGate, recallTicket, askQuestion,
  writeImplNotes, writeTestReport, prepareRun, finishRun, sendMessage,
} from './store/ticketStore';
import type {
  Criterion, Question, Assumption, CriterionResult,
} from '../shared/ticketSchema';
import type { GateVerdict, RoleId } from '../shared/types';

export interface ToolDeps {
  /** The activity feed for a ticket. Main supplies the in-memory feed; the default is empty. */
  readRunLog(id: string): RunLog | Promise<RunLog>;
}

const NO_FEED: ToolDeps = {
  readRunLog: () => ({ role: null, running: false, events: [] }),
};

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object' as const, properties, required,
});
const str = (description: string) => ({ type: 'string', description });

export const TOOL_DESCRIPTORS = [
  { name: 'list_tickets', description: 'List every Foreman ticket with its gate state.', inputSchema: obj({}) },
  { name: 'get_ticket', description: 'Read one ticket: summary, criteria, questions, gates.', inputSchema: obj({ id: str('Ticket id, e.g. FM-003') }, ['id']) },
  { name: 'create_ticket', description: 'Create a ticket at Intake.', inputSchema: obj({ title: str('Short title'), summary: str('What is being asked for') }, ['title']) },
  { name: 'write_requirements', description: 'Write acceptance criteria, assumptions, open questions, and whether the requirements are complete.', inputSchema: obj({ id: str('Ticket id'), completeness: str('complete | partial | blocked'), criteria: { type: 'array', description: 'Acceptance criteria', items: obj({ id: str('AC-1, AC-2, … — omit and one is assigned'), text: str('The criterion, as one testable consequence'), status: str('not_verified unless QA has run') }, ['text']) }, assumptions: { type: 'array', description: 'Decisions inferred without confirmation', items: obj({ id: str('A-1, A-2, … — omit and one is assigned'), text: str('The decision taken'), basis: str('The evidence it rests on') }, ['text', 'basis']) }, questions: { type: 'array', description: 'Open questions', items: obj({ id: str('Q-1, Q-2, … — omit and one is assigned'), text: str('The question') }, ['text']) }, reason: str('Required when completeness is blocked'), context: str('Background prose'), reply: str('A sentence or two to the person, in the ticket\'s chat: what changed and what you decided. Required whenever the last chat message is the person\'s; omit only on a first run.'), effort: str('small | standard | full — how much process this ticket needs. Decide it first. The store raises it if your criteria or assumptions exceed its cap, or if a small ticket carries an open question; it never lowers it.') }, ['id', 'completeness', 'criteria']) },
  { name: 'ask_question', description: 'Raise an open question on a ticket. Use only for a decision the repository cannot answer.', inputSchema: obj({ id: str('Ticket id'), text: str('The question') }, ['id', 'text']) },
  { name: 'write_impl_notes', description: 'Record what was built and which acceptance criteria it covers.', inputSchema: obj({ id: str('Ticket id'), covers: { type: 'array', description: 'Criterion ids this change set satisfies, e.g. ["AC-1","AC-2"]', items: str('A criterion id') }, branch: str('Branch the work sits on'), notes: str('What was built, in prose') }, ['id', 'covers']) },
  { name: 'write_test_report', description: 'Record per-criterion test results and the verdict gate that follows from them.', inputSchema: obj({ id: str('Ticket id'), verdict: str('PASS | CONCERNS | FAIL | NOT_VERIFIED'), results: { type: 'array', description: 'One entry per criterion', items: obj({ id: str('The criterion id this result is for, e.g. AC-1'), status: str('verified | failed | not_verified'), evidence: str('What was checked — a test name, a command, an observation') }, ['id', 'status', 'evidence']) }, command: str('The command a person can re-run'), notes: str('What was covered, in prose') }, ['id', 'verdict', 'results']) },
  { name: 'answer_question', description: 'Answer one open question on a ticket.', inputSchema: obj({ id: str('Ticket id'), question_id: str('Question id, e.g. Q-1'), answer: str('The answer') }, ['id', 'question_id', 'answer']) },
  { name: 'set_design_gate', description: 'Record a human decision on the design gate.', inputSchema: obj({ id: str('Ticket id'), verdict: str('PASS | CONCERNS | FAIL | WAIVED'), reason: str('Required for WAIVED') }, ['id', 'verdict']) },
  { name: 'recall_ticket', description: 'Send a ticket back to BA with a reason.', inputSchema: obj({ id: str('Ticket id'), reason: str('Why it is coming back') }, ['id', 'reason']) },
  { name: 'send_message', description: 'The person writes on a ticket\'s chat. Answers what BA asked, reopens the requirements, or recalls a built ticket, decided by the store from the ticket\'s state.', inputSchema: obj({ id: str('Ticket id'), text: str('The message') }, ['id', 'text']) },
  { name: 'advance_stage', description: 'Recompute a ticket stage from its gate state.', inputSchema: obj({ id: str('Ticket id') }, ['id']) },
  { name: 'prepare_run', description: 'Record that a role is starting on a ticket and return where it works: the project for BA, the ticket\'s worktree for Engineer and QA when the project is a git repository. Bookkeeping for the board, not for agents.', inputSchema: obj({ id: str('Ticket id'), role: str('ba | engineer | qa') }, ['id', 'role']) },
  { name: 'finish_run', description: 'Record that the run in flight on a ticket has ended.', inputSchema: obj({ id: str('Ticket id'), session_id: str('The session that ran it') }, ['id']) },
  { name: 'get_run_log', description: 'What the agent on a ticket is doing, read from its session transcript. For the board.', inputSchema: obj({ id: str('Ticket id') }, ['id']) },
] as const;

/**
 * Tools no agent may call. Enforced by construction: no role's MCP server is
 * built from them (session/roles.ts) and the plugin's PreToolUse guard denies
 * them by suffix. Listed here so that enforcement has one source of truth to
 * assert against.
 */
export const WITHHELD_FROM_AGENTS = [
  'answer_question',
  'set_design_gate',
  'recall_ticket',
  'send_message',
  'advance_stage',
  'prepare_run',
  'finish_run',
] as const;

export type ToolName = (typeof TOOL_DESCRIPTORS)[number]['name'];

/** Calls that can change what the board shows. Main pushes `foreman:changed` after each. */
export const MUTATING: ReadonlySet<ToolName> = new Set<ToolName>(
  TOOL_DESCRIPTORS.map((t) => t.name).filter((n) => !['list_tickets', 'get_ticket', 'get_run_log'].includes(n))
);

export function createTools(workspacePath: string, deps: Partial<ToolDeps> = {}) {
  const { readRunLog } = { ...NO_FEED, ...deps };

  return {
    list_tickets: async () => ({ tickets: await listTickets(workspacePath) }),

    get_ticket: async (p: { id?: string }) => {
      if (!p?.id) throw new Error('id is required');
      return await readTicket(workspacePath, p.id);
    },

    create_ticket: async (p: { title?: string; summary?: string }) => {
      if (!p?.title) throw new Error('title is required');
      return { id: await createTicket(workspacePath, { title: p.title, summary: p.summary ?? '' }) };
    },

    write_requirements: async (p: {
      id?: string;
      completeness?: string;
      criteria?: Criterion[];
      assumptions?: Assumption[];
      questions?: Question[];
      reason?: string;
      context?: string;
      effort?: unknown;
      reply?: string;
    }) => {
      if (!p?.id) throw new Error('id is required');
      // `needs_input` is the pre-2026-09-01 spelling of `partial`; accepted so
      // an older caller does not break, normalised so only one value is stored.
      const raw = p.completeness === 'needs_input' ? 'partial' : p.completeness;
      if (raw !== 'complete' && raw !== 'partial' && raw !== 'blocked') {
        throw new Error("completeness must be 'complete', 'partial' or 'blocked'");
      }
      if (raw === 'blocked' && !p.reason?.trim()) {
        throw new Error('A blocked ticket needs a reason.');
      }
      await writeRequirements(workspacePath, p.id, {
        completeness: raw,
        criteria: p.criteria ?? [],
        assumptions: p.assumptions,
        questions: p.questions,
        reason: p.reason,
        context: p.context,
        effort: p.effort,
        reply: p.reply,
      });
      return { ok: true };
    },

    ask_question: async (p: { id?: string; text?: string }) => {
      if (!p?.id) throw new Error('id is required');
      if (!p.text?.trim()) throw new Error('text is required');
      return { question_id: await askQuestion(workspacePath, p.id, p.text) };
    },

    write_impl_notes: async (p: {
      id?: string; covers?: string[]; branch?: string; notes?: string;
    }) => {
      if (!p?.id) throw new Error('id is required');
      if (!Array.isArray(p.covers) || p.covers.length === 0) {
        throw new Error('covers must name at least one criterion');
      }
      await writeImplNotes(workspacePath, p.id, {
        covers: p.covers, branch: p.branch, notes: p.notes,
      });
      return { ok: true };
    },

    write_test_report: async (p: {
      id?: string; verdict?: string; results?: CriterionResult[];
      command?: string; notes?: string;
    }) => {
      if (!p?.id) throw new Error('id is required');
      // WAIVED is absent on purpose. Waiving is a person's judgement, and an
      // agent that could waive its own gate is the failure this prevents.
      const allowed = ['PASS', 'CONCERNS', 'FAIL', 'NOT_VERIFIED'];
      if (!p.verdict || !allowed.includes(p.verdict)) {
        throw new Error(`verdict must be one of ${allowed.join(', ')}`);
      }
      await writeTestReport(workspacePath, p.id, {
        verdict: p.verdict as GateVerdict,
        results: p.results ?? [],
        command: p.command,
        notes: p.notes,
      });
      return { ok: true };
    },

    answer_question: async (p: { id?: string; question_id?: string; answer?: string }) => {
      if (!p?.id || !p?.question_id) throw new Error('id and question_id are required');
      if (!p.answer?.trim()) throw new Error('answer is required');
      await answerQuestion(workspacePath, p.id, p.question_id, p.answer);
      return { ok: true };
    },

    set_design_gate: async (p: { id?: string; verdict?: string; reason?: string }) => {
      if (!p?.id) throw new Error('id is required');
      await setDesignGate(workspacePath, p.id, p.verdict as GateVerdict, p.reason);
      return { ok: true };
    },

    recall_ticket: async (p: { id?: string; reason?: string }) => {
      if (!p?.id) throw new Error('id is required');
      await recallTicket(workspacePath, p.id, p.reason ?? '');
      return { ok: true };
    },

    send_message: async (p: { id?: string; text?: string }) => {
      if (!p?.id) throw new Error('id is required');
      if (!p.text?.trim()) throw new Error('text is required');
      return await sendMessage(workspacePath, p.id, p.text);
    },

    advance_stage: async (p: { id?: string }) => {
      if (!p?.id) throw new Error('id is required');
      // Reconciliation happens on every requirements write; this re-runs it on demand.
      const rec = await readTicket(workspacePath, p.id);
      return { stage: rec.ticket.stage };
    },

    prepare_run: async (p: { id?: string; role?: string }) => {
      if (!p?.id) throw new Error('id is required');
      if (!p.role) throw new Error('role is required');
      return await prepareRun(workspacePath, p.id, p.role as RoleId);
    },

    finish_run: async (p: { id?: string; session_id?: string; orphaned?: boolean }) => {
      if (!p?.id) throw new Error('id is required');
      await finishRun(workspacePath, p.id, p.session_id, { orphaned: Boolean(p.orphaned) });
      return { ok: true };
    },

    get_run_log: async (p: { id?: string }) => {
      if (!p?.id) throw new Error('id is required');
      const rec = await readTicket(workspacePath, p.id);
      const runs = rec.ticket.runs ?? [];
      const current = rec.ticket.run ?? runs[runs.length - 1];
      if (!current) return { role: null, running: false, events: [] } satisfies RunLog;
      const feed = await readRunLog(p.id);
      return { role: current.role, running: Boolean(rec.ticket.run), events: feed.events } satisfies RunLog;
    },
  };
}

export type ToolTable = ReturnType<typeof createTools>;
