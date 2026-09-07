import { useEffect, useState } from 'react';
import { ForemanDialog } from './ForemanDialog';
import { GateStamp } from './GateStamp';
import { CriterionRow } from './CriterionRow';
import { AssumptionRow } from './AssumptionRow';
import { ImplNotesSection } from './ImplNotesSection';
import { TestReportSection } from './TestReportSection';
import { GateActions } from './GateActions';
import { useTicketDetail } from './useTicketDetail';
import { startRole, type RoleId } from './agentSession';
import { manualRun, inFlight, shippable, stalled } from '../../shared/transitions';
import { replyDue } from '../../shared/autopilot';
import { ShipSection } from './ShipSection';
import { onChanged as onStoreChanged } from './foremanClient';
import { ActivityFeed } from './ActivityFeed';
import { useRunLog } from './useRunLog';
import { ChatSection } from './ChatSection';
import { statusLine, needsYou, ROLE_WORD, START_WORD, roleCap, count } from './words';

const TITLE_ID = 'foreman-modal-title';

/**
 * The work order (Plan 10): a ticket opened full-window. The header says
 * what is happening; the needs-you block under it says what needs the
 * person, and only when something does; the chat and the activity run down
 * the left, the record down the right.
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
      <ForemanDialog labelledBy={TITLE_ID} testId="ticket-modal" onClose={onClose} layout="order">
        <h2 className="foreman-modal__title" id={TITLE_ID}>{id}</h2>
        <p className="foreman-modal__empty">Reading the ticket…</p>
      </ForemanDialog>
    );
  }

  if (!record) {
    return (
      <ForemanDialog labelledBy={TITLE_ID} testId="ticket-modal" onClose={onClose} layout="order">
        <h2 className="foreman-modal__title" id={TITLE_ID}>{id}</h2>
        <p className="foreman-modal__error" role="alert">
          {error} — .foreman/{id}/ticket.md
        </p>
        <button type="button" className="foreman-button" onClick={onClose}>Close</button>
      </ForemanDialog>
    );
  }

  const { ticket, requirements, implNotes, testReport, malformed, chat } = record;
  // The same expression the card uses, so you recognise the ticket you clicked.
  const gate = ticket.gates?.verdict ?? ticket.gates?.design;
  const criteria = requirements?.criteria ?? [];
  const questions = requirements?.questions ?? [];
  const assumptions = requirements?.assumptions ?? [];
  const unanswered = questions.filter((q) => q.answer === null || q.answer === undefined).length;
  const retry = ticket.retry ?? { attempt: 0, limit: 3 };
  const designPassed =
    ticket.gates?.design?.verdict === 'PASS' || ticket.gates?.design?.verdict === 'WAIVED';

  // Exactly one role is ever the next thing to run, and it follows from the
  // stage — which is itself derived from what is on disk.
  const nextRole = manualRun(record);
  const live = liveFlag || (running !== null && running === nextRole);
  const status = statusLine(record);
  const need = malformed ? null : needsYou(record);
  const stalledRun = !liveFlag && stalled(record);
  // The plan check's controls: approve or skip when the planner left the plan
  // incomplete with nothing to answer; send it back at Ready.
  const showPlanCheck = !malformed && !live && (
    (ticket.stage === 'ba' && requirements !== null && need?.kind === 'incomplete') ||
    ticket.stage === 'review'
  );
  const showNeeds = need !== null || showPlanCheck || stalledRun || ticket.stage === 'shipped';

  const startButton = nextRole && !malformed ? (
    <div className="foreman-order__start">
      <button
        type="button"
        className="foreman-button"
        disabled={live}
        onClick={() => {
          setRunError(null);
          setRunning(nextRole);
          startRole(nextRole, ticket.id, {
            attempt: retry.attempt, limit: retry.limit,
            // A conflicted sync (Plan 9) is resolved, not implemented; a planner
            // started after the person wrote is answering them (Plan 12).
            ...(nextRole === 'engineer' && ticket.sync ? { task: 'resolve' as const, files: ticket.sync.files } : {}),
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
          ? `${roleCap(record.ticket.run?.role ?? nextRole)} is working…`
          : stalledRun ? `${START_WORD[nextRole]} again` : START_WORD[nextRole]}
      </button>
      {runError ? (
        <span className="foreman-modal__error" role="alert">
          {roleCap(nextRole)} did not start: {runError}
        </span>
      ) : null}
    </div>
  ) : null;

  return (
    <ForemanDialog labelledBy={TITLE_ID} testId="ticket-modal" onClose={onClose} layout="order">
      <header className="foreman-order__head" data-testid="modal-head" data-gate-by={gate?.by ?? 'none'}>
        <div className="foreman-modal__head">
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
        </div>
        <h2 className="foreman-modal__title" id={TITLE_ID}>
          {malformed ? 'Foreman could not read this ticket' : ticket.title}
        </h2>
        <p className="foreman-order__status" data-tone={status.tone} data-testid="status-line">{status.text}</p>
      </header>

      {malformed ? (
        <p className="foreman-modal__error">
          {malformed.file} — {malformed.reason}
        </p>
      ) : null}

      {showNeeds ? (
        <section className="foreman-order__needs" data-testid="needs-you" data-tone={need ? 'needs-you' : 'quiet'}>
          {need?.kind === 'questions' ? (
            <p className="foreman-order__need">{roleCap('ba')} asked {count(need.n, 'question')}. Reply in the chat.</p>
          ) : need?.kind === 'blocked' ? (
            <p className="foreman-order__need">{need.reason} Say what this is for in the chat.</p>
          ) : need?.kind === 'incomplete' ? (
            <p className="foreman-order__need">{roleCap('ba')} left the plan incomplete. Tell {ROLE_WORD.ba} more in the chat, or approve it as it stands.</p>
          ) : need?.kind === 'exhausted' ? (
            <p className="foreman-order__need">Failed {count(need.limit, 'try', 'tries')}. Say what should change in the chat.</p>
          ) : need?.kind === 'concerns' ? (
            <p className="foreman-order__need">{roleCap('qa')} passed it with concerns. Read what was checked before you ship.</p>
          ) : stalledRun && nextRole ? (
            <p className="foreman-order__need">{roleCap(nextRole)} stopped without a result. Start it again, or say more in the chat.</p>
          ) : null}
          {stalledRun ? startButton : null}
          {ticket.stage === 'review' || ticket.stage === 'shipped' ? (
            <ShipSection ticket={ticket} can={shippable(record)} busy={busy} onShip={ship} />
          ) : null}
          {showPlanCheck && ticket.stage !== 'shipped' ? (
            <GateActions
              unansweredCount={unanswered}
              designPassed={designPassed}
              canSendBack={ticket.stage === 'review'}
              disabledReason={null}
              busy={busy}
              onApprove={() => setGate('PASS')}
              onWaive={(reason) => setGate('WAIVED', reason)}
              onSendBack={sendBack}
            />
          ) : null}
        </section>
      ) : null}

      {!stalledRun ? startButton : null}

      {actionError ? (
        <p className="foreman-modal__error" role="alert">{actionError}</p>
      ) : null}

      {malformed ? null : (
        <div className="foreman-order__columns">
          <div className="foreman-order__left">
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
          </div>
          <div className="foreman-order__right">
            <section className="foreman-modal__section">
              <h3 className="foreman-modal__section-name">
                What done looks like
                <span className="foreman-modal__count">{criteria.length}</span>
              </h3>
              {requirements === null ? (
                <p className="foreman-modal__empty">Nothing yet — {ROLE_WORD.ba} has not run.</p>
              ) : criteria.length === 0 ? (
                <p className="foreman-modal__empty">{roleCap('ba')} wrote nothing here.</p>
              ) : (
                <ul className="foreman-modal__list">
                  {criteria.map((c) => <CriterionRow key={c.id} criterion={c} />)}
                </ul>
              )}
            </section>

            <section className="foreman-modal__section">
              <h3 className="foreman-modal__section-name">
                What Foreman decided for you
                <span className="foreman-modal__count">{assumptions.length}</span>
              </h3>
              {assumptions.length === 0 ? (
                <p className="foreman-modal__empty">Nothing was decided for you.</p>
              ) : (
                <ul className="foreman-modal__list">
                  {assumptions.map((a) => <AssumptionRow key={a.id} assumption={a} />)}
                </ul>
              )}
            </section>

            <ImplNotesSection notes={implNotes} total={criteria.length} />
            <TestReportSection report={testReport} />

            {typeof ticket.branch === 'string' ? (
              <section className="foreman-modal__section">
                <h3 className="foreman-modal__section-name">Where the work is</h3>
                <p className="foreman-modal__where" data-testid="modal-where">
                  On branch {ticket.branch}
                  {typeof ticket.worktree === 'string' ? ` · ${ticket.worktree}` : ''}
                </p>
              </section>
            ) : null}
          </div>
        </div>
      )}
    </ForemanDialog>
  );
}
