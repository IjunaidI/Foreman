import type { RunLog } from './foremanClient';

const ROLE_WORD = { ba: 'BA', engineer: 'Engineer', qa: 'QA' } as const;
const SHOW_WHILE_RUNNING = 60;
const SHOW_AFTER = 3;

/** Relative age in one unit: 4s, 2m, 1h. Empty for an empty timestamp. */
export function ago(iso: string, nowMs: number = Date.now()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((nowMs - t) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h`;
}

/**
 * What the agent on this ticket is doing, in sentences. While a run is on,
 * every event; afterwards, the last three — enough to see how it ended
 * without the section outgrowing the ticket.
 */
export function ActivityFeed({ log, nowMs = Date.now() }: { log: RunLog; nowMs?: number }) {
  const role = log.role ? ROLE_WORD[log.role] : 'Foreman';
  const heading = log.running
    ? log.events.length === 0 ? `${role} is starting` : `${role} is working`
    : `${role} finished`;
  const shown = log.events.slice(-(log.running ? SHOW_WHILE_RUNNING : SHOW_AFTER));

  return (
    <section className="foreman-modal__section foreman-activity" data-testid="activity" data-running={log.running ? 'true' : 'false'}>
      <h3 className="foreman-modal__section-name">
        Activity
        <span className="foreman-modal__count">{heading}</span>
      </h3>
      {shown.length > 0 ? (
        <ul className="foreman-modal__list foreman-activity__list">
          {shown.map((e, i) => (
            <li key={`${e.at}-${i}`} className="foreman-activity__row" data-kind={e.kind}>
              <span className="foreman-activity__time">{ago(e.at, nowMs)}</span>
              <span className="foreman-activity__text">{e.summary}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
