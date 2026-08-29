export function Masthead({
  workspaceName,
  open,
  blocked,
}: {
  workspaceName: string;
  open: number;
  blocked: number;
}) {
  return (
    <header className="foreman-masthead">
      <span className="foreman-masthead__mark">Foreman</span>
      <span className="foreman-masthead__project">{workspaceName}</span>
      <span className="foreman-masthead__tally">
        {open} open · {blocked} at a gate
      </span>
    </header>
  );
}
