import { useState } from 'react';
import type { TicketFile } from '../../shared/ticketSchema';
import type { ShipResult } from '../../shared/ipc';

const PUSHED: Record<NonNullable<TicketFile['shipped']>['pushed'], string> = {
  pushed: 'pushed',
  'no-remote': 'not pushed — the project has no remote',
  'no-git': 'the project is not a git repository, so the work was already in place',
  failed: 'the push failed',
};

/**
 * The end of the pipeline (Plan 9), at the foot of a Ready ticket: one button,
 * what a ship left behind, or why it cannot happen yet. A refusal is shown
 * verbatim — it names the person's own staged file, or the role that is
 * about to run — because that is the one thing they need to act on.
 */
export function ShipSection({
  ticket,
  can,
  busy,
  onShip,
}: {
  ticket: TicketFile;
  can: { ok: true } | { ok: false; reason: string };
  busy: boolean;
  onShip: () => Promise<ShipResult | null>;
}) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const shipping = Boolean(ticket.ship);

  let status: string;
  if (ticket.shipped) {
    const s = ticket.shipped;
    const commit = s.commit ? ` as ${s.commit.slice(0, 7)}` : '';
    const onto = s.onto ? ` onto ${s.onto}` : '';
    status = `Shipped${commit}${onto} · ${PUSHED[s.pushed]}${s.push_error ? `: ${s.push_error}` : ''}`;
  } else if (shipping) {
    status = 'Shipping…';
  } else if (ticket.sync) {
    status = `Main moved; the builder resolves conflicts in ${ticket.sync.files.join(', ')} first.`;
  } else if (ticket.recheck) {
    status = 'Main moved; the checker looks again first.';
  } else if (!can.ok) {
    status = can.reason;
  } else {
    status = 'Ready to ship.';
  }

  return (
    <section className="foreman-ship" data-testid="ship-section" data-shipped={ticket.shipped ? 'true' : 'false'}>
      <div className="foreman-ship__row">
        <span className="foreman-ship__name">Ship</span>
        <span className="foreman-ship__status" data-testid="ship-status">{status}</span>
      </div>
      {ticket.shipped ? null : (
        <div className="foreman-ship__row">
          <button
            type="button"
            className="foreman-button"
            data-variant="primary"
            disabled={busy || shipping || !can.ok}
            onClick={() => {
              setRefusal(null);
              void onShip().then((r) => { if (r && !r.shipped) setRefusal(r.reason); });
            }}
          >
            {shipping ? 'Shipping…' : 'Ship'}
          </button>
          {refusal ? <span className="foreman-modal__error" role="alert">{refusal}</span> : null}
        </div>
      )}
    </section>
  );
}
