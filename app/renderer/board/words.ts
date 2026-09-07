/**
 * Every word a person reads, in one place (Plan 10, spec A14). Components
 * never spell a role or a stage themselves. The ids in code and on disk do
 * not change; only what is shown.
 */
import { STAGES } from '../../shared/stages';
import { inFlight, stalled, heldByBA } from '../../shared/transitions';
import { effectiveStatus } from '../../main/store/hash';
import type { TicketRecord } from '../../shared/ticketSchema';
import type { RoleId, StageId, GateVerdict } from '../../shared/types';
import type { Effort } from '../../shared/ticketSchema';

export const ROLE_WORD: Record<RoleId, string> = {
  ba: 'the planner',
  engineer: 'the builder',
  qa: 'the checker',
};

/** "The planner", for the start of a sentence. */
export const roleCap = (role: RoleId): string => {
  const w = ROLE_WORD[role];
  return w.charAt(0).toUpperCase() + w.slice(1);
};

/** What a role does, as a verb phrase for a button. */
export const START_WORD: Record<RoleId, string> = {
  ba: 'Start planning',
  engineer: 'Start building',
  qa: 'Start checking',
};

export const STAMP_WORD: Record<GateVerdict, string> = {
  PASS: 'PASS',
  CONCERNS: 'CONCERNS',
  FAIL: 'FAIL',
  WAIVED: 'WAIVED',
  NOT_VERIFIED: 'NOT CHECKED',
};

export const EFFORT_WORD: Record<Effort, string> = {
  small: 'a small job',
  standard: 'a standard job',
  full: 'a big job',
};

export const stageWord = (id: StageId): string => STAGES.find((s) => s.id === id)?.label ?? id;

/** "2 questions", "1 question". A count is a phrase, never a fraction. */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Relative age in one unit: 4 s, 2 min, 1 h. Empty for an empty timestamp. */
export function since(iso: string, nowMs: number = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((nowMs - t) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h`;
}

export type Tone = 'quiet' | 'live' | 'needs-you' | 'stalled' | 'done';

export interface Line {
  text: string;
  tone: Tone;
}

/** What needs the person on this ticket, or null. Decides the needs-you block and the card's line. */
export type Need =
  | { kind: 'questions'; n: number }
  | { kind: 'blocked'; reason: string }
  | { kind: 'incomplete' }
  | { kind: 'exhausted'; limit: number }
  | { kind: 'concerns' }
  | { kind: 'ship' };

export function needsYou(record: TicketRecord, nowMs: number = Date.now()): Need | null {
  const { ticket, requirements } = record;
  if (record.malformed || ticket.shipped || inFlight(record, nowMs)) return null;
  if (requirements) {
    if (requirements.completeness === 'blocked') {
      return { kind: 'blocked', reason: requirements.reason?.trim() ?? 'The planner could not tell what this is for.' };
    }
    const open = (requirements.questions ?? []).filter((q) => q.answer === null || q.answer === undefined).length;
    if (open > 0) return { kind: 'questions', n: open };
    if (ticket.stage === 'ba' && requirements.completeness === 'partial') return { kind: 'incomplete' };
  }
  const retry = ticket.retry ?? { attempt: 0, limit: 3 };
  if (ticket.stage === 'qa' && retry.attempt > 0 && retry.attempt >= retry.limit) return { kind: 'exhausted', limit: retry.limit };
  if (ticket.stage === 'review') {
    if (ticket.gates.verdict?.verdict === 'CONCERNS') return { kind: 'concerns' };
    if (!ticket.sync && !ticket.recheck && !ticket.ship) return { kind: 'ship' };
  }
  return null;
}

const needWord = (need: Need): string => {
  switch (need.kind) {
    case 'questions': return `needs you · ${count(need.n, 'question')}`;
    case 'blocked': return 'needs you · say what this is for';
    case 'incomplete': return 'needs you · the plan is incomplete';
    case 'exhausted': return `needs you · failed ${count(need.limit, 'try', 'tries')}`;
    case 'concerns': return 'needs you · read the concerns';
    case 'ship': return 'ready';
  }
};

/**
 * The card's one live line. What is happening, who is on it, or what needs
 * the person; nothing that names a file.
 */
export function liveLine(record: TicketRecord, nowMs: number = Date.now()): Line | null {
  const { ticket } = record;
  if (record.malformed) return null;
  if (ticket.shipped) {
    const s = ticket.shipped;
    const commit = s.commit ? ` ${s.commit.slice(0, 7)}` : '';
    return { text: s.pushed === 'pushed' || s.pushed === 'no-git' ? `shipped${commit}` : `shipped${commit} · not pushed`, tone: 'done' };
  }
  if (ticket.ship) return { text: 'shipping', tone: 'live' };
  const retry = ticket.retry ?? { attempt: 0, limit: 3 };
  if (inFlight(record, nowMs) && ticket.run) {
    const who = ROLE_WORD[ticket.run.role];
    const fixing = ticket.run.role === 'engineer' && retry.attempt > 0 ? `fixing · try ${retry.attempt + 1} of ${retry.limit} · ` : '';
    return { text: `${fixing}${who} · ${since(ticket.run.started_at, nowMs)}`, tone: 'live' };
  }
  if (stalled(record)) {
    const last = ticket.runs?.[ticket.runs.length - 1]?.role;
    return { text: `${last ? roleCap(last) : 'Foreman'} stopped without a result`, tone: 'stalled' };
  }
  const need = needsYou(record, nowMs);
  if (need && need.kind !== 'ship') return { text: needWord(need), tone: 'needs-you' };
  if (ticket.sync) return { text: 'main moved · the builder will resolve it', tone: 'quiet' };
  if (ticket.recheck) return { text: 'main moved · the checker will look again', tone: 'quiet' };
  if (ticket.stage === 'review') {
    const unchecked = record.requirements?.criteria?.some((c) => effectiveStatus(c) === 'not_verified') ?? false;
    return { text: unchecked ? 'ready · not everything was checked' : 'ready', tone: 'quiet' };
  }
  switch (ticket.stage) {
    case 'intake': return { text: 'waiting for the planner', tone: 'quiet' };
    case 'ba': return heldByBA(record) ? null : { text: 'waiting for the planner', tone: 'quiet' };
    case 'dev': return { text: retry.attempt > 0 ? `waiting for the builder · try ${retry.attempt + 1} of ${retry.limit}` : 'waiting for the builder', tone: 'quiet' };
    case 'qa': return { text: 'waiting for the checker', tone: 'quiet' };
    default: return null;
  }
}

/**
 * The ticket's status line: the stage word, then what the card would say,
 * then the size of the job. One sentence, in words.
 */
export function statusLine(record: TicketRecord, nowMs: number = Date.now()): Line {
  const { ticket, requirements } = record;
  if (record.malformed) return { text: 'Foreman could not read this ticket', tone: 'stalled' };
  if (ticket.shipped) {
    const s = ticket.shipped;
    const commit = s.commit ? ` as ${s.commit.slice(0, 7)}` : '';
    const onto = s.onto ? ` onto ${s.onto}` : '';
    const pushed = { pushed: 'pushed', 'no-remote': 'not pushed, the project has no remote', 'no-git': 'the project is not a git repository, so the work was already in place', failed: 'the push failed' }[s.pushed];
    return { text: `Shipped${commit}${onto} · ${pushed}`, tone: 'done' };
  }
  const line = liveLine(record, nowMs);
  const parts = [stageWord(ticket.stage)];
  // "Ready · ready" says it twice: the stage word already is the line.
  const rest = line?.text.replace(/^ready( · )?/, '') ?? '';
  if (rest) parts.push(rest);
  if (requirements) {
    const effort = EFFORT_WORD[requirements.effort ?? 'standard'];
    const declared = requirements.effort_declared;
    parts.push(declared ? `${effort} (the planner said ${EFFORT_WORD[declared]})` : effort);
  }
  return { text: parts.join(' · '), tone: line?.tone ?? 'quiet' };
}
