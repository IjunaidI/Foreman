import type { StageId, GateId, GateVerdict } from '../board/types';

/** Who recorded a gate. `auto` means it advanced unattended — the board shows this differently. */
export type GateAuthor = 'human' | 'auto' | 'qa';

export interface GateRecord {
  verdict: GateVerdict;
  at: string;
  by: GateAuthor;
  reason?: string;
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
  [key: string]: unknown;
}

export type CriterionStatus = 'verified' | 'failed' | 'not_verified';

export interface Criterion {
  id: string;
  text: string;
  status: CriterionStatus;
  /** Hash of the text QA actually verified. A mismatch means the text moved since. */
  verified_text_hash?: string;
}

export interface Question {
  id: string;
  asked_by: string;
  asked_at: string;
  text: string;
  answer: string | null;
  answered_at: string | null;
}

/**
 * BMAD headless statuses. `complete` is the only value that advances a ticket —
 * an absent or unrecognised value holds it, which is what makes "silence never
 * advances" (A10) hold for legacy files too.
 */
export type Completeness = 'complete' | 'partial' | 'blocked';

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
  /** Required when `completeness` is `blocked`. One sentence. */
  reason?: string;
  [key: string]: unknown;
}

/** What the board renders for one ticket: the spine plus whatever role files parsed. */
export interface TicketRecord {
  ticket: TicketFile;
  summary: string;
  requirements: RequirementsFile | null;
  /** Set when a file exists but could not be parsed. The board shows this instead of the ticket. */
  malformed?: { file: string; reason: string };
}
