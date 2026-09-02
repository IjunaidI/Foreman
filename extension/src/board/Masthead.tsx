export function Masthead({
  workspaceName,
  open,
  blocked,
  auto,
  onToggleAuto,
  onNewTicket,
}: {
  workspaceName: string;
  open: number;
  blocked: number;
  auto: boolean;
  onToggleAuto: (on: boolean) => void;
  onNewTicket: () => void;
}) {
  return (
    <header className="foreman-masthead">
      <span className="foreman-masthead__mark">Foreman</span>
      <span className="foreman-masthead__project">{workspaceName}</span>
      <span className="foreman-masthead__tally">
        {open} open · {blocked} at a gate
      </span>
      <button
        type="button"
        className="foreman-button foreman-masthead__auto"
        aria-pressed={auto}
        title={auto ? 'Foreman runs each stage on its own. Click to pause.' : 'Paused. Click to let Foreman run each stage on its own.'}
        onClick={() => onToggleAuto(!auto)}
      >
        {auto ? 'Auto' : 'Paused'}
      </button>
      <button type="button" className="foreman-button" onClick={onNewTicket}>
        New ticket
      </button>
    </header>
  );
}
