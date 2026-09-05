import { ChipTag } from './Chip';
import { GateStamp } from './GateStamp';
import { effectiveStatus } from '../../main/store/hash';
import { inFlight, stalled } from '../../shared/transitions';
import { ago } from './ActivityFeed';
import type { TicketRecord } from '../../shared/ticketSchema';
import type { Chip } from '../../shared/types';

const ROLE_WORD = { ba: 'BA', engineer: 'Engineer', qa: 'QA' } as const;

/** Derive the card's chips from what the files actually contain. */
function chipsFor(record: TicketRecord): Chip[] {
  const chips: Chip[] = [];
  if (record.requirements) {
    chips.push({ kind: 'requirements', path: 'requirements.md' });
    // The board defaults a file with no field to standard, the same way readTicket does.
    chips.push({ kind: 'effort', effort: record.requirements.effort ?? 'standard' });
  }
  if (record.implNotes) chips.push({ kind: 'impl-notes', path: 'impl-notes.md' });
  // Where the work is (Plan 8b). A branch once the store gave the ticket one;
  // NO BRANCH when building happened in a project that is not a repository.
  if (record.ticket.shipped) chips.push({ kind: 'shipped', pushed: record.ticket.shipped.pushed === 'pushed' });
  else if (typeof record.ticket.branch === 'string') chips.push({ kind: 'branch', branch: record.ticket.branch });
  else if (record.implNotes) chips.push({ kind: 'no-branch' });
  if (record.testReport) {
    chips.push({
      kind: 'test-report',
      path: 'test-report.md',
      verdict: record.testReport.verdict,
    });
  }
  const retry = record.ticket.retry;
  if (retry && retry.attempt > 0) {
    chips.push({ kind: 'retry', attempt: retry.attempt, limit: retry.limit });
  }
  return chips;
}

export function TicketCard({
  record,
  onOpen,
}: {
  record: TicketRecord;
  onOpen: (id: string) => void;
}) {
  const { ticket, malformed } = record;
  const retry = ticket.retry ?? { attempt: 0, limit: 3 };
  const exhausted = retry.attempt >= retry.limit && retry.attempt > 0;
  const gate = ticket.gates?.verdict ?? ticket.gates?.design;
  const unverified =
    record.requirements?.criteria?.some((c) => effectiveStatus(c) === 'not_verified') ?? false;
  const running = inFlight(record);
  const shipping = Boolean(ticket.ship) && !ticket.shipped;
  const stalledRun = !running && stalled(record);
  const lastRole = record.ticket.run?.role ?? record.ticket.runs?.[record.ticket.runs.length - 1]?.role;

  return (
    <article
      className="foreman-ticket"
      data-testid={`ticket-${ticket.id}`}
      data-exhausted={exhausted ? 'true' : 'false'}
      data-gate-by={gate?.by ?? 'none'}
      data-malformed={malformed ? 'true' : 'false'}
      data-running={running ? 'true' : 'false'}
      data-stalled={stalledRun ? 'true' : 'false'}
      tabIndex={0}
      role="button"
      onClick={() => onOpen(ticket.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(ticket.id);
        }
      }}
    >
      <header className="foreman-ticket__head">
        <span className="foreman-ticket__id">{ticket.id}</span>
        {gate && !malformed ? <GateStamp verdict={gate.verdict} /> : null}
      </header>

      {malformed ? (
        <>
          <h4 className="foreman-ticket__title">Could not read this ticket</h4>
          <p className="foreman-ticket__error">{malformed.file}</p>
          <p className="foreman-ticket__error">{malformed.reason}</p>
        </>
      ) : (
        <>
          <h4 className="foreman-ticket__title">{ticket.title}</h4>
          {running && ticket.run ? (
            <p className="foreman-ticket__running">
              {ROLE_WORD[ticket.run.role]} working · {ago(ticket.run.started_at)}
            </p>
          ) : null}
          {shipping ? <p className="foreman-ticket__running">Shipping…</p> : null}
          {stalledRun && lastRole ? (
            <p className="foreman-ticket__stalled">{ROLE_WORD[lastRole]} stopped without a result</p>
          ) : null}
          <footer className="foreman-ticket__chips">
            {chipsFor(record).map((c, i) => (
              <ChipTag key={`${c.kind}-${i}`} chip={c} />
            ))}
            {unverified ? <span className="foreman-chip" data-kind="unverified">UNVERIFIED</span> : null}
          </footer>
        </>
      )}
    </article>
  );
}
