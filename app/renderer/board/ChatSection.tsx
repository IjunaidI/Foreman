import { useState } from 'react';
import type { FormEvent } from 'react';
import type { ChatFile, Question } from '../../shared/ticketSchema';
import type { StageId } from '../../shared/types';
import type { RunLog } from './foremanClient';

/** `29 Aug 09:40` — short enough to sit beside the speaker on one line. */
export function shortStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d
    .toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    .replace(',', '');
}

export type ComposerMode = 'more' | 'reply' | 'change' | 'new-request';

/**
 * What a message will do here, from the ticket's state (spec A18): the store
 * decides, and the box says so before you type. The placeholder table is
 * the design's.
 */
export function composerMode(stage: StageId, openQuestions: number): ComposerMode {
  if (stage === 'review' || stage === 'shipped') return 'new-request';
  if (stage === 'dev' || stage === 'qa') return 'change';
  return openQuestions > 0 ? 'reply' : 'more';
}

const PLACEHOLDER: Record<ComposerMode, string> = {
  more: 'Tell the planner more',
  reply: 'Reply to the planner',
  change: 'Change what you asked for',
  'new-request': 'Ask for more as a new request',
};

const COMMIT: Record<ComposerMode, string> = {
  more: 'Send',
  reply: 'Send',
  change: 'Send',
  'new-request': 'New request',
};

/**
 * The conversation with BA (Plan 12). The request first, then BA's questions
 * and replies and the person's messages, in order; one box at the bottom.
 * A question reads as open until a reply lands, and the live line under the
 * box says BA is on it while it is.
 */
export function ChatSection({
  chat,
  questions,
  stage,
  busy,
  log,
  onSend,
  onNewRequest,
}: {
  chat: ChatFile | null | undefined;
  questions: Question[];
  stage: StageId;
  busy: boolean;
  log: RunLog | null;
  onSend: (text: string) => Promise<boolean>;
  onNewRequest: (text: string) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  const messages = chat?.messages ?? [];
  const openIds = new Set(questions.filter((q) => q.answer === null || q.answer === undefined).map((q) => q.id));
  const mode = composerMode(stage, openIds.size);
  const baLive = log?.running === true && log.role === 'ba';
  const lastEvent = baLive ? log.events[log.events.length - 1]?.summary : undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setSending(true);
    setCreated(null);
    if (mode === 'new-request') {
      const id = await onNewRequest(text);
      setSending(false);
      if (id) { setDraft(''); setCreated(id); }
      return;
    }
    const ok = await onSend(text);
    setSending(false);
    // Cleared only once the store has it: losing a typed message is worse
    // than a slow save, so a failure leaves the text where it was.
    if (ok) setDraft('');
  }

  return (
    <section className="foreman-modal__section foreman-chat" data-testid="chat" data-mode={mode}>
      <h3 className="foreman-modal__section-name">
        Chat with the planner
        <span className="foreman-modal__count">
          {openIds.size > 0 ? `${openIds.size} waiting on you` : `${messages.length} message${messages.length === 1 ? '' : 's'}`}
        </span>
      </h3>

      {messages.length === 0 ? (
        <p className="foreman-modal__empty">No conversation yet.</p>
      ) : (
        <ul className="foreman-modal__list foreman-chat__list">
          {messages.map((m) => {
            const open = m.question_id !== undefined && openIds.has(m.question_id);
            return (
              <li
                key={m.id}
                className="foreman-chat__message"
                data-from={m.from}
                data-question={m.question_id ? (open ? 'open' : 'answered') : undefined}
                data-testid={`message-${m.id}`}
              >
                <span className="foreman-chat__stamp">
                  {m.from === 'person' ? 'You' : 'The planner'} · {shortStamp(m.at)}
                  {open ? ' · waiting on you' : ''}
                </span>
                <p className="foreman-chat__text">{m.text}</p>
              </li>
            );
          })}
        </ul>
      )}

      <form className="foreman-chat__composer" onSubmit={submit}>
        <textarea
          className="foreman-input foreman-chat__box"
          aria-label={PLACEHOLDER[mode]}
          placeholder={PLACEHOLDER[mode]}
          rows={2}
          value={draft}
          disabled={busy || sending}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submit(e);
          }}
        />
        <button
          type="submit"
          className="foreman-button"
          data-variant="primary"
          disabled={busy || sending || draft.trim() === ''}
        >
          {COMMIT[mode]}
        </button>
      </form>

      {mode === 'new-request' ? (
        <p className="foreman-chat__note" data-testid="chat-note">
          {created
            ? `Created ${created} from your message. BA is on it.`
            : stage === 'shipped'
              ? 'This ticket has shipped. A message here starts a new request.'
              : 'This ticket is ready. A message here starts a new request; use Send it back if it is wrong.'}
        </p>
      ) : baLive ? (
        <p className="foreman-chat__note foreman-chat__live" data-testid="chat-live" role="status">
          The planner is reading your {messages.length <= 1 ? 'request' : 'message'}{lastEvent ? ` · ${lastEvent}` : ''}
        </p>
      ) : null}
    </section>
  );
}
