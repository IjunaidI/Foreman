export function Masthead({
  workspaceName,
  open,
  blocked,
  onNewTicket,
}: {
  workspaceName: string;
  open: number;
  blocked: number;
  onNewTicket: () => void;
}) {
  return (
    <header className="foreman-masthead">
      <span className="foreman-masthead__mark">Foreman</span>
      <span className="foreman-masthead__project">{workspaceName}</span>
      <span className="foreman-masthead__tally">
        {open} open · {blocked} at a gate
      </span>
      <button type="button" className="foreman-button" onClick={onNewTicket}>
        New ticket
      </button>
    </header>
  );
}
