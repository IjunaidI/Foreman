export function Masthead({
  workspaceName,
  open,
  blocked,
  auto,
  onToggleAuto,
  autoShip = false,
  onToggleAutoShip = () => {},
  onNewTicket,
}: {
  workspaceName: string;
  open: number;
  blocked: number;
  auto: boolean;
  onToggleAuto: (on: boolean) => void;
  /** Plan 9: whether a fresh PASS ships itself for this project. */
  autoShip?: boolean;
  onToggleAutoShip?: (on: boolean) => void;
  onNewTicket: () => void;
}) {
  return (
    <header className="foreman-masthead">
      <span className="foreman-masthead__mark">Foreman</span>
      <span className="foreman-masthead__project">{workspaceName}</span>
      <span className="foreman-masthead__tally">
        {open} in progress · {blocked} {blocked === 1 ? 'needs' : 'need'} you
      </span>
      <button
        type="button"
        className="foreman-button foreman-masthead__auto"
        aria-pressed={auto}
        title={auto ? 'Foreman runs each stage on its own. Click to pause.' : 'Paused. Click to let Foreman run each stage on its own.'}
        onClick={() => onToggleAuto(!auto)}
      >
        {auto ? 'Running on its own' : 'Paused'}
      </button>
      <button
        type="button"
        className="foreman-button foreman-masthead__auto"
        aria-pressed={autoShip}
        title={autoShip ? 'A ticket that passes its checks ships itself. Click to ship by hand instead.' : 'You ship each ticket. Click to let a ticket that passes its checks ship itself.'}
        onClick={() => onToggleAutoShip(!autoShip)}
      >
        {autoShip ? 'Ships on its own' : 'You ship'}
      </button>
      <button type="button" className="foreman-button" data-variant="primary" onClick={onNewTicket}>
        New request
      </button>
    </header>
  );
}
