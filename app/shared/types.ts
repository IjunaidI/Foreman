import type { Effort } from './ticketSchema';

export type StageId = 'intake' | 'ba' | 'dev' | 'qa' | 'review';

export type GateId = 'design' | 'verdict';

/** The three agent roles. Lives here, not in agentSession, so pure modules can name it. */
export type RoleId = 'ba' | 'engineer' | 'qa';

/** BMAD gate semantics. A criterion with no runnable assertion is NOT_VERIFIED. */
export type GateVerdict = 'PASS' | 'CONCERNS' | 'FAIL' | 'WAIVED' | 'NOT_VERIFIED';

export type Chip =
  | { kind: 'requirements'; path: string }
  | { kind: 'impl-notes'; path: string }
  | { kind: 'test-report'; path: string; verdict: GateVerdict }
  | { kind: 'gate'; gate: GateId; verdict: GateVerdict | 'AWAITING' }
  | { kind: 'retry'; attempt: number; limit: number }
  | { kind: 'effort'; effort: Effort }
  /** The ticket's own branch (Plan 8b), or the fact that building happened without one. */
  | { kind: 'branch'; branch: string }
  | { kind: 'no-branch' };

export interface Ticket {
  id: string;
  title: string;
  stage: StageId;
  chips: Chip[];
  updatedAt: string;
}

export const DEFAULT_RETRY_LIMIT = 3;
