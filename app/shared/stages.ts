import type { StageId, GateId } from './types';

export interface Stage {
  id: StageId;
  label: string;
  /** Shown in the column's empty state. Foreman voice: declarative, no filler. */
  empty: string;
}

export interface Gate {
  id: GateId;
  /** The stage a ticket must leave to reach this gate. */
  after: StageId;
  label: string;
  waiting: string;
}

export const STAGES: readonly Stage[] = [
  { id: 'intake', label: 'Intake', empty: 'No requests waiting.' },
  { id: 'ba', label: 'BA', empty: 'Nothing being specified.' },
  { id: 'dev', label: 'Dev', empty: 'Nothing being built.' },
  { id: 'qa', label: 'QA', empty: 'Nothing under test.' },
  { id: 'review', label: 'Review', empty: 'Nothing awaiting sign-off.' },
  { id: 'shipped', label: 'Shipped', empty: 'Nothing shipped yet.' },
];

export const GATES: readonly Gate[] = [
  { id: 'design', after: 'ba', label: 'Design gate', waiting: 'Awaiting your approval' },
  { id: 'verdict', after: 'qa', label: 'Verdict gate', waiting: 'Awaiting QA verdict' },
];

export function stageIndex(id: StageId): number {
  return STAGES.findIndex((s) => s.id === id);
}

export function gateAfter(stage: StageId): Gate | undefined {
  return GATES.find((g) => g.after === stage);
}
