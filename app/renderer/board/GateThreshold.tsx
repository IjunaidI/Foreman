import type { Gate } from '../../shared/stages';

export function GateThreshold({ gate, count }: { gate: Gate; count: number }) {
  return (
    <aside className="foreman-gate" data-testid={`gate-${gate.id}`}>
      <span className="foreman-gate__name">{gate.label}</span>
      <span className="foreman-gate__count">{count}</span>
      <span className="foreman-gate__waiting">{gate.waiting}</span>
    </aside>
  );
}
