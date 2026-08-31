import { readFile, writeFile, rename, mkdir, readdir, access } from 'node:fs/promises';
import path from 'node:path';
import { parseFrontmatter, serializeFrontmatter, FrontmatterError } from './frontmatter';
import { gateDecision } from './gateDecision';
import type {
  TicketFile, RequirementsFile, TicketRecord, Criterion, Question, GateRecord,
  Completeness, Assumption,
} from './ticketSchema';
import type { GateVerdict, StageId } from '../board/types';

const DIR = '.foreman';
const TICKET = 'ticket.md';
const REQUIREMENTS = 'requirements.md';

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

async function writeTicketFile(root: string, id: string, data: TicketFile, body: string): Promise<void> {
  data.updated = now();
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
    if (err instanceof FrontmatterError) {
      return {
        ticket: {
          id, title: id, stage: 'intake', created: '', updated: '',
          gates: {}, retry: { attempt: 0, limit: 3 },
        },
        summary: '',
        requirements: null,
        implNotes: null,
        testReport: null,
        malformed: { file: path.join(DIR, id, TICKET), reason: err.message },
      };
    }
    throw err;
  }

  let requirements: RequirementsFile | null = null;
  const reqPath = path.join(dir, REQUIREMENTS);
  if (await exists(reqPath)) {
    try {
      requirements = parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8')).data;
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

  return { ticket, summary, requirements, implNotes: null, testReport: null };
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
  return id;
}

/**
 * Recompute stage from gate state. Stage is derived, never commanded, so this is
 * the only place a ticket moves.
 */
function deriveStage(ticket: TicketFile): StageId {
  const design = ticket.gates.design;
  // No design gate means the ticket has not passed it, wherever it currently
  // sits. This used to return the current stage, which was unreachable while
  // `recallTicket` (which sets the stage itself) was the only way to lose a gate
  // after advancing. `askQuestion` makes it reachable: BA asking a question on
  // an already-advanced ticket would otherwise leave it in Dev with no gate.
  if (!design) return 'ba';
  const passed = design.verdict === 'PASS' || design.verdict === 'WAIVED';
  if (!passed) return 'ba';
  return ticket.stage === 'ba' || ticket.stage === 'intake' ? 'dev' : ticket.stage;
}

/** Apply the gate decision after any write that could change it. */
async function reconcileGate(root: string, id: string): Promise<void> {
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
  ticket.stage = deriveStage(ticket);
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

  // Omitting `assumptions` preserves what is on disk. A BA re-run that only
  // revises criteria must not erase the record of what it previously inferred —
  // that record is the entire post-hoc review surface for an unattended advance.
  const merged: Assumption[] =
    input.assumptions ?? (existing.assumptions as Assumption[] | undefined) ?? [];
  const assumptions = merged.map((a, i) =>
    a?.id ? a : { ...a, id: nextId(merged.slice(0, i), 'A') }
  );

  const data: Record<string, unknown> = {
    ...existing,
    completeness: input.completeness,
    criteria: input.criteria,
    questions: input.questions ?? (existing.questions as Question[] | undefined) ?? [],
    assumptions,
  };
  if (input.reason?.trim()) data.reason = input.reason.trim();

  const nextBody = input.context !== undefined ? `\n## Context\n\n${input.context}\n` : body;

  await writeAtomic(file, serializeFrontmatter(data, nextBody));
  await reconcileGate(root, id);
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
  await reconcileGate(root, id);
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
  ticket.stage = deriveStage(ticket);

  await writeTicketFile(root, id, ticket, body);
}

export async function recallTicket(root: string, id: string, reason: string): Promise<void> {
  if (!reason.trim()) throw new Error('A recall needs a reason.');
  const dir = ticketDir(root, id);

  const { data: ticket, body } = parseFrontmatter<TicketFile>(
    await readFile(path.join(dir, TICKET), 'utf8')
  );
  delete ticket.gates.design;
  ticket.stage = 'ba';
  ticket.recall_reason = reason.trim();
  await writeTicketFile(root, id, ticket, body);

  // Reopen requirements so BA is asked to revise rather than re-assert completeness.
  const reqPath = path.join(dir, REQUIREMENTS);
  if (await exists(reqPath)) {
    const parsed = parseFrontmatter<RequirementsFile>(await readFile(reqPath, 'utf8'));
    parsed.data.completeness = 'partial';
    await writeAtomic(reqPath, serializeFrontmatter(parsed.data, parsed.body));
  }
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
  await reconcileGate(root, id);
  return questionId;
}
