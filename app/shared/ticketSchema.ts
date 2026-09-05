import type { StageId, GateId, GateVerdict, RoleId } from './types';

/** Who recorded a gate. `auto` means it advanced unattended — the board shows this differently. */
export type GateAuthor = 'human' | 'auto' | 'qa';

export interface GateRecord {
  verdict: GateVerdict;
  at: string;
  by: GateAuthor;
  reason?: string;
}

/**
 * One agent session on a ticket. `run` is the one in flight; `runs` is the
 * history. Written by `prepare_run` / `finish_run`, never by an agent, and
 * never bumping `updated` — the autopilot's spin guard compares `updated`
 * against `ended_at`, so bookkeeping must not count as a change.
 */
export interface RunRecord {
  role: RoleId;
  started_at: string;
  ended_at?: string;
  /** The Claude Code session id, which is also the CLI transcript's file name. */
  session_id?: string;
}

/** Frontmatter of ticket.md. Index signature keeps unknown keys alive across writes. */
export interface TicketFile {
  id: string;
  title: string;
  stage: StageId;
  created: string;
  updated: string;
  gates: Partial<Record<GateId, GateRecord>>;
  retry: { attempt: number; limit: number };
  run?: RunRecord;
  runs?: RunRecord[];
  /**
   * Where Engineer and QA work (Plan 8b, spec A13). Set by `prepare_run` on
   * the first such run in a git project, and absent when the project is not
   * a repository — the roles then work in the project itself.
   */
  worktree?: string;
  /** `foreman/<id>`. */
  branch?: string;
  /** The commit the branch was cut from. Plan 9's sync reads it. */
  base?: string;
  /**
   * The project-branch commit the last QA report was made against (Plan 9).
   * Written by the store on every QA write in a git project. Staleness at
   * ship time is derived from git, not from this; this is the record.
   */
  checked_against?: string;
  /** A sync that hit conflicts. Engineer is next; `write_impl_notes` completes the merge and clears this. */
  sync?: SyncConflict;
  /** A sync whose fast re-check did not pass, or had no command to run. QA is next; its report clears this. */
  recheck?: Recheck;
  /** A ship in flight. Cleared however it ends. */
  ship?: { started_at: string };
  /** The ship, once done. A ticket with this is at the `shipped` stage for good. */
  shipped?: Shipped;
  [key: string]: unknown;
}

export interface SyncConflict {
  /** Paths with conflict markers, as git named them. */
  files: string[];
  /** The project-branch commit that was merged in. */
  main: string;
  at: string;
}

export interface Recheck {
  main: string;
  /** Why the fast path did not settle it: no recorded command, or what the command said. */
  reason: string;
  at: string;
}

export interface Shipped {
  at: string;
  /** The squash commit on the project's branch. Null when the project is not a repository, or the branch brought nothing new. */
  commit: string | null;
  /** The project branch it landed on. Null when the project is not a repository. */
  onto: string | null;
  pushed: 'pushed' | 'no-remote' | 'no-git' | 'failed';
  push_error?: string;
}

export type CriterionStatus = 'verified' | 'failed' | 'not_verified';

export interface Criterion {
  id: string;
  text: string;
  status: CriterionStatus;
  /** Hash of the text QA actually verified. A mismatch means the text moved since. */
  verified_text_hash?: string;
  /** Unknown keys survive every write — an agent may record more than we model. */
  [key: string]: unknown;
}

export interface Question {
  id: string;
  asked_by: string;
  asked_at: string;
  text: string;
  answer: string | null;
  answered_at: string | null;
  /** Unknown keys survive every write — an agent may record more than we model. */
  [key: string]: unknown;
}

/**
 * BMAD headless statuses. `complete` is the only value that advances a ticket —
 * an absent or unrecognised value holds it, which is what makes "silence never
 * advances" (A10) hold for legacy files too.
 */
export type Completeness = 'complete' | 'partial' | 'blocked';

/**
 * How much process a ticket needs. Decided by BA first (A12), kept honest by
 * the store: a declared effort whose caps the criteria do not fit is raised to
 * the smallest that does, never lowered, never truncated.
 */
export type Effort = 'small' | 'standard' | 'full';

export interface Assumption {
  id: string;
  /** What BA inferred, stated as the decision it took. */
  text: string;
  /**
   * The evidence it rests on — a file, a convention already in the codebase, a
   * line in the request. This is the enforcement of "never invent": under
   * unattended advance nobody reads the criteria before Dev starts, so an
   * assumption that cannot cite a basis is a fabrication wearing a schema.
   */
  basis: string;
}

/** Frontmatter of requirements.md. */
export interface RequirementsFile {
  completeness: Completeness;
  criteria: Criterion[];
  questions: Question[];
  assumptions: Assumption[];
  /**
   * Recorded effort. Absent on files written before Plan 7; `readTicket` reads
   * that as `standard`. Optional in the type so fixtures and legacy files need
   * no migration.
   */
  effort?: Effort;
  /** Present only when the store raised BA's declared effort. The rubric's tuning signal. */
  effort_declared?: Effort;
  /** Required when `completeness` is `blocked`. One sentence. */
  reason?: string;
  /** Set by the store on every write (Plan 12). A person's chat message newer than this is one BA has not answered. */
  written_at?: string;
  [key: string]: unknown;
}

/**
 * One criterion's result in a QA run, keyed to a criterion id in requirements.md.
 */
export interface CriterionResult {
  id: string;
  status: CriterionStatus;
  /**
   * How it was checked — a test name, a command, an observation. Required in
   * substance: a result whose evidence is blank is downgraded to
   * `not_verified` by the store, because "I checked it, trust me" is not
   * verification. Same reasoning as NOT_VERIFIED itself.
   */
  evidence: string;
}

/** Frontmatter of impl-notes.md. Engineer's record of what it built. */
export interface ImplNotesFile {
  /**
   * Criterion ids this change set claims to satisfy. Never empty, and every id
   * must exist in requirements.md — an Engineer cannot claim to have covered a
   * criterion nobody wrote.
   */
  covers: string[];
  /** The branch the work sits on. The store fills it from the ticket when there is a worktree. */
  branch?: string;
  /** The store's commit of the worktree when these notes were written. Absent when nothing had changed. */
  commit?: string;
  /** Set by the store on every write. `deriveStage` compares it with the verdict's `at`. */
  written_at?: string;
  [key: string]: unknown;
}

/** Frontmatter of test-report.md. QA's record of what it ran and what happened. */
export interface TestReportFile {
  /**
   * What QA claims. The store never records a gate better than the results
   * support, so this can only ever make the recorded verdict worse.
   */
  verdict: GateVerdict;
  results: CriterionResult[];
  /** The command a person can re-run to reproduce this. */
  command?: string;
  /** The store's commit of the worktree when this report was written. Absent when nothing had changed. */
  commit?: string;
  [key: string]: unknown;
}

/** Who speaks in a ticket's chat (Plan 12, spec A18). Nobody else does. */
export type ChatAuthor = 'person' | 'ba';

/** One entry in chat.md. */
export interface ChatMessage {
  id: string;
  from: ChatAuthor;
  at: string;
  text: string;
  /** A BA message that is a question: the id in requirements.md, where its open or answered state lives. */
  question_id?: string;
  /** A person's message that closed questions: their ids. */
  answers?: string[];
  [key: string]: unknown;
}

/** Frontmatter of chat.md: the conversation with BA, the request first. */
export interface ChatFile {
  messages: ChatMessage[];
  [key: string]: unknown;
}

/** What the board renders for one ticket: the spine plus whatever role files parsed. */
export interface TicketRecord {
  ticket: TicketFile;
  summary: string;
  requirements: RequirementsFile | null;
  implNotes: ImplNotesFile | null;
  testReport: TestReportFile | null;
  /** The conversation (Plan 12). Absent in fixtures written before it; `readTicket` always sets it. */
  chat?: ChatFile | null;
  /** Set when a file exists but could not be parsed. The board shows this instead of the ticket. */
  malformed?: { file: string; reason: string };
}
