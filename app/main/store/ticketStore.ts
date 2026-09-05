import { readFile, writeFile, rename, mkdir, readdir, access } from 'node:fs/promises';
import path from 'node:path';
import { parseFrontmatter, serializeFrontmatter, FrontmatterError } from './frontmatter';
import { gateDecision } from './gateDecision';
import { deriveStage } from './stageDecision';
import { criterionHash } from './hash';
import { verdictFromResults, worseOf } from './verdictDecision';
import { resolveEffort, isEffort } from './effortDecision';
import { ensureWorktree, commitAll, currentBranch, mergeBase } from './worktree';
import type {
  TicketFile, RequirementsFile, TicketRecord, Criterion, Question, GateRecord,
  Completeness, Assumption, ImplNotesFile, TestReportFile, CriterionResult, RunRecord, Shipped,
  ChatFile, ChatMessage,
} from '../../shared/ticketSchema';
import type { GateVerdict, RoleId } from '../../shared/types';

const DIR = '.foreman';
const TICKET = 'ticket.md';
const REQUIREMENTS = 'requirements.md';
const IMPL_NOTES = 'impl-notes.md';
const TEST_REPORT = 'test-report.md';
const CHAT = 'chat.md';

const ticketDir = (root: string, id: string) => path.join(root, DIR, id);
const now = () => new Date().toISOString();

/** Write via temp file plus rename so a reader never sees a half-written ticket. */
async function writeAtomic(file: string, contents: string): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(tmp, contents, 'utf8');
  await rename(tmp, file);
}

/**
 * Next id in an `AC-n` / `Q-n` / `A-n` sequence, taken from the highest number
 * present rather than the array length — a deleted entry must never cause a new
 * item to collide with a surviving one.
 */
function nextId(existing: Array<{ id?: string }>, prefix: string): string {
  const highest = existing.reduce((max, item) => {
    const m = /^[A-Za-z]+-(\d+)$/.exec(item?.id ?? '');
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  return `${prefix}-${highest + 1}`;
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Parse one role file, or `null` when it is absent. A parse failure comes back
 * as `'unparseable'` so the caller can decide whether to surface it or hold —
 * the same three-way shape `reconcile` already uses for requirements.
 */
/** The first string among the given keys, or '' — agents name this field variously. */
function textOf(raw: unknown, keys: string[]): string {
  if (typeof raw === 'string') return raw.trim();
  if (typeof raw !== 'object' || raw === null) return '';
  for (const k of keys) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

const fields = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};

/**
 * Coerce whatever an agent sent into criteria the rest of the pipeline can use.
 *
 * Observed live on 2026-09-01: BA wrote 26 criteria as plain strings, because
 * nothing declared the shape — not the tool's `inputSchema`, not `agents/ba.md`.
 * Assumptions came back correct from the same run purely because that one field
 * happened to be documented. A string array is a fair reading of "acceptance
 * criteria", so the shape is now declared *and* accepted defensively here: a
 * prompt is not a contract, and the cost of getting this wrong is not cosmetic.
 * An id-less criterion cannot be matched by `write_impl_notes` or by a QA
 * result, so the ticket becomes unworkable while looking fine on the board.
 *
 * Unknown keys survive, ids the agent supplied are kept, and an entry with no
 * text at all is dropped — a criterion with nothing to test is not a criterion,
 * and a blank row is worse than an absent one.
 */
function normaliseCriteria(raw: unknown): Criterion[] {
  if (!Array.isArray(raw)) return [];
  const out: Criterion[] = [];
  for (const item of raw) {
    const text = textOf(item, ['text', 'description', 'criterion', 'title']);
    if (!text) continue;
    const src = fields(item);
    const status = src.status === 'verified' || src.status === 'failed' ? src.status : 'not_verified';
    const id = typeof src.id === 'string' && src.id.trim() ? src.id.trim() : nextId(out, 'AC');
    out.push({ ...src, id, text, status } as Criterion);
  }
  return out;
}

/** The same coercion for assumptions, which carry their evidence in `basis`. */
function normaliseAssumptions(raw: unknown): Assumption[] {
  if (!Array.isArray(raw)) return [];
  const out: Assumption[] = [];
  for (const item of raw) {
    const text = textOf(item, ['text', 'assumption', 'decision']);
    if (!text) continue;
    const src = fields(item);
    const id = typeof src.id === 'string' && src.id.trim() ? src.id.trim() : nextId(out, 'A');
    out.push({ ...src, id, text, basis: textOf(item, ['basis', 'evidence']) } as Assumption);
  }
  return out;
}

/** The same coercion for questions. An agent-sent question is always unanswered. */
function normaliseQuestions(raw: unknown): Question[] {
  if (!Array.isArray(raw)) return [];
  const out: Question[] = [];
  for (const item of raw) {
    const text = textOf(item, ['text', 'question']);
    if (!text) continue;
    const src = fields(item);
    const id = typeof src.id === 'string' && src.id.trim() ? src.id.trim() : nextId(out, 'Q');
    out.push({
      ...src,
      id,
      text,
      asked_by: typeof src.asked_by === 'string' ? src.asked_by : 'ba',
      asked_at: typeof src.asked_at === 'string' ? src.asked_at : now(),
      answer: typeof src.answer === 'string' ? src.answer : null,
      answered_at: typeof src.answered_at === 'string' ? src.answered_at : null,
    } as Question);
  }
  return out;
}

async function readRoleFile<T>(dir: string, name: string): Promise<T | null | 'unparseable'> {
  const file = path.join(dir, name);
  if (!(await exists(file))) return null;
  try {
    return parseFrontmatter<T>(await readFile(file, 'utf8')).data;
  } catch (err) {
    if (err instanceof FrontmatterError) return 'unparseable';
    throw err;
  }
}

/** What impl-notes.md proves: that it exists and names a criterion, and when it was written. */
async function implEvidence(dir: string): Promise<{ implemented: boolean; implementedAt?: string }> {
  const notes = await readRoleFile<ImplNotesFile>(dir, IMPL_NOTES);
  const implemented = notes !== null && notes !== 'unparseable'
    && Array.isArray(notes.covers) && notes.covers.length > 0;
  const implementedAt =
    implemented && typeof (notes as ImplNotesFile).written_at === 'string'
      ? (notes as ImplNotesFile).written_at
      : undefined;
  return { implemented, implementedAt };
}

async function isImplemented(dir: string): Promise<boolean> {
  return (await implEvidence(dir)).implemented;
}

async function writeTicketFile(
  root: string, id: string, data: TicketFile, body: string,
  opts: { touch?: boolean } = {}
): Promise<void> {
  // Bookkeeping writes (run / runs) leave `updated` alone: the autopilot's spin
  // guard compares it with a run's `ended_at`, and a write that bumped it on
  // finish would make every stalled ticket look freshly changed.
  if (opts.touch !== false) data.updated = now();
  await writeAtomic(path.join(ticketDir(root, id), TICKET), serializeFrontmatter(data, body));
}

export async function readTicket(root: string, id: string): Promise<TicketRecord> {
  const dir = ticketDir(root, id);

  let ticket: TicketFile;
  let summary: string;
  try {
    const raw = await readFile(path.join(dir, TICKET), 'utf8');
    const parsed = parseFrontmatter<TicketFile>(raw);
    ticket = parsed.data;
    summary = parsed.body;
  } catch (err) {
    // A directory under .foreman/ that cannot yield a ticket is shown as
    // malformed, never dropped and never fatal. That covered a parse failure
    // from the start; the missing-spine case was found live, where one such
    // directory threw ENOENT out of listTickets and took the whole board down
    // with an error banner instead of showing one bad card.
    // Only when the directory itself is there. A ticket id that names no
    // directory at all does not exist, and `get_ticket` on it must still fail
    // rather than hand back an empty card.
    const missing = (err as NodeJS.ErrnoException)?.code === 'ENOENT' && (await exists(dir));
    if (err instanceof FrontmatterError || missing) {
      return {
        ticket: {
          id, title: id, stage: 'intake', created: '', updated: '',
          gates: {}, retry: { attempt: 0, limit: 3 },
        },
        summary: '',
        requirements: null,
        implNotes: null,
        testReport: null,
        malformed: {
          file: path.join(DIR, id, TICKET),
          reason: missing ? 'No ticket.md in this directory.' : (err as FrontmatterError).message,
        },
      };
    }
    throw err;
  }

  let requirements: RequirementsFile | null = null;
  const reqPath = path.join(dir, REQUIREMENTS);
  if (await exists(reqPath)) {
    try {
      requirements = parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8')).data;
      // Files written before Plan 7 have no effort. Standard is what they were.
      if (!isEffort(requirements.effort)) requirements.effort = 'standard';
    } catch (err) {
      if (err instanceof FrontmatterError) {
        return {
          ticket, summary, requirements: null, implNotes: null, testReport: null,
          malformed: { file: path.join(DIR, id, REQUIREMENTS), reason: err.message },
        };
      }
      throw err;
    }
  }

  const implNotes = await readRoleFile<ImplNotesFile>(dir, IMPL_NOTES);
  if (implNotes === 'unparseable') {
    return {
      ticket, summary, requirements, implNotes: null, testReport: null,
      malformed: { file: path.join(DIR, id, IMPL_NOTES), reason: 'Could not be read.' },
    };
  }

  const testReport = await readRoleFile<TestReportFile>(dir, TEST_REPORT);
  if (testReport === 'unparseable') {
    return {
      ticket, summary, requirements, implNotes, testReport: null,
      malformed: { file: path.join(DIR, id, TEST_REPORT), reason: 'Could not be read.' },
    };
  }

  const chat = await readChat(root, id);
  if (chat === 'unparseable') {
    return {
      ticket, summary, requirements, implNotes, testReport, chat: null,
      malformed: { file: path.join(DIR, id, CHAT), reason: 'Could not be read.' },
    };
  }

  return { ticket, summary, requirements, implNotes, testReport, chat };
}

// ---------------------------------------------------------------------------
// Plan 12: the chat. One file per ticket, frontmatter only; the request is
// its first message, BA's questions and replies land in it through BA's own
// tools, and the person's messages through `sendMessage`. Main writes all of
// it (constraint 9).
// ---------------------------------------------------------------------------

/** The conversation, or `null` when the ticket has none yet. */
export async function readChat(root: string, id: string): Promise<ChatFile | null | 'unparseable'> {
  const raw = await readRoleFile<Record<string, unknown>>(ticketDir(root, id), CHAT);
  if (raw === null || raw === 'unparseable') return raw;
  const messages = Array.isArray(raw.messages)
    ? (raw.messages as unknown[]).filter((m): m is ChatMessage =>
        typeof m === 'object' && m !== null && typeof (m as ChatMessage).text === 'string')
    : [];
  return { ...raw, messages };
}

/** Append one entry, numbered `M-n` from what is on disk. Returns its id. */
async function appendMessage(
  root: string,
  id: string,
  entry: { from: ChatMessage['from']; text: string; question_id?: string; answers?: string[] }
): Promise<string> {
  const text = entry.text.trim();
  if (!text) throw new Error('A message needs text.');
  const existing = await readChat(root, id);
  const chat: ChatFile = existing && existing !== 'unparseable' ? existing : { messages: [] };
  const message: ChatMessage = { id: nextId(chat.messages, 'M'), from: entry.from, at: now(), text };
  if (entry.question_id) message.question_id = entry.question_id;
  if (entry.answers?.length) message.answers = entry.answers;
  chat.messages = [...chat.messages, message];
  await writeAtomic(path.join(ticketDir(root, id), CHAT), serializeFrontmatter(chat, ''));
  return message.id;
}

export interface SentMessage {
  id: string;
  /** Questions the message closed. */
  answered: string[];
  /** Whether the ticket was past the design gate and came back to BA. */
  recalled: boolean;
}

/**
 * A person's message (Plan 12, spec A18). What it does is decided here from
 * the ticket's state, never by the person choosing a verb: it answers every
 * open question, reopens the requirements so BA must assert completeness
 * again (a message never advances a ticket), and past the design gate it is
 * a recall with the message as the reason. At Review or Shipped the chat
 * offers a new ticket instead, so this refuses there. Main interrupts a BA
 * in flight *before* calling this, so BA never finishes on a chat it did
 * not read.
 */
export async function sendMessage(root: string, id: string, text: string): Promise<SentMessage> {
  const body = text.trim();
  if (!body) throw new Error('A message needs text.');
  const dir = ticketDir(root, id);
  const { data: ticket } = parseFrontmatter<TicketFile>(await readFile(path.join(dir, TICKET), 'utf8'));
  if (ticket.shipped) throw new Error('This ticket has shipped. Ask for more as a new request.');
  if (ticket.stage === 'review') {
    throw new Error('This ticket is ready. Ask for more as a new request, or send it back to BA if it is wrong.');
  }

  // The questions first, so the message can name what it closed.
  const answered: string[] = [];
  const reqPath = path.join(dir, REQUIREMENTS);
  let requirements: { data: RequirementsFile; body: string } | null = null;
  if (await exists(reqPath)) {
    try {
      requirements = parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8'));
    } catch {
      requirements = null;
    }
  }
  if (requirements) {
    const stamp = now();
    for (const q of requirements.data.questions ?? []) {
      if (q.answer === null || q.answer === undefined) {
        q.answer = body;
        q.answered_at = stamp;
        answered.push(q.id);
      }
    }
    // Every message is intake: BA re-asserts completeness after it, so no
    // reconcile can advance the ticket on the person's words alone. A
    // blocked ticket is unblocked the same way — the person just said more
    // about what it is for.
    requirements.data.completeness = 'partial';
    delete requirements.data.reason;
  }

  const messageId = await appendMessage(root, id, { from: 'person', text: body, answers: answered });
  if (requirements) await writeAtomic(reqPath, serializeFrontmatter(requirements.data, requirements.body));

  const design = ticket.gates.design;
  const recalled = Boolean(design && (design.verdict === 'PASS' || design.verdict === 'WAIVED'));
  if (recalled) {
    await recallTicket(root, id, body);
  } else {
    // Touch the ticket: the person acted, so the spin guard must not read the
    // last BA run as stalled. Stage is left alone; an intake ticket stays at
    // Intake until BA writes.
    const { data: fresh, body: ticketBody } = parseFrontmatter<TicketFile>(
      await readFile(path.join(dir, TICKET), 'utf8')
    );
    await writeTicketFile(root, id, fresh, ticketBody);
  }
  return { id: messageId, answered, recalled };
}

export async function listTickets(root: string): Promise<TicketRecord[]> {
  const base = path.join(root, DIR);
  if (!(await exists(base))) return [];
  const entries = await readdir(base, { withFileTypes: true });
  const ids = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  return Promise.all(ids.map((id) => readTicket(root, id)));
}

export async function createTicket(
  root: string,
  input: { title: string; summary: string }
): Promise<string> {
  const base = path.join(root, DIR);
  await mkdir(base, { recursive: true });
  const entries = await readdir(base, { withFileTypes: true });
  const highest = entries
    .filter((e) => e.isDirectory() && /^FM-\d{3}$/.test(e.name))
    .reduce((max, e) => Math.max(max, Number(e.name.slice(3))), 0);
  const id = `FM-${String(highest + 1).padStart(3, '0')}`;

  const stamp = now();
  const ticket: TicketFile = {
    id,
    title: input.title,
    stage: 'intake',
    created: stamp,
    updated: stamp,
    gates: {},
    retry: { attempt: 0, limit: 3 },
  };
  await writeAtomic(
    path.join(ticketDir(root, id), TICKET),
    serializeFrontmatter(ticket, `\n${input.summary}\n`)
  );
  // The request is the first message (Plan 12): the intake box already is
  // the start of the conversation.
  if (input.summary.trim()) await appendMessage(root, id, { from: 'person', text: input.summary });
  return id;
}

/** Apply the gate decision after any write that could change it. */
async function reconcile(root: string, id: string): Promise<void> {
  const dir = ticketDir(root, id);
  const raw = await readFile(path.join(dir, TICKET), 'utf8');
  const { data: ticket, body } = parseFrontmatter<TicketFile>(raw);

  let requirements: RequirementsFile | null | 'unparseable' = null;
  const reqPath = path.join(dir, REQUIREMENTS);
  if (await exists(reqPath)) {
    try {
      requirements = parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8')).data;
    } catch {
      requirements = 'unparseable';
    }
  }

  // A human decision already on the gate is never overwritten by the automatic one.
  if (ticket.gates.design?.by === 'human') return;

  const decision = gateDecision(requirements);
  if (decision.kind === 'advance') {
    ticket.gates.design = { verdict: 'PASS', at: now(), by: 'auto' };
  } else {
    delete ticket.gates.design;
  }
  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    ...(await implEvidence(dir)),
    retry: ticket.retry,
    shipped: Boolean(ticket.shipped),
  });
  await writeTicketFile(root, id, ticket, body);
}

export async function writeRequirements(
  root: string,
  id: string,
  input: {
    completeness: Completeness;
    criteria: Criterion[];
    questions?: Question[];
    assumptions?: Assumption[];
    reason?: string;
    context?: string;
    /** Whatever BA declared. `unknown` on purpose: the store decides what is recorded. */
    effort?: unknown;
    /** A sentence or two to the person, recorded in the chat as BA's (Plan 12). */
    reply?: string;
  }
): Promise<void> {
  const file = path.join(ticketDir(root, id), REQUIREMENTS);

  let existing: Record<string, unknown> = {};
  let body = '';
  if (await exists(file)) {
    try {
      const parsed = parseFrontmatter<Record<string, unknown>>(await readFile(file, 'utf8'));
      existing = parsed.data;
      body = parsed.body;
    } catch {
      // A malformed file is replaced wholesale rather than blocking BA forever.
      existing = {};
    }
  }

  // The person wrote and BA is answering with requirements and no words.
  // Seen live three runs in a row (Plan 12), with the rubric, the tool
  // description and the prompt all asking for `reply`; a refused write is
  // the one signal an agent never skims. A first run has no requirements on
  // disk and the request is the last message, so it is never refused; a
  // `Send back` recall adds no message, so neither is that.
  const questionsOpen = normaliseQuestions(input.questions ?? []).length > 0;
  if (!input.reply?.trim() && !questionsOpen && await personSpokeSince(root, id, existing.written_at)) {
    throw new Error(
      `The person wrote on ticket ${id} and this write answers them with nothing. ` +
      'Add `reply`: a sentence or two on what changed and what you decided, then write again.'
    );
  }

  // Omitting `assumptions` preserves what is on disk. A BA re-run that only
  // revises criteria must not erase the record of what it previously inferred —
  // that record is the entire post-hoc review surface for an unattended advance.
  //
  // Numbering accumulates into the output, not the input. The previous version
  // read `merged.slice(0, i)` — the raw prefix — so when nothing arrived
  // pre-numbered every entry saw a prefix with no ids and got `A-1`. Twelve
  // identical ids reached disk before an Engineer session blocked on the
  // ticket reported it.
  const assumptions = normaliseAssumptions(
    input.assumptions ?? (existing.assumptions as Assumption[] | undefined) ?? []
  );

  const criteria = normaliseCriteria(input.criteria);
  const questions = normaliseQuestions(
    input.questions ?? (existing.questions as Question[] | undefined) ?? []
  );

  // Effort follows the same merge rule as assumptions: omitted means "what I
  // said last time". The declaration is taken from disk and re-resolved
  // against the new counts, so a revised criteria list can still raise the
  // label. A stale `effort_declared` is dropped first so it cannot survive a
  // re-run that fits again.
  const declared =
    input.effort !== undefined
      ? input.effort
      : (existing.effort_declared ?? existing.effort);
  const resolved = resolveEffort(declared, {
    criteria: criteria.length,
    assumptions: assumptions.length,
    questions: questions.filter((q) => q.answer === null || q.answer === undefined).length,
  });

  const data: Record<string, unknown> = {
    ...existing,
    completeness: input.completeness,
    criteria,
    questions,
    assumptions,
    effort: resolved.effort,
    // When BA last wrote. The chat compares a person's message against it (Plan 12).
    written_at: now(),
  };
  delete data.effort_declared;
  if (resolved.declared) data.effort_declared = resolved.declared;
  if (input.reason?.trim()) data.reason = input.reason.trim();

  const nextBody = input.context !== undefined ? `\n## Context\n\n${input.context}\n` : body;

  await writeAtomic(file, serializeFrontmatter(data, nextBody));
  await reconcile(root, id);

  // Seen live on the first chat run: BA put its five questions inside this
  // call rather than through `ask_question`, and the chat showed none of
  // them. A question is a question whichever tool carried it, so every open
  // question that is new to the file lands in the chat here too.
  const known = new Set(
    ((existing.questions as Question[] | undefined) ?? []).map((q) => q?.id).filter(Boolean)
  );
  for (const q of questions) {
    if (known.has(q.id) || (q.answer !== null && q.answer !== undefined)) continue;
    await appendMessage(root, id, { from: 'ba', text: q.text, question_id: q.id });
  }
  if (input.reply?.trim()) await appendMessage(root, id, { from: 'ba', text: input.reply });
}

/**
 * Whether the person wrote after BA's last requirements write: the chat's
 * last message is theirs and newer than `written_at`. On a first run there
 * is no `written_at`, so the request itself never counts; a `Send back`
 * recall adds no message, so it never counts either. A file from before
 * Plan 12 has no `written_at` and is never refused.
 */
async function personSpokeSince(root: string, id: string, writtenAt: unknown): Promise<boolean> {
  if (typeof writtenAt !== 'string') return false;
  const chat = await readChat(root, id);
  if (!chat || chat === 'unparseable') return false;
  const last = chat.messages[chat.messages.length - 1];
  return last !== undefined && last.from === 'person' && last.at > writtenAt;
}

export async function answerQuestion(
  root: string,
  id: string,
  questionId: string,
  answer: string
): Promise<void> {
  const file = path.join(ticketDir(root, id), REQUIREMENTS);
  const { data, body } = parseFrontmatter<RequirementsFile>(await readFile(file, 'utf8'));

  const question = (data.questions ?? []).find((q) => q.id === questionId);
  if (!question) throw new Error(`No question ${questionId} on ticket ${id}`);

  question.answer = answer;
  question.answered_at = now();

  await writeAtomic(file, serializeFrontmatter(data, body));
  await reconcile(root, id);
}

export async function setDesignGate(
  root: string,
  id: string,
  verdict: GateVerdict,
  reason?: string
): Promise<void> {
  if (verdict === 'WAIVED' && !reason?.trim()) {
    throw new Error('A waived gate needs a reason.');
  }
  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );

  const record: GateRecord = { verdict, at: now(), by: 'human' };
  if (reason?.trim()) record.reason = reason.trim();
  ticket.gates.design = record;
  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    ...(await implEvidence(dir)),
    retry: ticket.retry,
    shipped: Boolean(ticket.shipped),
  });

  await writeTicketFile(root, id, ticket, body);
}

export async function recallTicket(root: string, id: string, reason: string): Promise<void> {
  if (!reason.trim()) throw new Error('A recall needs a reason.');
  const dir = ticketDir(root, id);

  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );
  delete ticket.gates.design;
  // A recalled ticket has no valid QA verdict either: the criteria it was
  // tested against are the ones being revised.
  delete ticket.gates.verdict;
  ticket.stage = 'ba';
  ticket.recall_reason = reason.trim();
  // A person re-opening the requirements starts the loop over.
  ticket.retry = { ...(ticket.retry ?? { attempt: 0, limit: 3 }), attempt: 0 };
  await writeTicketFile(root, id, ticket, body);

  // Reopen requirements so BA is asked to revise rather than re-assert completeness.
  const reqPath = path.join(dir, REQUIREMENTS);
  if (await exists(reqPath)) {
    const parsed = parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8'));
    parsed.data.completeness = 'partial';
    await writeAtomic(reqPath, serializeFrontmatter(parsed.data, parsed.body));
  }
}

const ROLES: ReadonlySet<string> = new Set(['ba', 'engineer', 'qa']);
const RUN_HISTORY = 20;

/** Where a role's session works. `worktree` and `branch` are present only when the store gave it one. */
export interface RunPlace {
  cwd: string;
  worktree?: string;
  branch?: string;
}

/**
 * Record that a role's session is starting and say where it works: the
 * project for BA, the ticket's worktree for Engineer and QA when the project
 * is a git repository (Plan 8b, spec A13). The worktree is created on the
 * first such call and recorded on the ticket with its branch and base, so
 * `get_ticket` can tell the role where to work and Plan 9 can sync it.
 * Withheld from agents: an agent that could mark itself running could also
 * hide itself.
 */
export async function prepareRun(root: string, id: string, role: RoleId): Promise<RunPlace> {
  if (!ROLES.has(role)) throw new Error(`Unknown role: ${String(role)}`);
  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );

  let place: RunPlace = { cwd: root };
  if (role !== 'ba') {
    const wt = await ensureWorktree(root, id);
    if (wt) {
      ticket.worktree = wt.worktree;
      ticket.branch = wt.branch;
      ticket.base = wt.base;
      place = { cwd: wt.worktree, worktree: wt.worktree, branch: wt.branch };
    }
  }

  ticket.run = { role, started_at: now() };
  await writeTicketFile(root, id, ticket, body, { touch: false });
  return place;
}

/**
 * The store's commit of a role's work — the record that the notes about to be
 * written describe what is on the branch. Runs before the notes are written,
 * so a git failure leaves the ticket where it was. A ticket with no worktree
 * has nothing to commit.
 */
async function commitRoleWork(ticket: TicketFile, role: RoleId): Promise<string | undefined> {
  if (typeof ticket.worktree !== 'string') return undefined;
  const sha = await commitAll(ticket.worktree, `${ticket.id}: ${ticket.title} (${role})`);
  return sha ?? undefined;
}

/** Close the run in flight, keeping it in `runs` with the session that ran it. */
/**
 * Close the run in flight. Bookkeeping, so it does not touch `updated` — a run
 * that ended with no evidence must look stalled, not fresh. The one exception
 * is a run being closed because the process running it died (`orphaned`):
 * that run did not end on its own, so the ticket is touched and the next
 * start is allowed.
 */
export async function finishRun(
  root: string,
  id: string,
  sessionId?: string,
  opts: { orphaned?: boolean } = {}
): Promise<void> {
  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );
  const run = ticket.run;
  if (!run) return;
  const closed: RunRecord = { ...run, ended_at: now() };
  if (sessionId) closed.session_id = sessionId;
  ticket.runs = [...(ticket.runs ?? []), closed].slice(-RUN_HISTORY);
  delete ticket.run;
  await writeTicketFile(root, id, ticket, body, { touch: Boolean(opts.orphaned) });
}

/**
 * BA raising an open question.
 *
 * Unlike `answerQuestion` this creates requirements.md if it is absent, because
 * a question is a legitimate first output: a ticket whose intent is unclear
 * should stop before criteria get invented for it.
 */
export async function askQuestion(
  root: string,
  id: string,
  text: string,
  askedBy = 'ba'
): Promise<string> {
  if (!text.trim()) throw new Error('A question needs text.');
  const file = path.join(ticketDir(root, id), REQUIREMENTS);

  let data: RequirementsFile;
  let body = '';
  if (await exists(file)) {
    const parsed = parseFrontmatter<RequirementsFile>(await readFile(file, 'utf8'));
    data = parsed.data;
    body = parsed.body;
  } else {
    data = { completeness: 'partial', criteria: [], questions: [], assumptions: [] };
  }

  const questions = Array.isArray(data.questions) ? data.questions : [];
  const questionId = nextId(questions, 'Q');
  questions.push({
    id: questionId,
    asked_by: askedBy,
    asked_at: now(),
    text: text.trim(),
    answer: null,
    answered_at: null,
  });
  data.questions = questions;

  await writeAtomic(file, serializeFrontmatter(data, body));
  await reconcile(root, id);
  // The question is a chat entry too (Plan 12): one record, read two ways.
  await appendMessage(root, id, { from: askedBy === 'ba' ? 'ba' : 'person', text, question_id: questionId });
  return questionId;
}

/**
 * Engineer's record of what it built.
 *
 * `covers` is validated against the criteria on disk rather than trusted. An
 * Engineer that claims a criterion nobody wrote has either misread the ticket
 * or invented the requirement, and both are worth stopping at the write.
 */
export async function writeImplNotes(
  root: string,
  id: string,
  input: { covers: string[]; branch?: string; notes?: string }
): Promise<void> {
  if (!Array.isArray(input.covers) || input.covers.length === 0) {
    throw new Error('Implementation notes must name the criteria they cover.');
  }

  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );

  const design = ticket.gates.design;
  if (!design || (design.verdict !== 'PASS' && design.verdict !== 'WAIVED')) {
    throw new Error(`Ticket ${id} has not passed the design gate.`);
  }

  const requirements = await readRoleFile<RequirementsFile>(dir, REQUIREMENTS);
  const known = new Set(
    requirements && requirements !== 'unparseable'
      ? (requirements.criteria ?? []).map((c) => c.id)
      : []
  );
  const unknown = input.covers.filter((c) => !known.has(c));
  if (unknown.length > 0) {
    throw new Error(`No such criteria on ${id}: ${unknown.join(', ')}`);
  }

  const commit = await commitRoleWork(ticket, 'engineer');
  // A merge left in progress by a sync (Plan 9) is completed by that commit;
  // the conflict record goes with it, and the ticket walks to QA below.
  delete ticket.sync;

  const existing = await readRoleFile<Record<string, unknown>>(dir, IMPL_NOTES);
  const writtenAt = now();
  const data: Record<string, unknown> = {
    ...(existing && existing !== 'unparseable' ? existing : {}),
    covers: input.covers,
    written_at: writtenAt,
  };
  if (typeof ticket.branch === 'string') data.branch = ticket.branch;
  else if (input.branch?.trim()) data.branch = input.branch.trim();
  if (commit) data.commit = commit;
  else delete data.commit;

  await writeAtomic(
    path.join(dir, IMPL_NOTES),
    serializeFrontmatter(data, input.notes ? `\n${input.notes}\n` : '')
  );

  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    implemented: true,
    implementedAt: writtenAt,
    retry: ticket.retry,
    shipped: Boolean(ticket.shipped),
  });
  await writeTicketFile(root, id, ticket, body);
}

/**
 * QA's record of what it ran, and the verdict gate that follows from it.
 *
 * QA sets this gate — it is QA reporting its own result, which is exactly what
 * the design gate is not. What QA does not get is the last word on how good
 * that result was: the recorded verdict is the worse of what QA claimed and
 * what the results support, so a missing or unevidenced criterion cannot be
 * laundered into a PASS.
 */
export async function writeTestReport(
  root: string,
  id: string,
  input: {
    verdict: GateVerdict;
    results: CriterionResult[];
    command?: string;
    notes?: string;
  }
): Promise<void> {
  if (input.verdict === 'WAIVED') {
    throw new Error('Only a person can waive a gate.');
  }

  const dir = ticketDir(root, id);
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );

  if (!(await isImplemented(dir))) {
    throw new Error(`Ticket ${id} has no implementation to test.`);
  }

  // Read with the body, not through readRoleFile: the criteria are rewritten
  // below and the file's prose context has to survive that.
  const reqPath = path.join(dir, REQUIREMENTS);
  if (!(await exists(reqPath))) {
    throw new Error(`Ticket ${id} has no requirements to test against.`);
  }
  const { data: requirements, body: reqBody } =
    parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8'));

  const results = Array.isArray(input.results) ? input.results : [];
  const criteria = requirements.criteria ?? [];
  const verdict = worseOf(input.verdict, verdictFromResults(criteria, results));

  const commit = await commitRoleWork(ticket, 'qa');
  // What this report was checked against (Plan 9): the fork point of the
  // project's branch and the ticket's. A pending re-check is settled by it.
  if (typeof ticket.branch === 'string') {
    const onto = await currentBranch(root);
    const against = onto ? await mergeBase(root, onto, ticket.branch) : null;
    if (against) ticket.checked_against = against;
  }
  delete ticket.recheck;
  const reportData: Record<string, unknown> = { verdict, results };
  if (input.command?.trim()) reportData.command = input.command.trim();
  if (commit) reportData.commit = commit;
  await writeAtomic(
    path.join(dir, TEST_REPORT),
    serializeFrontmatter(reportData, input.notes ? `\n${input.notes}\n` : '')
  );

  // Mirror each result onto its criterion, stamped with the text that was
  // actually verified. `effectiveStatus` reads that hash back, so a criterion
  // BA later rewrites stops counting as verified without anyone re-running QA.
  const byId = new Map(results.map((r) => [r.id, r]));
  for (const criterion of criteria) {
    const result = byId.get(criterion.id);
    if (!result || !result.evidence?.trim()) {
      criterion.status = 'not_verified';
      delete criterion.verified_text_hash;
      continue;
    }
    criterion.status = result.status;
    criterion.verified_text_hash = criterionHash(criterion.text);
  }
  await writeAtomic(reqPath, serializeFrontmatter(requirements, reqBody));

  ticket.gates.verdict = { verdict, at: now(), by: 'qa' };
  // A failure that Engineer will be asked to fix is an attempt. CONCERNS is not:
  // everything passed. The count is what bounds the loop.
  if (verdict === 'FAIL' || verdict === 'NOT_VERIFIED') {
    const retry = ticket.retry ?? { attempt: 0, limit: 3 };
    ticket.retry = { ...retry, attempt: retry.attempt + 1 };
  }
  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    ...(await implEvidence(dir)),
    retry: ticket.retry,
    shipped: Boolean(ticket.shipped),
  });
  await writeTicketFile(root, id, ticket, body);
}

// ---------------------------------------------------------------------------
// Plan 9: the ship's records. The orchestration is main's (app/main/ship.ts);
// every write to ticket.md is here, so the file stays the store's.
// ---------------------------------------------------------------------------

async function updateTicket(
  root: string, id: string, change: (ticket: TicketFile) => void, opts: { touch?: boolean } = {}
): Promise<void> {
  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(ticketDir(root, id), TICKET), 'utf8')
  );
  change(ticket);
  ticket.stage = deriveStage({
    design: ticket.gates.design,
    verdict: ticket.gates.verdict,
    ...(await implEvidence(ticketDir(root, id))),
    retry: ticket.retry,
    shipped: Boolean(ticket.shipped),
  });
  await writeTicketFile(root, id, ticket, body, opts);
}

/** A ship is starting. Bookkeeping: `updated` is left alone. */
export async function beginShip(root: string, id: string): Promise<void> {
  await updateTicket(root, id, (t) => { t.ship = { started_at: now() }; }, { touch: false });
}

/** A ship ended, however it ended. */
export async function endShip(root: string, id: string): Promise<void> {
  await updateTicket(root, id, (t) => { delete t.ship; }, { touch: false });
}

/**
 * A sync merged the project's branch in and hit conflicts. Engineer is next,
 * so this touches the ticket: the spin guard must see it as changed.
 */
export async function markSyncConflict(root: string, id: string, input: { files: string[]; main: string }): Promise<void> {
  await updateTicket(root, id, (t) => {
    t.sync = { files: input.files, main: input.main, at: now() };
    delete t.recheck;
  });
}

/** A sync merged cleanly but the fast re-check could not settle it. QA is next; the ticket is touched for the same reason. */
export async function markRecheck(root: string, id: string, input: { main: string; reason: string }): Promise<void> {
  await updateTicket(root, id, (t) => {
    t.recheck = { main: input.main, reason: input.reason, at: now() };
    delete t.sync;
  });
}

/** A sync merged cleanly and the recorded command still passes. Nothing needs to run; bookkeeping only. */
export async function markSynced(root: string, id: string, input: { main: string }): Promise<void> {
  await updateTicket(root, id, (t) => {
    t.checked_against = input.main;
    delete t.sync;
    delete t.recheck;
  }, { touch: false });
}

/** The ship is done. The worktree and branch are gone from git, so they go from the ticket too. */
export async function markShipped(root: string, id: string, shipped: Shipped): Promise<void> {
  await updateTicket(root, id, (t) => {
    t.shipped = shipped;
    delete t.ship;
    delete t.sync;
    delete t.recheck;
    delete t.worktree;
    delete t.branch;
  });
}

