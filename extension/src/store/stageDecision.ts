import type { GateRecord } from './ticketSchema';
import type { GateVerdict, StageId } from '../board/types';

/** Verdicts that let a ticket through a gate. Mirrors `PASSING` in board/transitions.ts. */
const PASSING: ReadonlySet<GateVerdict> = new Set<GateVerdict>(['PASS', 'WAIVED']);

export interface StageInputs {
  design?: GateRecord;
  verdict?: GateRecord;
  /** Whether impl-notes.md exists and names at least one criterion. */
  implemented: boolean;
}

/**
 * The pipeline's stage, derived entirely from evidence on disk.
 *
 * Every clause asks what the previous step left behind, so a ticket that loses
 * a gate or a file walks back to the stage that produces it rather than sitting
 * downstream with nothing behind it. Nothing here consults the stage currently
 * recorded on the ticket — that is the point. Stage is derived, never
 * commanded, and the old "keep the current stage" fallback was the one clause
 * that broke it.
 */
export function deriveStage({ design, verdict, implemented }: StageInputs): StageId {
  if (!design || !PASSING.has(design.verdict)) return 'ba';
  if (!implemented) return 'dev';
  if (!verdict) return 'qa';
  return PASSING.has(verdict.verdict) ? 'review' : 'qa';
}
