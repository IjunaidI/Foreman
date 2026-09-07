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
  { id: 'intake', label: 'Requests', empty: 'No requests.' },
  { id: 'ba', label: 'Planning', empty: 'Nothing being planned.' },
  { id: 'dev', label: 'Building', empty: 'Nothing being built.' },
  { id: 'qa', label: 'Checking', empty: 'Nothing being checked.' },
  { id: 'review', label: 'Ready', empty: 'Nothing ready.' },
  { id: 'shipped', label: 'Shipped', empty: 'Nothing shipped yet.' },
];

export const GATES: readonly Gate[] = [
  { id: 'design', after: 'ba', label: 'Plan check', waiting: 'Needs you' },
  { id: 'verdict', after: 'qa', label: 'Test check', waiting: 'Being checked' },
];

export function stageIndex(id: StageId): number {
  return STAGES.findIndex((s) => s.id === id);
}

export function gateAfter(stage: StageId): Gate | undefined {
  return GATES.find((g) => g.after === stage);
}
