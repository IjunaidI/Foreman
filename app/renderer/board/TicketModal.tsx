import { useEffect, useState } from 'react';
import { ForemanDialog } from './ForemanDialog';
import { GateStamp } from './GateStamp';
import { CriterionRow } from './CriterionRow';
import { ChatSection } from './ChatSection';
import { AssumptionRow } from './AssumptionRow';
import { ImplNotesSection } from './ImplNotesSection';
import { TestReportSection } from './TestReportSection';
import { GateActions } from './GateActions';
import { useTicketDetail } from './useTicketDetail';
import { startRole, type RoleId } from './agentSession';
import { STAGES } from '../../shared/stages';
import { manualRun, inFlight, shippable } from '../../shared/transitions';
import { replyDue } from '../../shared/autopilot';
import { ShipSection } from './ShipSection';
import { onChanged as onStoreChanged } from './foremanClient';
import { ActivityFeed } from './ActivityFeed';
import { useRunLog } from './useRunLog';
import type { StageId } from '../../shared/types';

const TITLE_ID = 'foreman-modal-title';

const stageLabel = (id: StageId): string => STAGES.find((s) => s.id === id)?.label ?? id;

const ROLE_LABEL: Record<RoleId, string> = { ba: 'BA', engineer: 'Engineer', qa: 'QA' };

/** `small` → `Small`. The chip shouts in mono; the stage line speaks in prose. */
const titleCase = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The effort segment of the stage line, or '' before BA has run. A raised
 * effort names what BA declared: that mismatch is the tuning signal for the
 * rubric, and it belongs where a person will see it.
 */
function effortSegment(requirements: { effort?: string; effort_declared?: string } | null): string {
  if (!requirements) return '';
  const effort = titleCase(requirements.effort ?? 'standard');
  const declared = requirements.effort_declared;
  return declared ? ` · ${effort} (BA said ${declared})` : ` · ${effort}`;
}

/**
 * Where a held ticket is resolved, and where a ticket that advanced unattended
 * can be inspected after the fact. The stamp reads at the top and the actions
 * write at the bottom — the same split as the work order the card stands for.
 */
export function TicketModal({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { record, loading, error, actionError, busy, setGate, sendBack, ship, send, newRequest } =
    useTicketDetail(id, onChanged);
  // A run takes minutes and nothing visible happens when it starts, so the
  // button has to say so — otherwise a second click looks like the obvious move.
  const [running, setRunning] = useState<RoleId | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  // Running is what the store or this panel says, not what a button remembers:
  // the autopilot starts sessions the modal never clicked. The click state is
  // kept only as an echo so the button answers before prepare_run lands.
  const liveFlag = record ? inFlight(record) : false;
  const wantedFlag = record ? Boolean(record.ticket.run) || (record.ticket.runs?.length ?? 0) > 0 : false;
  const runLog = useRunLog(id, liveFlag, wantedFlag);
  // The echo ends when the store confirms the run, or when main says it settled.
  useEffect(() => { if (record && inFlight(record)) setRunning(null); }, [record]);
  useEffect(() => onStoreChanged((e) => {
    if (e.id === id && e.reason === 'run_settled') setRunning(null);
  }), [id]);

  if (loading || (!record && !error)) {
    return (
      <ForemanDialog labelledBy={TITLE_ID} testId="ticket-modal" onClose={onClose}>
        <h2 className="foreman-modal__title" id={TITLE_ID}>{id}</h2>
        <p className="foreman-modal__empty">Reading the ticket…</p>
      </ForemanDialog>
    );
  }

  if (!record) {
    return (
      <ForemanDialog labelledBy={TITLE_ID} testId="ticket-modal" onClose={onClose}>
        <h2 className="foreman-modal__title" id={TITLE_ID}>{id}</h2>
        <p className="foreman-modal__error" role="alert">
          {error} — .foreman/{id}/ticket.md
        </p>
        <button type="button" className="foreman-button" onClick={onClose}>Close</button>
      </ForemanDialog>
    );
  }

  const { ticket, summary, requirements, implNotes, testReport, malformed, chat } = record;
  // The same expression the card uses, so you recognise the ticket you clicked.
  const gate = ticket.gates?.verdict ?? ticket.gates?.design;
  const criteria = requirements?.criteria ?? [];
  const questions = requirements?.questions ?? [];
  const assumptions = requirements?.assumptions ?? [];
  // BA's own sentence, not the generic hold message. "BA could not determine
  // what this is for" tells you the state; this tells you what to fix.
  const blockedReason =
    requirements?.completeness === 'blocked' ? requirements.reason?.trim() : undefined;
  const unanswered = questions.filter((q) => q.answer === null || q.answer === undefined).length;
  const retry = ticket.retry ?? { attempt: 0, limit: 3 };
  const designPassed =
    ticket.gates?.design?.verdict === 'PASS' || ticket.gates?.design?.verdict === 'WAIVED';

  // Exactly one role is ever the next thing to run, and it follows from the
  // stage — which is itself derived from what is on disk. No separate rule to
  // keep in step with the store. Re-running BA is also the other half of the
  // recall loop: `Send back to BA` returns the ticket, and this picks it up.
  const nextRole = manualRun(record);
  const live = liveFlag || (running !== null && running === nextRole);

  return (
    <ForemanDialog labelledBy={TITLE_ID} testId="ticket-modal" onClose={onClose}>
      <header className="foreman-modal__head" data-testid="modal-head" data-gate-by={gate?.by ?? 'none'}>
        <span className="foreman-ticket__id">{ticket.id}</span>
        {gate && !malformed ? <GateStamp verdict={gate.verdict} /> : null}
        <button
          type="button"
          className="foreman-modal__close"
          aria-label="Close ticket"
          onClick={onClose}
        >
          ✕
        </button>
      </header>

      <h2 className="foreman-modal__title" id={TITLE_ID}>
        {malformed ? 'Could not read this ticket' : ticket.title}
      </h2>
      <p className="foreman-modal__stage">
        {stageLabel(ticket.stage)}
        {effortSegment(requirements)}
        {retry.attempt > 0 ? ` · retry ${retry.attempt} of ${retry.limit}` : ''}
      </p>
      {typeof ticket.branch === 'string' ? (
        <p className="foreman-modal__where" data-testid="modal-where">
          On branch {ticket.branch}
          {typeof ticket.worktree === 'string' ? ` · ${ticket.worktree}` : ''}
        </p>
      ) : null}

      {nextRole ? (
        <div className="foreman-modal__actions">
          <button
            type="button"
            className="foreman-button"
            disabled={live}
            onClick={() => {
              setRunError(null);
              setRunning(nextRole);
              // A conflicted sync (Plan 9) is resolved, not implemented: the
              // autopilot passes the same task, and the prompt names the files.
              startRole(nextRole, ticket.id, {
                attempt: retry.attempt, limit: retry.limit,
                ...(nextRole === 'engineer' && ticket.sync ? { task: 'resolve' as const, files: ticket.sync.files } : {}),
                // A BA started by hand after the person wrote is answering them too (Plan 12).
                ...(nextRole === 'ba' && replyDue(record) ? { task: 'reply' as const } : {}),
              })
                .then((r) => {
                  if (r.started) { onChanged(); return; }
                  setRunError(r.reason ?? 'It did not start.');
                  setRunning(null);
                })
                .catch((err: Error) => {
                  setRunError(err.message);
                  setRunning(null);
                });
            }}
          >
            {live
              ? `${ROLE_LABEL[record.ticket.run?.role ?? nextRole]} running…`
              : `Run ${ROLE_LABEL[nextRole]}`}
          </button>
          {runError ? (
            <span className="foreman-modal__error" role="alert">
              {ROLE_LABEL[nextRole]} did not start: {runError}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="foreman-modal__body">
        {malformed ? (
          <p className="foreman-modal__error">
            {malformed.file} — {malformed.reason}
          </p>
        ) : (
          <>
            <ChatSection
              chat={chat}
              questions={questions}
              stage={ticket.stage}
              busy={busy}
              log={runLog}
              onSend={send}
              onNewRequest={newRequest}
            />
            {runLog ? <ActivityFeed log={runLog} /> : null}
            {blockedReason ? (
              <p className="foreman-modal__blocked" role="status">{blockedReason}</p>
            ) : null}

            <section className="foreman-modal__section">
              <h3 className="foreman-modal__section-name">Summary</h3>
              {summary.trim() ? (
                <p className="foreman-modal__prose">{summary.trim()}</p>
              ) : (
                <p className="foreman-modal__empty">No summary on this ticket.</p>
              )}
            </section>

            <section className="foreman-modal__section">
              <h3 className="foreman-modal__section-name">
                Acceptance criteria
                <span className="foreman-modal__count">{criteria.length}</span>
              </h3>
              {requirements === null ? (
                <p className="foreman-modal__empty">No requirements yet — BA hasn&apos;t run.</p>
              ) : criteria.length === 0 ? (
                <p className="foreman-modal__empty">BA produced no acceptance criteria.</p>
              ) : (
                <ul className="foreman-modal__list">
                  {criteria.map((c) => <CriterionRow key={c.id} criterion={c} />)}
                </ul>
              )}
            </section>

            <section className="foreman-modal__section">
              <h3 className="foreman-modal__section-name">
                Assumptions
                <span className="foreman-modal__count">{assumptions.length}</span>
              </h3>
              {assumptions.length === 0 ? (
                <p className="foreman-modal__empty">BA recorded no assumptions.</p>
              ) : (
                <ul className="foreman-modal__list">
                  {assumptions.map((a) => <AssumptionRow key={a.id} assumption={a} />)}
                </ul>
              )}
            </section>

            <ImplNotesSection notes={implNotes} />
            <TestReportSection report={testReport} />
          </>
        )}
      </div>

      {actionError ? (
        <p className="foreman-modal__error" role="alert">{actionError}</p>
      ) : null}

      {!malformed && (ticket.stage === 'review' || ticket.stage === 'shipped') ? (
        <ShipSection ticket={ticket} can={shippable(record)} busy={busy} onShip={ship} />
      ) : null}

      {ticket.stage === 'shipped' ? null : (
      <GateActions
        unansweredCount={unanswered}
        designPassed={designPassed}
        // The chat is the way to change a ticket everywhere else (Plan 12);
        // Send back stays at Review for a ticket that is wrong, not incomplete.
        canSendBack={ticket.stage === 'review'}
        disabledReason={malformed ? 'This ticket could not be read.' : null}
        busy={busy}
        onApprove={() => setGate('PASS')}
        onWaive={(reason) => setGate('WAIVED', reason)}
        onSendBack={sendBack}
      />
      )}
    </ForemanDialog>
  );
}
