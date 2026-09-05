import type { GateRecord } from '../../shared/ticketSchema';
import type { GateVerdict, StageId } from '../../shared/types';
import { DEFAULT_RETRY_LIMIT } from '../../shared/types';

/** Verdicts that let a ticket through a gate. Mirrors `PASSING` in board/transitions.ts. */
const PASSING: ReadonlySet<GateVerdict> = new Set<GateVerdict>(['PASS', 'WAIVED']);

export interface StageInputs {
  design?: GateRecord;
  verdict?: GateRecord;
  /** Whether impl-notes.md exists and names at least one criterion. */
  implemented: boolean;
  /** `written_at` of impl-notes.md, when it has one. */
  implementedAt?: string;
  retry?: { attempt: number; limit: number };
  /** Whether the ticket has shipped (Plan 9). Terminal: nothing below is consulted. */
  shipped?: boolean;
}

/**
 * The pipeline's stage, derived entirely from evidence on disk.
 *
 * Every clause asks what the previous step left behind, so a ticket that loses
 * a gate or a file walks back to the stage that produces it rather than sitting
 * downstream with nothing behind it. Nothing here consults the stage currently
 * recorded on the ticket — that is the point. Stage is derived, never
 * commanded.
 *
 * The QA loop (spec A13) is the last three clauses. A failed verdict sends the
 * ticket to Dev while attempts remain; impl notes newer than that verdict mean
 * Engineer has re-worked, so it is QA's turn again; an exhausted ticket holds
 * at QA where the red retry chip surfaces it. CONCERNS reaches Review: every
 * criterion passed, and the concern is for a person to read there.
 */
export function deriveStage({
  design, verdict, implemented, implementedAt, retry, shipped,
}: StageInputs): StageId {
  // A shipped ticket's work is on the project's branch and its worktree is
  // gone. Nothing that happens to its files afterwards can walk it back.
  if (shipped) return 'shipped';
  if (!design || !PASSING.has(design.verdict)) return 'ba';
  if (!implemented) return 'dev';
  if (!verdict) return 'qa';
  // Notes newer than the verdict mean Engineer worked after QA judged —
  // a retry after a FAIL, or a merge resolved at Review (Plan 9). Whatever
  // the old verdict said, it judged an older tree.
  if (implementedAt && implementedAt > verdict.at) return 'qa';
  if (PASSING.has(verdict.verdict) || verdict.verdict === 'CONCERNS') return 'review';
  const attempt = retry?.attempt ?? 0;
  const limit = retry?.limit ?? DEFAULT_RETRY_LIMIT;
  return attempt < limit ? 'dev' : 'qa';
}
