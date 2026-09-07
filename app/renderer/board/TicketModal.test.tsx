import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TicketModal } from './TicketModal';
import { setForemanBridge } from './foremanClient';
import { fakeBridge } from './testBridge';
import type { TicketRecord } from '../../shared/ticketSchema';

beforeEach(() => setForemanBridge(null));

function rec(over: Partial<TicketRecord> = {}): TicketRecord {
  return {
    ticket: {
      id: 'FM-003', title: 'Retry bounded QA loop', stage: 'qa',
      created: '', updated: '', gates: {}, retry: { attempt: 2, limit: 3 },
    },
    summary: 'Bound the QA retry loop at three attempts.',
    requirements: {
      completeness: 'partial',
      criteria: [{ id: 'AC-1', text: 'Stops at three', status: 'not_verified' }],
      questions: [{ id: 'Q-1', asked_by: 'BA', asked_at: '2026-08-29T09:40:00.000Z', text: 'What limit?', answer: null, answered_at: null }],
      assumptions: [],
    },
    implNotes: null,
    testReport: null,
    ...over,
  };
}

function backend(handlers: Record<string, (args: Record<string, unknown>) => unknown>) {
  const callBackendTool = vi.fn(async (name: string, args: Record<string, unknown>) => {
    const fn = handlers[name.replace(/^foreman\./, '')];
    if (!fn) throw new Error(`unexpected tool ${name}`);
    return fn(args);
  });
  setForemanBridge(fakeBridge(callBackendTool).bridge);
  return callBackendTool;
}

/** A record past the design gate, at `stage`. */
function past(stage: 'dev' | 'qa' | 'review', over: Partial<TicketRecord> = {}): TicketRecord {
  const base = rec();
  return {
    ...base,
    ticket: {
      ...base.ticket,
      stage,
      gates: { design: { verdict: 'PASS', at: '2026-09-01T00:00:00.000Z', by: 'auto' } },
    },
    requirements: { ...base.requirements!, completeness: 'complete', questions: [] },
    ...over,
  };
}

describe('TicketModal (the work order, Plan 10)', () => {
  it('names the ticket and says what is happening, in words', async () => {
    backend({ get_ticket: () => rec() });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('heading', { name: 'Retry bounded QA loop' })).toBeInTheDocument();
    expect(screen.getByTestId('status-line')).toHaveTextContent('Checking · needs you · 1 question · a standard job');
  });

  it('says the size of the job and what the planner said when the store raised it', async () => {
    backend({
      get_ticket: () => past('dev', {
        requirements: { ...rec().requirements!, completeness: 'complete', questions: [], effort: 'standard', effort_declared: 'small' },
        ticket: { ...past('dev').ticket, retry: { attempt: 0, limit: 3 } },
      }),
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('status-line')).toHaveTextContent('Building · waiting for the builder · a standard job (the planner said a small job)');
  });

  it('says nothing about the size before the planner has run', async () => {
    backend({ get_ticket: () => rec({ requirements: null, ticket: { ...rec().ticket, stage: 'ba', retry: { attempt: 0, limit: 3 } } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('status-line')).not.toHaveTextContent('job');
  });

  it('puts what needs you under the title: the question, and the chat as the way to answer', async () => {
    backend({ get_ticket: () => rec() });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('needs-you')).toHaveTextContent('The planner asked 1 question. Reply in the chat.');
    expect(screen.getByTestId('criterion-AC-1')).toBeInTheDocument();
    expect(screen.queryByTestId('plan-check')).toBeNull();
  });

  it('marks an unattended pass so it is never mistaken for one you read', async () => {
    backend({ get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'dev', gates: { design: { verdict: 'PASS', at: '', by: 'auto' } } } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await waitFor(() => expect(screen.getByTestId('modal-head')).toHaveAttribute('data-gate-by', 'auto'));
    expect(screen.getByTestId('stamp-PASS')).toBeInTheDocument();
  });

  it('says the planner has not run when there are no requirements', async () => {
    backend({ get_ticket: () => rec({ requirements: null }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('Nothing yet — the planner has not run.')).toBeInTheDocument();
  });

  it('opens a malformed ticket to its file and parse error, with no decision offered', async () => {
    backend({ get_ticket: () => rec({ malformed: { file: '.foreman/FM-003/ticket.md', reason: 'Invalid YAML: bad indent' } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText(/Invalid YAML: bad indent/)).toBeInTheDocument();
    expect(screen.getByText(/\.foreman\/FM-003\/ticket\.md/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve the plan' })).toBeNull();
    expect(screen.queryByTestId('chat')).toBeNull();
  });

  it('offers the plan check when the planner left the plan incomplete with nothing to answer, and records an approval as a human PASS', async () => {
    const answered = rec({ ticket: { ...rec().ticket, stage: 'ba' } });
    answered.requirements!.questions[0].answer = 'Three.';
    answered.requirements!.questions[0].answered_at = '2026-08-29T10:02:00.000Z';
    const call = backend({ get_ticket: () => answered, set_design_gate: () => ({ ok: true }) });
    const onChanged = vi.fn();
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={onChanged} />);
    expect(await screen.findByTestId('needs-you')).toHaveTextContent('The planner left the plan incomplete.');
    await userEvent.click(screen.getByRole('button', { name: 'Approve the plan' }));
    expect(call).toHaveBeenCalledWith('set_design_gate', { id: 'FM-003', verdict: 'PASS' });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('offers send-back at Ready only: everywhere else the chat is the way back (Plan 12)', async () => {
    backend({ get_ticket: () => past('review') });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Send it back' })).toBeEnabled();
  });

  it('does not offer send-back at Building, where a message recalls the ticket', async () => {
    backend({ get_ticket: () => past('dev') });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByTestId('chat');
    expect(screen.queryByRole('button', { name: 'Send it back' })).toBeNull();
    expect(screen.queryByTestId('needs-you')).toBeNull();
  });

  it('names the file when a message is rejected', async () => {
    backend({
      get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'ba' } }),
      send_message: () => { throw new Error('EACCES: permission denied'); },
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.type(await screen.findByLabelText('Reply to the planner'), 'Three.');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('.foreman/FM-003/chat.md');
    expect(screen.getByLabelText('Reply to the planner')).toHaveValue('Three.');
  });

  it('closes from the close button', async () => {
    backend({ get_ticket: () => rec() });
    const onClose = vi.fn();
    render(<TicketModal id="FM-003" onClose={onClose} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Close ticket' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows what Foreman decided for you, with the evidence it rests on', async () => {
    const withAssumptions = rec();
    withAssumptions.requirements!.assumptions = [
      { id: 'A-1', text: 'Export writes UTF-8', basis: 'every writer in src/store uses utf8' },
    ];
    backend({ get_ticket: () => withAssumptions });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('assumption-A-1')).toHaveTextContent('Export writes UTF-8');
    expect(screen.getByTestId('assumption-A-1')).toHaveTextContent('every writer in src/store uses utf8');
    expect(screen.getByText('What Foreman decided for you')).toBeInTheDocument();
  });

  it('says so plainly when nothing was decided for you', async () => {
    backend({ get_ticket: () => rec() });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('Nothing was decided for you.')).toBeInTheDocument();
  });

  it('says why the planner could not go on, and what to do', async () => {
    const blocked = rec({ ticket: { ...rec().ticket, stage: 'ba' } });
    blocked.requirements!.completeness = 'blocked';
    blocked.requirements!.questions = [];
    blocked.requirements!.reason = 'The request names no system to export from.';
    backend({ get_ticket: () => blocked });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('needs-you')).toHaveTextContent('The request names no system to export from. Say what this is for in the chat.');
  });

  it('opens a ticket written before assumptions existed without throwing', async () => {
    const legacy = rec();
    delete (legacy.requirements as unknown as Record<string, unknown>).assumptions;
    backend({ get_ticket: () => legacy });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('heading', { name: 'Retry bounded QA loop' })).toBeInTheDocument();
  });

  it('offers Start planning on a ticket still at Planning', async () => {
    backend({ get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'ba' } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Start planning' })).toBeInTheDocument();
  });

  it('does not offer Start planning once the ticket has moved on', async () => {
    backend({ get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'qa' } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByRole('heading', { name: 'Retry bounded QA loop' });
    expect(screen.queryByRole('button', { name: 'Start planning' })).not.toBeInTheDocument();
  });

  it('asks main to run the planner on the open ticket, with its retry position', async () => {
    const call = backend({ get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'ba' } }), start_run: () => ({ started: true }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start planning' }));
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith('start_run', { role: 'ba', id: 'FM-003', attempt: 2, limit: 3 }));
  });

  it('will not ask twice from a double click', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<{ started: boolean }>((r) => { release = () => r({ started: true }); });
    const call = backend({ get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'ba' } }), start_run: () => gate });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start planning' }));
    await userEvent.click(screen.getByRole('button', { name: 'The planner is working…' }));
    expect(call.mock.calls.filter((c) => c[0] === 'start_run')).toHaveLength(1);
    release!();
  });

  it('says the planner is working, so nothing looks like it failed silently', async () => {
    backend({ get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'ba' } }), start_run: () => new Promise(() => {}) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start planning' }));
    expect(screen.getByRole('button', { name: 'The planner is working…' })).toBeDisabled();
  });

  it('surfaces a failed start instead of swallowing it', async () => {
    backend({
      get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'ba' } }),
      start_run: () => { throw new Error('no provider configured'); },
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start planning' }));
    expect(await screen.findByText(/no provider configured/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Start planning' })).toBeEnabled();
  });

  it('shows why main refused to start a run', async () => {
    backend({
      get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'ba' } }),
      start_run: () => ({ started: false, reason: 'BA is already running on FM-003.' }),
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start planning' }));
    expect(await screen.findByText(/already running on FM-003/)).toBeInTheDocument();
  });

  it('drops the running echo when main says the run settled', async () => {
    const { bridge, emit } = fakeBridge((name) =>
      name === 'get_ticket' ? rec({ ticket: { ...rec().ticket, stage: 'ba' } }) : new Promise(() => {})
    );
    setForemanBridge(bridge);
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start planning' }));
    expect(screen.getByRole('button', { name: 'The planner is working…' })).toBeDisabled();
    act(() => emit({ reason: 'run_settled', id: 'FM-003' }));
    expect(await screen.findByRole('button', { name: 'Start planning' })).toBeEnabled();
  });

  it('offers to start a role again when it stopped without a result', async () => {
    const stalledRec = past('dev', { implNotes: null });
    stalledRec.ticket = { ...stalledRec.ticket, updated: '2026-09-02T09:00:00.000Z', runs: [{ role: 'engineer', started_at: '2026-09-02T09:10:00.000Z', ended_at: '2026-09-02T09:20:00.000Z' }] };
    backend({ get_ticket: () => stalledRec });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('needs-you')).toHaveTextContent('The builder stopped without a result.');
    expect(screen.getByRole('button', { name: 'Start building again' })).toBeEnabled();
  });
});

describe('TicketModal — the back half of the pipeline', () => {
  it('shows what was built, as n of m done', async () => {
    backend({ get_ticket: () => past('qa', { implNotes: { covers: ['AC-1'] } }) });
    render(<TicketModal id="FM-020" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByText('What was built')).toBeInTheDocument();
    expect(screen.getByText('1 of 1 done')).toBeInTheDocument();
    expect(screen.getByTestId('covers')).toHaveTextContent('AC-1');
  });

  it('shows each test result over its evidence, under What was checked', async () => {
    backend({
      get_ticket: () => past('review', {
        implNotes: { covers: ['AC-1'] },
        testReport: {
          verdict: 'PASS',
          command: 'npm run test:run',
          results: [{ id: 'AC-1', status: 'verified', evidence: 'export.test.ts:44' }],
        },
      }),
    });
    render(<TicketModal id="FM-021" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('result-AC-1')).toHaveTextContent('export.test.ts:44');
    expect(screen.getByTestId('test-command')).toHaveTextContent('npm run test:run');
    expect(screen.getByText('What was checked')).toBeInTheDocument();
  });

  it('offers Start building at Building and Start checking at Checking, never both', async () => {
    backend({ get_ticket: () => past('dev', { implNotes: null }) });
    const { unmount } = render(<TicketModal id="FM-022" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Start building' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start checking' })).toBeNull();
    unmount();

    backend({ get_ticket: () => past('qa', { implNotes: { covers: ['AC-1'] } }) });
    render(<TicketModal id="FM-023" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Start checking' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start building' })).toBeNull();
  });

  it('says a role is working and refuses a second click', async () => {
    backend({ get_ticket: () => past('dev', { implNotes: null }), start_run: () => new Promise(() => {}) });
    render(<TicketModal id="FM-024" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start building' }));
    expect(await screen.findByRole('button', { name: 'The builder is working…' })).toBeDisabled();
  });

  it('shows no plan check once the plan is behind the ticket and nothing needs you', async () => {
    backend({ get_ticket: () => past('qa', { implNotes: { covers: ['AC-1'] } }) });
    render(<TicketModal id="FM-025" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByTestId('status-line');
    expect(screen.queryByTestId('plan-check')).toBeNull();
    expect(screen.queryByTestId('needs-you')).toBeNull();
  });

  it('says a failed ticket needs you once its tries are spent', async () => {
    const spent = past('qa', { implNotes: { covers: ['AC-1'] } });
    spent.ticket = { ...spent.ticket, retry: { attempt: 3, limit: 3 } };
    backend({ get_ticket: () => spent });
    render(<TicketModal id="FM-026" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('needs-you')).toHaveTextContent('Failed 3 tries. Say what should change in the chat.');
  });
});

describe('TicketModal and the chat (Plan 12)', () => {
  const chat = {
    messages: [
      { id: 'M-1', from: 'person' as const, at: '2026-09-05T09:00:00.000Z', text: 'Bound the QA retry loop at three attempts.' },
      { id: 'M-2', from: 'ba' as const, at: '2026-09-05T09:01:00.000Z', text: 'What limit?', question_id: 'Q-1' },
    ],
  };

  it('shows the conversation first on the left, both voices, with the open question marked', async () => {
    backend({ get_ticket: () => rec({ chat }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    const section = await screen.findByTestId('chat');
    expect(section).toHaveTextContent('1 waiting on you');
    expect(section).toHaveTextContent('Chat with the planner');
    expect(screen.getByTestId('message-M-1')).toHaveAttribute('data-from', 'person');
    expect(screen.getByTestId('message-M-2')).toHaveAttribute('data-question', 'open');
    expect(screen.getByTestId('message-M-2')).toHaveTextContent('The planner');
    expect(section.parentElement!.firstElementChild).toBe(section);
  });

  it('sends a message through main, shows it at once, and clears the box', async () => {
    let sent = false;
    const atBA = (over: Partial<TicketRecord>) => rec({ ticket: { ...rec().ticket, stage: 'ba' }, ...over });
    const call = backend({
      get_ticket: () => (sent ? atBA({ chat: { messages: [...chat.messages, { id: 'M-3', from: 'person', at: '', text: 'Three.', answers: ['Q-1'] }] }, requirements: { ...rec().requirements!, questions: [{ ...rec().requirements!.questions[0], answer: 'Three.' }] } }) : atBA({ chat })),
      send_message: () => { sent = true; return { id: 'M-3', answered: ['Q-1'], recalled: false }; },
    });
    const onChanged = vi.fn();
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={onChanged} />);
    await userEvent.type(await screen.findByLabelText('Reply to the planner'), 'Three.');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(call).toHaveBeenCalledWith('send_message', { id: 'FM-003', text: 'Three.' });
    expect(await screen.findByTestId('message-M-3')).toHaveTextContent('Three.');
    await waitFor(() => expect(screen.getByLabelText('Tell the planner more')).toHaveValue(''));
    expect(screen.getByTestId('message-M-2')).toHaveAttribute('data-question', 'answered');
    expect(onChanged).toHaveBeenCalled();
  });

  it('says a message at Building changes what you asked for', async () => {
    backend({ get_ticket: () => past('dev', { chat }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByLabelText('Change what you asked for')).toBeInTheDocument();
  });

  it('makes a new request from a message at Ready, and says which', async () => {
    const call = backend({
      get_ticket: () => past('review', { chat }),
      create_ticket: () => ({ id: 'FM-009' }),
      start_run: () => ({ started: true }),
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.type(await screen.findByLabelText('Ask for more as a new request'), 'Also export as PDF. Same layout.');
    await userEvent.click(screen.getByRole('button', { name: 'New request' }));
    await waitFor(() => expect(call).toHaveBeenCalledWith('create_ticket', { title: 'Also export as PDF', summary: 'Also export as PDF. Same layout.' }));
    expect(await screen.findByTestId('chat-note')).toHaveTextContent('Created FM-009 from your message');
    expect(call).not.toHaveBeenCalledWith('send_message', expect.anything());
  });

  it('starts the planner by hand with the reply task when the person spoke last', async () => {
    const call = backend({
      get_ticket: () => rec({ ticket: { ...rec().ticket, stage: 'ba' }, requirements: { ...rec().requirements!, questions: [] }, chat: { messages: [...chat.messages, { id: 'M-3', from: 'person', at: '', text: 'Three.' }] } }),
      start_run: () => ({ started: true }),
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start planning' }));
    await waitFor(() => expect(call).toHaveBeenCalledWith('start_run', expect.objectContaining({ role: 'ba', id: 'FM-003', task: 'reply' })));
  });

  it('shows the planner reading the message while its run is on the ticket', async () => {
    backend({
      get_ticket: () => rec({ chat, ticket: { ...rec().ticket, stage: 'ba', run: { role: 'ba', started_at: new Date().toISOString() } } }),
      get_run_log: () => ({ role: 'ba', running: true, events: [{ at: new Date().toISOString(), kind: 'tool', summary: 'Reading README.md' }] }),
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('chat-live')).toHaveTextContent('The planner is reading your message · Reading README.md');
  });
});

describe('the activity section', () => {
  it('shows what the agent is doing while a run is on the ticket', async () => {
    const live = past('dev', { ticket: { ...past('dev').ticket, run: { role: 'engineer', started_at: new Date().toISOString() } } });
    backend({
      get_ticket: () => live,
      get_run_log: () => ({ role: 'engineer', running: true, events: [
        { at: new Date().toISOString(), kind: 'tool', summary: 'Editing README.md' },
      ] }),
    });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('activity')).toHaveTextContent('Editing README.md');
    expect(screen.getByRole('button', { name: 'The builder is working…' })).toBeDisabled();
  });

  it('shows no activity section on a ticket nothing has run on', async () => {
    backend({ get_ticket: () => rec() });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByRole('heading', { name: 'Retry bounded QA loop' });
    expect(screen.queryByTestId('activity')).toBeNull();
  });
});

describe('TicketModal and the branch (Plan 8b)', () => {
  it('says where the work is, last, once the ticket has a branch', async () => {
    const r = past('qa');
    backend({ get_ticket: () => ({ ...r, ticket: { ...r.ticket, branch: 'foreman/FM-003', worktree: '/x/.foreman-worktrees/app/FM-003' } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('modal-where')).toHaveTextContent('On branch foreman/FM-003 · /x/.foreman-worktrees/app/FM-003');
    const sections = [...document.querySelectorAll('.foreman-order__right .foreman-modal__section-name')].map((n) => n.textContent);
    expect(sections[sections.length - 1]).toBe('Where the work is');
  });

  it('says nothing about a branch when there is none', async () => {
    backend({ get_ticket: () => past('qa') });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await screen.findByRole('heading', { name: 'Retry bounded QA loop' });
    expect(screen.queryByTestId('modal-where')).not.toBeInTheDocument();
  });
});

describe('TicketModal and the ship (Plan 9)', () => {
  const ready = (over: Partial<TicketRecord['ticket']> = {}) => {
    const r = past('review');
    return {
      ...r,
      ticket: {
        ...r.ticket,
        gates: { ...r.ticket.gates, verdict: { verdict: 'PASS' as const, at: '2026-09-05T00:00:00.000Z', by: 'qa' as const } },
        branch: 'foreman/FM-003',
        retry: { attempt: 0, limit: 3 },
        ...over,
      },
      implNotes: { covers: ['AC-1'] },
      testReport: { verdict: 'PASS' as const, results: [] },
    };
  };

  it('offers Ship at Ready, under the title, and sends the ticket to main', async () => {
    const call = backend({ get_ticket: () => ready(), ship_ticket: () => ({ shipped: true, commit: 'c0ffee', pushed: 'no-remote' }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('ship-status')).toHaveTextContent('Ready to ship.');
    expect(screen.getByTestId('needs-you')).toContainElement(screen.getByTestId('ship-section'));
    await userEvent.click(screen.getByRole('button', { name: 'Ship' }));
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith('ship_ticket', { id: 'FM-003' }));
  });

  it('shows the refusal verbatim when the ship cannot happen', async () => {
    backend({ get_ticket: () => ready(), ship_ticket: () => ({ shipped: false, reason: 'The project has staged changes. Commit or unstage them, then ship again.' }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Ship' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('staged changes');
  });

  it('says what a ship left behind, and drops the plan check', async () => {
    backend({ get_ticket: () => ready({ stage: 'shipped', shipped: { at: '', commit: 'c0ffee1234', onto: 'main', pushed: 'pushed' }, branch: undefined }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('ship-status')).toHaveTextContent('Shipped as c0ffee1 onto main · pushed');
    expect(screen.getByTestId('status-line')).toHaveTextContent('Shipped as c0ffee1 onto main · pushed');
    expect(screen.queryByRole('button', { name: 'Ship' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send it back' })).not.toBeInTheDocument();
  });

  it('names the hand-off when main moved', async () => {
    backend({ get_ticket: () => ready({ sync: { files: ['index.html'], main: 'abc', at: '' } }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    expect(await screen.findByTestId('ship-status')).toHaveTextContent('the builder resolves conflicts in index.html');
    expect(screen.getByRole('button', { name: 'Ship' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Start building' })).toBeInTheDocument();
  });

  it('starts the builder by hand with the resolve task and the files', async () => {
    const call = backend({ get_ticket: () => ready({ sync: { files: ['index.html'], main: 'abc', at: '' } }), start_run: () => ({ started: true }) });
    render(<TicketModal id="FM-003" onClose={() => {}} onChanged={() => {}} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Start building' }));
    await vi.waitFor(() => expect(call).toHaveBeenCalledWith('start_run', { role: 'engineer', id: 'FM-003', attempt: 0, limit: 3, task: 'resolve', files: ['index.html'] }));
  });
});
