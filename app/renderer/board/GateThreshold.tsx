import type { Gate } from '../../shared/stages';

export function GateThreshold({ gate, count }: { gate: Gate; count: number }) {
  return (
    <aside className="foreman-gate" data-testid={`gate-${gate.id}`} data-held={count > 0 ? 'true' : 'false'}>
      <span className="foreman-gate__name">{gate.label}</span>
      <span className="foreman-gate__count">{count}</span>
      <span className="foreman-gate__waiting">{count > 0 ? gate.waiting : 'Clear'}</span>
    </aside>
  );
}
