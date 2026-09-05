import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, mkdir, writeFile, readdir, realpath } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  listTickets, readTicket, createTicket, writeRequirements,
  answerQuestion, setDesignGate, recallTicket, askQuestion,
  writeImplNotes, writeTestReport, prepareRun, finishRun,
  beginShip, endShip, markSyncConflict, markRecheck, markSynced, markShipped,
  sendMessage, readChat,
} from './ticketStore';
import { criterionHash } from './hash';
import type { Assumption, Criterion } from '../../shared/ticketSchema';

// The worktree cases spawn git many times; the default 5 s is not enough under a full run.
vi.setConfig({ testTimeout: 30_000 });

let parent: string;
let root: string;

beforeEach(async () => {
  // Nested, because a worktree lands beside the project and must be removed
  // with it. realpath: macOS's tmpdir is a symlink and git reports real paths.
  parent = await realpath(await mkdtemp(path.join(tmpdir(), 'foreman-')));
  root = path.join(parent, 'app');
  await mkdir(root);
});
afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

/**
 * A ticket at FM-001 with requirements already written. Returns nothing — the
 * suite's shared `root` is the store.
 */
async function seed(req: {
  completeness: 'complete' | 'partial' | 'blocked';
  criteria: Criterion[];
}): Promise<void> {
  await createTicket(root, { title: 'Add session export', summary: 'Export as markdown.' });
  await writeRequirements(root, 'FM-001', {
    completeness: req.completeness,
    criteria: req.criteria,
    questions: [],
    assumptions: [],
  });
}

describe('createTicket', () => {
  it('creates a ticket directory with a spine and returns the id', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: 'Export a session.' });
    expect(id).toMatch(/^FM-\d{3}$/);
    const rec = await readTicket(root, id);
    expect(rec.ticket.title).toBe('Add export');
    expect(rec.ticket.stage).toBe('intake');
    expect(rec.summary.trim()).toBe('Export a session.');
    expect(rec.requirements).toBeNull();
  });

  it('allocates sequential ids', async () => {
    const a = await createTicket(root, { title: 'One', summary: '' });
    const b = await createTicket(root, { title: 'Two', summary: '' });
    expect(b).not.toBe(a);
    expect(Number(b.slice(3))).toBeGreaterThan(Number(a.slice(3)));
  });
});

describe('listTickets', () => {
  it('returns an empty list when .foreman does not exist', async () => {
    expect(await listTickets(root)).toEqual([]);
  });

  it('lists every ticket directory', async () => {
    await createTicket(root, { title: 'One', summary: '' });
    await createTicket(root, { title: 'Two', summary: '' });
    const all = await listTickets(root);
    expect(all).toHaveLength(2);
    expect(all.map((t) => t.ticket.title).sort()).toEqual(['One', 'Two']);
  });

  it('reports a malformed ticket instead of throwing or dropping it', async () => {
    await mkdir(path.join(root, '.foreman', 'FM-900'), { recursive: true });
    await writeFile(path.join(root, '.foreman', 'FM-900', 'ticket.md'), 'no frontmatter here\n');
    const all = await listTickets(root);
    expect(all).toHaveLength(1);
    expect(all[0].malformed?.file).toContain('ticket.md');
    expect(all[0].malformed?.reason).toMatch(/frontmatter/i);
  });
});

describe('writeRequirements', () => {
  it('writes criteria and advances the ticket when BA asserts completeness', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }],
      questions: [],
      context: 'Some background.',
    });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.criteria).toHaveLength(1);
    expect(rec.ticket.gates.design).toMatchObject({ verdict: 'PASS', by: 'auto' });
    expect(rec.ticket.stage).toBe('dev');
  });

  it('holds the ticket at BA when a question is unanswered', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }],
      questions: [{
        id: 'Q-1', asked_by: 'ba', asked_at: '2026-08-30T09:00:00.000Z',
        text: 'which format?', answer: null, answered_at: null,
      }],
    });
    const rec = await readTicket(root, id);
    expect(rec.ticket.gates.design).toBeUndefined();
    expect(rec.ticket.stage).toBe('ba');
  });

  it('holds the ticket when BA did not assert completeness', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'partial',
      criteria: [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }],
    });
    const rec = await readTicket(root, id);
    expect(rec.ticket.stage).toBe('ba');
  });
});

describe('answerQuestion', () => {
  it('records the answer and advances once the last one is answered', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }],
      questions: [{
        id: 'Q-1', asked_by: 'ba', asked_at: '2026-08-30T09:00:00.000Z',
        text: 'which format?', answer: null, answered_at: null,
      }],
    });
    await answerQuestion(root, id, 'Q-1', 'Markdown.');
    const rec = await readTicket(root, id);
    expect(rec.requirements?.questions[0].answer).toBe('Markdown.');
    expect(rec.requirements?.questions[0].answered_at).toBeTruthy();
    expect(rec.ticket.gates.design).toMatchObject({ verdict: 'PASS', by: 'auto' });
    expect(rec.ticket.stage).toBe('dev');
  });

  it('rejects an unknown question id', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'partial',
      criteria: [{ id: 'AC-1', text: 'x', status: 'not_verified' }],
    });
    await expect(answerQuestion(root, id, 'Q-9', 'nope')).rejects.toThrow(/Q-9/);
  });
});

describe('setDesignGate and recallTicket', () => {
  it('records a human approval distinctly from an auto one', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await setDesignGate(root, id, 'PASS');
    const rec = await readTicket(root, id);
    expect(rec.ticket.gates.design).toMatchObject({ verdict: 'PASS', by: 'human' });
  });

  it('requires a reason for a waiver', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await expect(setDesignGate(root, id, 'WAIVED')).rejects.toThrow(/reason/i);
    await setDesignGate(root, id, 'WAIVED', 'Spike only.');
    const rec = await readTicket(root, id);
    expect(rec.ticket.gates.design?.reason).toBe('Spike only.');
  });

  it('recall returns an advanced ticket to BA and records the reason', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }],
    });
    expect((await readTicket(root, id)).ticket.stage).toBe('dev');

    await recallTicket(root, id, 'Wrong scope.');
    const rec = await readTicket(root, id);
    expect(rec.ticket.stage).toBe('ba');
    expect(rec.ticket.gates.design).toBeUndefined();
    expect(rec.requirements?.completeness).toBe('partial');
  });
});

describe('write safety', () => {
  it('preserves unknown frontmatter keys across a write', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    const file = path.join(root, '.foreman', id, 'ticket.md');
    const original = await readFile(file, 'utf8');
    await writeFile(file, original.replace('id:', 'experimental_field: keep-me\nid:'));

    await setDesignGate(root, id, 'PASS');
    const after = await readFile(file, 'utf8');
    expect(after).toContain('experimental_field: keep-me');
  });

  it('leaves no temp files behind', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await setDesignGate(root, id, 'PASS');
    const entries = await readdir(path.join(root, '.foreman', id));
    expect(entries.filter((e) => e.includes('.tmp'))).toEqual([]);
  });
});

describe('assumptions and askQuestion', () => {
  it('preserves recorded assumptions when a later write does not mention them', async () => {
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await writeRequirements(root, id, {
      completeness: 'partial',
      criteria: [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' }],
      assumptions: [{ id: 'A-1', text: 'UTF-8', basis: 'every writer in src/store' }],
    });
    // A re-run that only revises criteria must not erase the audit trail.
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'exports a .md file', status: 'not_verified' }],
    });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.assumptions).toHaveLength(1);
    expect(rec.requirements?.assumptions[0].basis).toBe('every writer in src/store');
  });

  it('fills in a missing assumption id rather than rendering a blank one', async () => {
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' }],
      assumptions: [{ text: 'UTF-8', basis: 'convention' } as unknown as Assumption],
    });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.assumptions[0].id).toBe('A-1');
  });

  it('advances a ticket whose requirements carry assumptions but no questions', async () => {
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' }],
      assumptions: [{ id: 'A-1', text: 'UTF-8', basis: 'convention' }],
    });
    const rec = await readTicket(root, id);
    expect(rec.ticket.stage).toBe('dev');
    expect(rec.ticket.gates.design?.by).toBe('auto');
  });

  it('asks a question, which holds the ticket at BA', async () => {
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await writeRequirements(root, id, {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' }],
    });
    const qid = await askQuestion(root, id, 'One file per session or per day?');
    expect(qid).toBe('Q-1');
    const rec = await readTicket(root, id);
    expect(rec.requirements?.questions[0].answer).toBeNull();
    expect(rec.requirements?.questions[0].asked_by).toBe('ba');
    expect(rec.ticket.stage).toBe('ba');
  });

  it('numbers a second question from the highest existing id, not the array length', async () => {
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await writeRequirements(root, id, {
      completeness: 'partial',
      criteria: [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' }],
      questions: [{
        id: 'Q-7', asked_by: 'ba', asked_at: '', text: 'earlier',
        answer: 'yes', answered_at: '',
      }],
    });
    expect(await askQuestion(root, id, 'another')).toBe('Q-8');
  });

  it('creates requirements when BA asks before writing any', async () => {
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await askQuestion(root, id, 'What is this for?');
    const rec = await readTicket(root, id);
    expect(rec.requirements?.questions).toHaveLength(1);
    expect(rec.ticket.stage).toBe('ba');
  });

  it('refuses an empty question', async () => {
    const id = await createTicket(root, { title: 'Export', summary: 'x' });
    await expect(askQuestion(root, id, '   ')).rejects.toThrow(/text/i);
  });
});

describe('a ticket directory with no ticket.md', () => {
  // Found live: one such directory threw ENOENT out of listTickets and took
  // the whole board down with an error banner. Plan 2's invariant is that a
  // ticket which cannot be read is shown as malformed, never dropped and
  // never fatal — that covered a parse failure but not a missing spine.
  it('is reported as malformed rather than throwing', async () => {
    const dir = path.join(root, '.foreman', 'FM-009');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'requirements.md'), '---\ncompleteness: partial\n---\n', 'utf8');

    const rec = await readTicket(root, 'FM-009');
    expect(rec.malformed?.file).toContain('ticket.md');
    expect(rec.ticket.id).toBe('FM-009');
  });

  it('still errors on an id that names no directory at all', async () => {
    // Distinct case: the ticket does not exist, so get_ticket must fail rather
    // than hand back an empty card that looks like a real but broken ticket.
    await expect(readTicket(root, 'FM-404')).rejects.toThrow();
  });

  it('does not stop the other tickets from listing', async () => {
    await createTicket(root, { title: 'A real one', summary: '' });
    const dir = path.join(root, '.foreman', 'FM-009');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'requirements.md'), '---\ncompleteness: partial\n---\n', 'utf8');

    const all = await listTickets(root);
    expect(all).toHaveLength(2);
    expect(all.filter((r) => !r.malformed)).toHaveLength(1);
  });
});

describe('writeImplNotes', () => {
  it('moves an approved ticket from Dev to QA', async () => {
    await seed({ completeness: 'complete', criteria: [
      { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' },
    ] });
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'], notes: 'Added the exporter.' });

    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.stage).toBe('qa');
    expect(rec.implNotes?.covers).toEqual(['AC-1']);
  });

  it('refuses notes that cover nothing', async () => {
    await seed({ completeness: 'complete', criteria: [
      { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' },
    ] });
    await expect(writeImplNotes(root, 'FM-001', { covers: [] }))
      .rejects.toThrow(/must name the criteria/i);
  });

  // An Engineer cannot claim to have built something nobody specified.
  it('refuses a criterion id that does not exist', async () => {
    await seed({ completeness: 'complete', criteria: [
      { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' },
    ] });
    await expect(writeImplNotes(root, 'FM-001', { covers: ['AC-1', 'AC-7'] }))
      .rejects.toThrow(/AC-7/);
  });

  it('does not move a ticket whose design gate has not passed', async () => {
    await seed({ completeness: 'partial', criteria: [
      { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' },
    ] });
    await expect(writeImplNotes(root, 'FM-001', { covers: ['AC-1'] }))
      .rejects.toThrow(/design gate/i);
  });
});

describe('writeTestReport', () => {
  const criteria: Criterion[] = [
    { id: 'AC-1', text: 'exports a .md file', status: 'not_verified' },
    { id: 'AC-2', text: 'a cancelled export leaves no file', status: 'not_verified' },
  ];

  async function seedAtQA() {
    await seed({ completeness: 'complete', criteria });
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1', 'AC-2'] });
  }

  it('stamps a passing verdict and moves the ticket to Review', async () => {
    await seedAtQA();
    await writeTestReport(root, 'FM-001', {
      verdict: 'PASS',
      command: 'npm run test:run',
      results: [
        { id: 'AC-1', status: 'verified', evidence: 'export.test.ts writes the file' },
        { id: 'AC-2', status: 'verified', evidence: 'export.test.ts asserts no partial' },
      ],
    });

    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.gates.verdict).toMatchObject({ verdict: 'PASS', by: 'qa' });
    expect(rec.ticket.stage).toBe('review');
    expect(rec.testReport?.command).toBe('npm run test:run');
  });

  // The rule the whole task exists for.
  it('downgrades a claimed PASS when a criterion has no result', async () => {
    await seedAtQA();
    await writeTestReport(root, 'FM-001', {
      verdict: 'PASS',
      results: [{ id: 'AC-1', status: 'verified', evidence: 'export.test.ts' }],
    });

    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.gates.verdict?.verdict).toBe('NOT_VERIFIED');
    // An unverified verdict is a failed attempt: Engineer's turn, per the QA loop.
    expect(rec.ticket.stage).toBe('dev');
  });

  it('keeps a claimed CONCERNS even when every result verified', async () => {
    await seedAtQA();
    await writeTestReport(root, 'FM-001', {
      verdict: 'CONCERNS',
      results: [
        { id: 'AC-1', status: 'verified', evidence: 'export.test.ts' },
        { id: 'AC-2', status: 'verified', evidence: 'export.test.ts' },
      ],
    });

    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.gates.verdict?.verdict).toBe('CONCERNS');
    // Everything passed; the concern is for a person to read at Review.
    expect(rec.ticket.stage).toBe('review');
  });

  it('refuses a waiver from an agent', async () => {
    await seedAtQA();
    await expect(writeTestReport(root, 'FM-001', { verdict: 'WAIVED', results: [] }))
      .rejects.toThrow(/only a person/i);
  });

  it('mirrors each result onto its criterion with the text it verified', async () => {
    await seedAtQA();
    await writeTestReport(root, 'FM-001', {
      verdict: 'PASS',
      results: [
        { id: 'AC-1', status: 'verified', evidence: 'export.test.ts' },
        { id: 'AC-2', status: 'failed', evidence: 'leaves export.md.tmp behind' },
      ],
    });

    const rec = await readTicket(root, 'FM-001');
    const [one, two] = rec.requirements!.criteria;
    expect(one.status).toBe('verified');
    expect(one.verified_text_hash).toBe(criterionHash(one.text));
    expect(two.status).toBe('failed');
  });

  it('refuses a report on a ticket that has not been implemented', async () => {
    await seed({ completeness: 'complete', criteria });
    await expect(writeTestReport(root, 'FM-001', { verdict: 'PASS', results: [] }))
      .rejects.toThrow(/no implementation/i);
  });

  it('clears the verdict gate on a recall, as well as the design gate', async () => {
    await seedAtQA();
    await writeTestReport(root, 'FM-001', {
      verdict: 'PASS',
      results: [
        { id: 'AC-1', status: 'verified', evidence: 'export.test.ts' },
        { id: 'AC-2', status: 'verified', evidence: 'export.test.ts' },
      ],
    });
    expect((await readTicket(root, 'FM-001')).ticket.stage).toBe('review');

    await recallTicket(root, 'FM-001', 'the export format changed');
    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.gates.verdict).toBeUndefined();
    expect(rec.ticket.stage).toBe('ba');
  });
});

describe('criteria and questions arrive in whatever shape the agent sent', () => {
  // Observed live 2026-09-01: BA wrote 26 criteria as plain strings, because
  // nothing declared the shape. Every id was undefined, so the modal rendered
  // 26 blank rows, writeImplNotes rejected every `covers` id, and QA could
  // never match a result to a criterion. The ticket was unworkable at Dev.
  it('turns a bare string criterion into a usable one', async () => {
    await createTicket(root, { title: 'update readme', summary: '' });
    await writeRequirements(root, 'FM-001', {
      completeness: 'complete',
      criteria: ['README names all three exams', 'the gate lists four commands'] as never,
      questions: [],
      assumptions: [],
    });

    const rec = await readTicket(root, 'FM-001');
    expect(rec.requirements!.criteria).toEqual([
      { id: 'AC-1', text: 'README names all three exams', status: 'not_verified' },
      { id: 'AC-2', text: 'the gate lists four commands', status: 'not_verified' },
    ]);
  });

  it('keeps ids the agent did supply, and fills only the gaps', async () => {
    await createTicket(root, { title: 'x', summary: '' });
    await writeRequirements(root, 'FM-001', {
      completeness: 'complete',
      criteria: [
        { id: 'AC-7', text: 'already numbered', status: 'not_verified' },
        { text: 'not numbered' },
      ] as never,
      questions: [],
      assumptions: [],
    });

    const ids = (await readTicket(root, 'FM-001')).requirements!.criteria.map((c) => c.id);
    expect(ids).toEqual(['AC-7', 'AC-8']);
  });

  it('preserves unknown keys on a criterion', async () => {
    await createTicket(root, { title: 'x', summary: '' });
    await writeRequirements(root, 'FM-001', {
      completeness: 'complete',
      criteria: [{ text: 'a thing', given: 'some state' }] as never,
      questions: [],
      assumptions: [],
    });

    const [c] = (await readTicket(root, 'FM-001')).requirements!.criteria;
    expect((c as Record<string, unknown>).given).toBe('some state');
  });

  it('drops an entry with no text rather than showing a blank row', async () => {
    await createTicket(root, { title: 'x', summary: '' });
    await writeRequirements(root, 'FM-001', {
      completeness: 'complete',
      criteria: [{ text: 'a real one' }, {}, { text: '   ' }] as never,
      questions: [],
      assumptions: [],
    });

    expect((await readTicket(root, 'FM-001')).requirements!.criteria).toHaveLength(1);
  });

  // A criterion with no text is not a criterion, so a whole array of them is
  // no criteria at all — and that holds the gate rather than advancing on junk.
  it('holds the gate when nothing in the array was usable', async () => {
    await createTicket(root, { title: 'x', summary: '' });
    await writeRequirements(root, 'FM-001', {
      completeness: 'complete',
      criteria: [{}, { text: '  ' }] as never,
      questions: [],
      assumptions: [],
    });

    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.stage).toBe('ba');
    expect(rec.ticket.gates.design).toBeUndefined();
  });

  it('turns a bare string question into one that holds the gate', async () => {
    await createTicket(root, { title: 'x', summary: '' });
    await writeRequirements(root, 'FM-001', {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'a thing', status: 'not_verified' }],
      questions: ['which format?'] as never,
      assumptions: [],
    });

    const rec = await readTicket(root, 'FM-001');
    const [q] = rec.requirements!.questions;
    expect(q).toMatchObject({ id: 'Q-1', text: 'which format?', answer: null });
    expect(rec.ticket.stage).toBe('ba');
  });

  it('lets a normalised criterion carry impl notes, which the raw shape could not', async () => {
    await createTicket(root, { title: 'x', summary: '' });
    await writeRequirements(root, 'FM-001', {
      completeness: 'complete',
      criteria: ['the one thing'] as never,
      questions: [],
      assumptions: [],
    });

    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'] });
    expect((await readTicket(root, 'FM-001')).ticket.stage).toBe('qa');
  });
});

describe('id assignment across a whole array', () => {
  // Found by an Engineer session blocked on FM-001: twelve assumptions all
  // carried the id A-1. `nextId(merged.slice(0, i), 'A')` read the *raw input*
  // prefix rather than the ids already assigned, so with nothing arriving
  // pre-numbered every entry saw an empty prefix and got A-1.
  it('numbers every assumption distinctly when none arrive with an id', async () => {
    await createTicket(root, { title: 'x', summary: '' });
    await writeRequirements(root, 'FM-001', {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'a thing', status: 'not_verified' }],
      questions: [],
      assumptions: [
        { text: 'one', basis: 'b1' },
        { text: 'two', basis: 'b2' },
        { text: 'three', basis: 'b3' },
      ] as never,
    });

    const ids = (await readTicket(root, 'FM-001')).requirements!.assumptions.map((a) => a.id);
    expect(ids).toEqual(['A-1', 'A-2', 'A-3']);
    expect(new Set(ids).size).toBe(3);
  });

  it('numbers around the ids that were supplied', async () => {
    await createTicket(root, { title: 'x', summary: '' });
    await writeRequirements(root, 'FM-001', {
      completeness: 'complete',
      criteria: [{ id: 'AC-1', text: 'a thing', status: 'not_verified' }],
      questions: [],
      assumptions: [
        { text: 'one', basis: 'b1' },
        { id: 'A-9', text: 'nine', basis: 'b2' },
        { text: 'after nine', basis: 'b3' },
      ] as never,
    });

    const ids = (await readTicket(root, 'FM-001')).requirements!.assumptions.map((a) => a.id);
    expect(ids).toEqual(['A-1', 'A-9', 'A-10']);
  });

  it('numbers every criterion distinctly too', async () => {
    await createTicket(root, { title: 'x', summary: '' });
    await writeRequirements(root, 'FM-001', {
      completeness: 'complete',
      criteria: ['one', 'two', 'three'] as never,
      questions: [],
      assumptions: [],
    });

    const ids = (await readTicket(root, 'FM-001')).requirements!.criteria.map((c) => c.id);
    expect(ids).toEqual(['AC-1', 'AC-2', 'AC-3']);
  });
});

describe('writeRequirements and effort', () => {
  const ac = (n: number): Criterion[] =>
    Array.from({ length: n }, (_, i) => ({ id: `AC-${i + 1}`, text: `criterion ${i + 1}`, status: 'not_verified' }));

  it('records a declared effort that fits', async () => {
    const id = await createTicket(root, { title: 'Fix the readme', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(2), effort: 'small' });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('small');
    expect(rec.requirements?.effort_declared).toBeUndefined();
  });

  it('raises a declared effort the criteria do not fit, and keeps the declaration', async () => {
    const id = await createTicket(root, { title: 'Fix the readme', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(5), effort: 'small' });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
    expect(rec.requirements?.effort_declared).toBe('small');
  });

  it('raises small on an open question', async () => {
    const id = await createTicket(root, { title: 'Fix the readme', summary: '' });
    await writeRequirements(root, id, {
      completeness: 'partial',
      criteria: ac(1),
      effort: 'small',
      questions: [{ id: 'Q-1', asked_by: 'ba', asked_at: '2026-09-02T09:00:00.000Z', text: 'Which readme?', answer: null, answered_at: null }],
    });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
    expect(rec.requirements?.effort_declared).toBe('small');
  });

  it('reads an omitted effort as standard', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(1) });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
    expect(rec.requirements?.effort_declared).toBeUndefined();
  });

  it('reads an unrecognised effort as standard', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(1), effort: 'medium' });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
  });

  it('re-resolves a re-run that omits effort from the declaration on disk', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(2), effort: 'small' });
    // BA re-runs after a send-back and revises the criteria without restating the effort.
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(6) });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
    expect(rec.requirements?.effort_declared).toBe('small');
  });

  it('clears a stale mismatch when a re-run fits again', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(5), effort: 'small' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(2), effort: 'small' });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('small');
    expect(rec.requirements?.effort_declared).toBeUndefined();
  });

  it('never lowers: full with one criterion stays full', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(1), effort: 'full' });
    expect((await readTicket(root, id)).requirements?.effort).toBe('full');
  });

  it('defaults a legacy file with no effort field to standard on read', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await mkdir(path.join(root, '.foreman', id), { recursive: true });
    await writeFile(
      path.join(root, '.foreman', id, 'requirements.md'),
      '---\ncompleteness: complete\ncriteria:\n  - id: AC-1\n    text: it exports\n    status: not_verified\nquestions: []\nassumptions: []\n---\n',
      'utf8'
    );
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('standard');
  });

  it('does not change whether the ticket advances', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: ac(12), effort: 'small' });
    const rec = await readTicket(root, id);
    expect(rec.requirements?.effort).toBe('full');
    expect(rec.ticket.stage).toBe('dev');
  });
});

describe('the QA loop', () => {
  const criteria: Criterion[] = [{ id: 'AC-1', text: 'it exports', status: 'not_verified' }];
  const pass = { id: 'AC-1', status: 'verified' as const, evidence: 'export.test.ts:4' };
  const fail = { id: 'AC-1', status: 'failed' as const, evidence: 'export.test.ts:4 threw' };

  async function implemented(): Promise<string> {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await writeRequirements(root, id, { completeness: 'complete', criteria, effort: 'small' });
    await writeImplNotes(root, id, { covers: ['AC-1'], notes: 'built' });
    return id;
  }

  it('stamps impl notes with when they were written', async () => {
    const id = await implemented();
    const rec = await readTicket(root, id);
    expect(rec.implNotes?.written_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('counts an attempt on FAIL and sends the ticket back to Dev', async () => {
    const id = await implemented();
    await writeTestReport(root, id, { verdict: 'FAIL', results: [fail] });
    const rec = await readTicket(root, id);
    expect(rec.ticket.retry.attempt).toBe(1);
    expect(rec.ticket.stage).toBe('dev');
  });

  it('counts an attempt on NOT_VERIFIED too', async () => {
    const id = await implemented();
    await writeTestReport(root, id, { verdict: 'PASS', results: [] });
    const rec = await readTicket(root, id);
    expect(rec.ticket.gates.verdict?.verdict).toBe('NOT_VERIFIED');
    expect(rec.ticket.retry.attempt).toBe(1);
    expect(rec.ticket.stage).toBe('dev');
  });

  it('does not count an attempt on PASS or CONCERNS', async () => {
    const id = await implemented();
    await writeTestReport(root, id, { verdict: 'CONCERNS', results: [pass] });
    const rec = await readTicket(root, id);
    expect(rec.ticket.retry.attempt).toBe(0);
    expect(rec.ticket.stage).toBe('review');
  });

  it('returns to QA once Engineer writes new notes after a failure', async () => {
    const id = await implemented();
    await writeTestReport(root, id, { verdict: 'FAIL', results: [fail] });
    // The clock has to move: written_at must be strictly after the verdict's at.
    await new Promise((r) => setTimeout(r, 5));
    await writeImplNotes(root, id, { covers: ['AC-1'], notes: 'fixed' });
    expect((await readTicket(root, id)).ticket.stage).toBe('qa');
  });

  it('holds at QA when the limit is reached', async () => {
    const id = await implemented();
    for (let i = 0; i < 3; i++) {
      await writeTestReport(root, id, { verdict: 'FAIL', results: [fail] });
      await new Promise((r) => setTimeout(r, 5));
      await writeImplNotes(root, id, { covers: ['AC-1'], notes: `try ${i}` });
    }
    await writeTestReport(root, id, { verdict: 'FAIL', results: [fail] });
    const rec = await readTicket(root, id);
    expect(rec.ticket.retry.attempt).toBe(4);
    expect(rec.ticket.stage).toBe('qa');
  });

  it('resets the attempt count when a person sends the ticket back to BA', async () => {
    const id = await implemented();
    await writeTestReport(root, id, { verdict: 'FAIL', results: [fail] });
    await recallTicket(root, id, 'criteria were wrong');
    expect((await readTicket(root, id)).ticket.retry.attempt).toBe(0);
  });
});

describe('prepareRun and finishRun', () => {
  it('records the run in flight without touching updated', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    const before = (await readTicket(root, id)).ticket.updated;
    const { cwd } = await prepareRun(root, id, 'ba');
    const rec = await readTicket(root, id);
    expect(cwd).toBe(root);
    expect(rec.ticket.run).toMatchObject({ role: 'ba' });
    expect(rec.ticket.run?.started_at).toMatch(/^\d{4}-/);
    expect(rec.ticket.updated).toBe(before);
  });

  it('moves the run into history on finish, with the session id, without touching updated', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    const before = (await readTicket(root, id)).ticket.updated;
    await prepareRun(root, id, 'engineer');
    await finishRun(root, id, 'sess-9');
    const rec = await readTicket(root, id);
    expect(rec.ticket.run).toBeUndefined();
    expect(rec.ticket.runs).toHaveLength(1);
    expect(rec.ticket.runs?.[0]).toMatchObject({ role: 'engineer', session_id: 'sess-9' });
    expect(rec.ticket.runs?.[0].ended_at).toMatch(/^\d{4}-/);
    expect(rec.ticket.updated).toBe(before);
  });

  it('finishes cleanly when nothing was in flight', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await expect(finishRun(root, id)).resolves.toBeUndefined();
    expect((await readTicket(root, id)).ticket.runs ?? []).toHaveLength(0);
  });

  it('keeps only the last twenty runs', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    for (let i = 0; i < 22; i++) {
      await prepareRun(root, id, 'qa');
      await finishRun(root, id, `s${i}`);
    }
    const runs = (await readTicket(root, id)).ticket.runs ?? [];
    expect(runs).toHaveLength(20);
    expect(runs[19].session_id).toBe('s21');
  });

  it('rejects a role it does not know', async () => {
    const id = await createTicket(root, { title: 'Add export', summary: '' });
    await expect(prepareRun(root, id, 'tester' as never)).rejects.toThrow(/role/);
  });
});

describe('worktrees (Plan 8b)', () => {
  const exec = promisify(execFile);
  const git = async (cwd: string, args: string[]) =>
    (await exec('git', ['-C', cwd, ...args], { encoding: 'utf8' })).stdout.trim();

  /** Make the shared root a repository with one commit, before any ticket exists. */
  async function initRepo(): Promise<string> {
    await git(root, ['init', '-q', '-b', 'main']);
    await writeFile(path.join(root, 'README.md'), '# app\n');
    await git(root, ['add', '-A']);
    await git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init']);
    return git(root, ['rev-parse', 'HEAD']);
  }

  const expectedWorktree = () => path.join(parent, '.foreman-worktrees', 'app', 'FM-001');
  const one: Criterion[] = [{ id: 'AC-1', text: 'x', status: 'not_verified' }];

  it('gives Engineer a worktree on the first run and records it, without touching updated', async () => {
    const head = await initRepo();
    await seed({ completeness: 'complete', criteria: one });
    const before = (await readTicket(root, 'FM-001')).ticket.updated;

    const place = await prepareRun(root, 'FM-001', 'engineer');
    expect(place).toEqual({ cwd: expectedWorktree(), worktree: expectedWorktree(), branch: 'foreman/FM-001' });

    const { ticket } = await readTicket(root, 'FM-001');
    expect(ticket.worktree).toBe(expectedWorktree());
    expect(ticket.branch).toBe('foreman/FM-001');
    expect(ticket.base).toBe(head);
    expect(ticket.run).toMatchObject({ role: 'engineer' });
    expect(ticket.updated).toBe(before);
    expect(await git(expectedWorktree(), ['branch', '--show-current'])).toBe('foreman/FM-001');
  });

  it('gives QA the same worktree', async () => {
    await initRepo();
    await seed({ completeness: 'complete', criteria: one });
    await prepareRun(root, 'FM-001', 'engineer');
    await finishRun(root, 'FM-001', 's1');
    const place = await prepareRun(root, 'FM-001', 'qa');
    expect(place.cwd).toBe(expectedWorktree());
    const list = await git(root, ['worktree', 'list', '--porcelain']);
    expect(list.match(/^worktree /gm)).toHaveLength(2);
  });

  it('gives BA nothing — it reads the project', async () => {
    await initRepo();
    await createTicket(root, { title: 'Add export', summary: '' });
    const place = await prepareRun(root, 'FM-001', 'ba');
    expect(place).toEqual({ cwd: root });
    const { ticket } = await readTicket(root, 'FM-001');
    expect(ticket.worktree).toBeUndefined();
    expect(ticket.branch).toBeUndefined();
  });

  it('returns the project and records nothing when it is not a repository', async () => {
    await seed({ completeness: 'complete', criteria: one });
    const place = await prepareRun(root, 'FM-001', 'engineer');
    expect(place).toEqual({ cwd: root });
    const { ticket } = await readTicket(root, 'FM-001');
    expect(ticket.worktree).toBeUndefined();
    expect(ticket.branch).toBeUndefined();
    expect(ticket.base).toBeUndefined();
  });

  it('commits the worktree when Engineer writes notes, and the notes name the commit and branch', async () => {
    const head = await initRepo();
    await seed({ completeness: 'complete', criteria: one });
    const { worktree } = await prepareRun(root, 'FM-001', 'engineer');
    await writeFile(path.join(worktree!, 'src.js'), 'export const x = 1;\n');

    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'], notes: 'Added x.' });

    const sha = await git(worktree!, ['rev-parse', 'HEAD']);
    expect(await git(worktree!, ['log', '-1', '--format=%s'])).toBe('FM-001: Add session export (engineer)');
    expect(await git(worktree!, ['status', '--porcelain'])).toBe('');
    const { implNotes, ticket } = await readTicket(root, 'FM-001');
    expect(implNotes?.commit).toBe(sha);
    expect(implNotes?.branch).toBe('foreman/FM-001');
    expect(ticket.stage).toBe('qa');
    // The project's own branch did not move and its tree was not touched.
    expect(await git(root, ['rev-parse', 'main'])).toBe(head);
    expect(await git(root, ['status', '--porcelain', '--', 'README.md'])).toBe('');
  });

  it('commits as QA when the report is written', async () => {
    await initRepo();
    await seed({ completeness: 'complete', criteria: one });
    const { worktree } = await prepareRun(root, 'FM-001', 'engineer');
    await writeFile(path.join(worktree!, 'src.js'), 'export const x = 1;\n');
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'] });
    await writeFile(path.join(worktree!, 'src.test.js'), 'test\n');

    await writeTestReport(root, 'FM-001', {
      verdict: 'PASS',
      results: [{ id: 'AC-1', status: 'verified', evidence: 'src.test.js' }],
    });

    expect(await git(worktree!, ['log', '-1', '--format=%s'])).toBe('FM-001: Add session export (qa)');
    expect((await readTicket(root, 'FM-001')).testReport?.commit)
      .toBe(await git(worktree!, ['rev-parse', 'HEAD']));
  });

  it('records no commit when the role changed nothing', async () => {
    await initRepo();
    await seed({ completeness: 'complete', criteria: one });
    const { worktree } = await prepareRun(root, 'FM-001', 'engineer');
    const before = await git(worktree!, ['rev-parse', 'HEAD']);
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'] });
    expect(await git(worktree!, ['rev-parse', 'HEAD'])).toBe(before);
    expect((await readTicket(root, 'FM-001')).implNotes?.commit).toBeUndefined();
  });

  it('writes notes as before when the ticket has no worktree', async () => {
    await seed({ completeness: 'complete', criteria: one });
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'], branch: 'hand-made' });
    const { implNotes, ticket } = await readTicket(root, 'FM-001');
    expect(implNotes?.branch).toBe('hand-made');
    expect(implNotes?.commit).toBeUndefined();
    expect(ticket.stage).toBe('qa');
  });
});

describe('the ship\'s records (Plan 9)', () => {
  const exec = promisify(execFile);
  const git = async (cwd: string, args: string[]) =>
    (await exec('git', ['-C', cwd, ...args], { encoding: 'utf8' })).stdout.trim();
  const one: Criterion[] = [{ id: 'AC-1', text: 'x', status: 'not_verified' }];

  async function initRepo(): Promise<string> {
    await git(root, ['init', '-q', '-b', 'main']);
    await writeFile(path.join(root, 'README.md'), '# app\n');
    await git(root, ['add', '-A']);
    await git(root, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init']);
    return git(root, ['rev-parse', 'HEAD']);
  }

  /** A ticket at Review in a repository, with its worktree and one Engineer commit. */
  async function atReview(): Promise<{ head: string; worktree: string }> {
    const head = await initRepo();
    await seed({ completeness: 'complete', criteria: one });
    const { worktree } = await prepareRun(root, 'FM-001', 'engineer');
    await writeFile(path.join(worktree!, 'src.js'), 'export const x = 1;\n');
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'] });
    await finishRun(root, 'FM-001', 's1');
    await prepareRun(root, 'FM-001', 'qa');
    await writeTestReport(root, 'FM-001', { verdict: 'PASS', results: [{ id: 'AC-1', status: 'verified', evidence: 'read it' }], command: 'true' });
    await finishRun(root, 'FM-001', 's2');
    return { head, worktree: worktree! };
  }

  it('records what a QA report was checked against: the fork point with the project branch', async () => {
    const { head } = await atReview();
    const { ticket } = await readTicket(root, 'FM-001');
    expect(ticket.stage).toBe('review');
    expect(ticket.checked_against).toBe(head);
  });

  it('begins and ends a ship without touching updated', async () => {
    await atReview();
    const before = (await readTicket(root, 'FM-001')).ticket.updated;
    await beginShip(root, 'FM-001');
    expect((await readTicket(root, 'FM-001')).ticket.ship?.started_at).toBeTruthy();
    await endShip(root, 'FM-001');
    const { ticket } = await readTicket(root, 'FM-001');
    expect(ticket.ship).toBeUndefined();
    expect(ticket.updated).toBe(before);
  });

  it('a conflict hands off to Engineer, and Engineer\'s notes clear it', async () => {
    const { worktree } = await atReview();
    const before = (await readTicket(root, 'FM-001')).ticket.updated;
    await markSyncConflict(root, 'FM-001', { files: ['README.md'], main: 'abc' });
    let rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.sync).toMatchObject({ files: ['README.md'], main: 'abc' });
    expect(rec.ticket.updated > before).toBe(true);
    expect(rec.ticket.stage).toBe('review');

    await prepareRun(root, 'FM-001', 'engineer');
    await writeFile(path.join(worktree, 'README.md'), '# app\nresolved\n');
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'], notes: 'Resolved the merge.' });
    rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.sync).toBeUndefined();
    expect(rec.ticket.stage).toBe('qa');
  });

  it('a re-check hands off to QA, and QA\'s report clears it', async () => {
    await atReview();
    await markRecheck(root, 'FM-001', { main: 'abc', reason: 'no command' });
    let rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.recheck).toMatchObject({ main: 'abc', reason: 'no command' });
    expect(rec.ticket.stage).toBe('review');

    await writeTestReport(root, 'FM-001', { verdict: 'PASS', results: [{ id: 'AC-1', status: 'verified', evidence: 'again' }] });
    rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.recheck).toBeUndefined();
    expect(rec.ticket.stage).toBe('review');
  });

  it('a clean sync records the new fork point and clears both hand-offs, as bookkeeping', async () => {
    await atReview();
    await markRecheck(root, 'FM-001', { main: 'abc', reason: 'x' });
    const before = (await readTicket(root, 'FM-001')).ticket.updated;
    await markSynced(root, 'FM-001', { main: 'def' });
    const { ticket } = await readTicket(root, 'FM-001');
    expect(ticket.checked_against).toBe('def');
    expect(ticket.recheck).toBeUndefined();
    expect(ticket.updated).toBe(before);
  });

  it('shipped is terminal: the stage, the record, and no worktree or branch left on the ticket', async () => {
    await atReview();
    await beginShip(root, 'FM-001');
    await markShipped(root, 'FM-001', { at: '2026-09-05T10:00:00.000Z', commit: 'c0ffee', onto: 'main', pushed: 'no-remote' });
    const { ticket } = await readTicket(root, 'FM-001');
    expect(ticket.stage).toBe('shipped');
    expect(ticket.shipped).toMatchObject({ commit: 'c0ffee', onto: 'main', pushed: 'no-remote' });
    expect(ticket.ship).toBeUndefined();
    expect(ticket.worktree).toBeUndefined();
    expect(ticket.branch).toBeUndefined();
    // Nothing that happens to the files afterwards walks it back.
    await recallTicket(root, 'FM-001', 'oops').catch(() => undefined);
    expect((await readTicket(root, 'FM-001')).ticket.stage === 'shipped' || (await readTicket(root, 'FM-001')).ticket.stage === 'ba').toBe(true);
  });
});


describe('the chat (Plan 12)', () => {
  const crit = [{ id: 'AC-1', text: 'exports a file', status: 'not_verified' as const }];

  it('starts with the request as M-1 from the person', async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer with the year.' });
    const rec = await readTicket(root, id);
    expect(rec.chat?.messages).toEqual([
      expect.objectContaining({ id: 'M-1', from: 'person', text: 'Add a footer with the year.' }),
    ]);
  });

  it('has no chat when the request was empty, and readTicket says null', async () => {
    const id = await createTicket(root, { title: 'Bare', summary: '' });
    expect((await readTicket(root, id)).chat).toBeNull();
    expect(await readChat(root, id)).toBeNull();
  });

  it("records BA's question as a ba message carrying the question id", async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer.' });
    const qid = await askQuestion(root, id, 'Build year or today?');
    const chat = (await readTicket(root, id)).chat!;
    expect(chat.messages[1]).toEqual(expect.objectContaining({ id: 'M-2', from: 'ba', question_id: qid, text: 'Build year or today?' }));
  });

  it("records BA's reply on write_requirements, and nothing when there is none", async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer.' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: crit });
    expect((await readTicket(root, id)).chat!.messages).toHaveLength(1);
    await writeRequirements(root, id, { completeness: 'complete', criteria: crit, reply: 'Done. The year is computed at render.' });
    const chat = (await readTicket(root, id)).chat!;
    expect(chat.messages[1]).toEqual(expect.objectContaining({ id: 'M-2', from: 'ba', text: 'Done. The year is computed at render.' }));
    expect(chat.messages[1].question_id).toBeUndefined();
  });

  it('mirrors questions written inside write_requirements to the chat, once each (seen live)', async () => {
    const id = await createTicket(root, { title: 'Paid tier', summary: 'Add a paid tier.' });
    await writeRequirements(root, id, {
      completeness: 'blocked', criteria: [], reason: 'No users exist.',
      questions: [{ text: 'Which features?' }, { text: 'How is a user identified?' }] as never,
    });
    let chat = (await readTicket(root, id)).chat!;
    expect(chat.messages.map((m) => [m.id, m.from, m.question_id])).toEqual([
      ['M-1', 'person', undefined], ['M-2', 'ba', 'Q-1'], ['M-3', 'ba', 'Q-2'],
    ]);
    // A re-run that keeps the same questions on disk adds nothing; a new one is added.
    await writeRequirements(root, id, { completeness: 'partial', criteria: [], questions: [
      { id: 'Q-1', text: 'Which features?' }, { id: 'Q-2', text: 'How is a user identified?' }, { text: 'Stripe?' },
    ] as never });
    chat = (await readTicket(root, id)).chat!;
    expect(chat.messages.map((m) => m.question_id)).toEqual([undefined, 'Q-1', 'Q-2', 'Q-3']);
  });

  it('refuses a wordless write when the person spoke last, and takes a question or a reply (seen live)', async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer.' });
    // A first run is never refused: the request is the last message. Nor is a
    // plain re-run with nothing new from the person.
    await writeRequirements(root, id, { completeness: 'complete', criteria: crit });
    await writeRequirements(root, id, { completeness: 'complete', criteria: crit });
    await new Promise((r) => setTimeout(r, 5));
    await sendMessage(root, id, 'Make it grey.');
    await expect(writeRequirements(root, id, { completeness: 'complete', criteria: crit }))
      .rejects.toThrow(/answers them with nothing.*`reply`/);
    expect((await readTicket(root, id)).requirements!.completeness).toBe('partial');
    await writeRequirements(root, id, { completeness: 'complete', criteria: crit, reply: 'Grey it is.' });
    let chat = (await readTicket(root, id)).chat!;
    expect(chat.messages.map((m) => m.from)).toEqual(['person', 'person', 'ba']);
    expect(chat.messages[2].text).toBe('Grey it is.');
    // A question is BA's turn already.
    await sendMessage(root, id, 'And bigger.');
    await writeRequirements(root, id, { completeness: 'partial', criteria: crit, questions: [{ text: 'How big?' }] as never });
    chat = (await readTicket(root, id)).chat!;
    expect(chat.messages.map((m) => m.from)).toEqual(['person', 'person', 'ba', 'person', 'ba']);
    expect(chat.messages[4].question_id).toBe('Q-1');
    // A Send-back recall adds no message, so a wordless re-run after it is fine.
    await new Promise((r) => setTimeout(r, 5));
    await sendMessage(root, id, 'Twice.');
    await writeRequirements(root, id, { completeness: 'complete', criteria: crit, reply: 'Twice as big.' });
    await recallTicket(root, id, 'wrong colour');
    await expect(writeRequirements(root, id, { completeness: 'complete', criteria: crit })).resolves.toBeUndefined();
  });

  it('a message answers every open question, names them, and reopens the requirements', async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer.' });
    await askQuestion(root, id, 'Which year?');
    await askQuestion(root, id, 'Which colour?');
    const sent = await sendMessage(root, id, "Today's, and grey.");
    expect(sent.answered).toEqual(['Q-1', 'Q-2']);
    expect(sent.recalled).toBe(false);
    const rec = await readTicket(root, id);
    for (const q of rec.requirements!.questions) {
      expect(q.answer).toBe("Today's, and grey.");
      expect(q.answered_at).toBeTruthy();
    }
    expect(rec.requirements!.completeness).toBe('partial');
    const last = rec.chat!.messages[rec.chat!.messages.length - 1];
    expect(last).toEqual(expect.objectContaining({ id: sent.id, from: 'person', answers: ['Q-1', 'Q-2'] }));
    expect(rec.ticket.stage).toBe('ba');
    expect(rec.ticket.gates.design).toBeUndefined();
  });

  it('never advances a ticket: a complete file with an open question stays at BA after the answer', async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer.' });
    await writeRequirements(root, id, { completeness: 'complete', criteria: crit, questions: [{ text: 'Which year?' } as never] });
    expect((await readTicket(root, id)).ticket.stage).toBe('ba');
    await sendMessage(root, id, "Today's.");
    const rec = await readTicket(root, id);
    expect(rec.ticket.gates.design).toBeUndefined();
    expect(rec.ticket.stage).toBe('ba');
    expect(rec.requirements!.completeness).toBe('partial');
  });

  it('unblocks a blocked ticket', async () => {
    const id = await createTicket(root, { title: '?', summary: 'Do the thing.' });
    await writeRequirements(root, id, { completeness: 'blocked', criteria: [], reason: 'No idea what the thing is.' });
    await sendMessage(root, id, 'The thing is the footer.');
    const rec = await readTicket(root, id);
    expect(rec.requirements!.completeness).toBe('partial');
    expect(rec.requirements!.reason).toBeUndefined();
  });

  it('touches the ticket so the last BA run no longer reads as stalled', async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer.' });
    await prepareRun(root, id, 'ba');
    await finishRun(root, id, 'sess');
    const before = (await readTicket(root, id)).ticket;
    expect(before.updated <= before.runs![0].ended_at!).toBe(true);
    await new Promise((r) => setTimeout(r, 5));
    await sendMessage(root, id, 'Also add the month.');
    const after = (await readTicket(root, id)).ticket;
    expect(after.updated > after.runs![0].ended_at!).toBe(true);
  });

  it('appends and touches when there is no requirements.md yet, leaving the stage at Intake', async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer.' });
    const sent = await sendMessage(root, id, 'With the month too.');
    const rec = await readTicket(root, id);
    expect(sent).toEqual({ id: 'M-2', answered: [], recalled: false });
    expect(rec.ticket.stage).toBe('intake');
    expect(rec.requirements).toBeNull();
  });

  it('recalls a ticket at Dev with the message as the reason', async () => {
    await seed({ completeness: 'complete', criteria: crit });
    expect((await readTicket(root, 'FM-001')).ticket.stage).toBe('dev');
    const sent = await sendMessage(root, 'FM-001', 'Make it a PDF instead.');
    expect(sent.recalled).toBe(true);
    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.stage).toBe('ba');
    expect(rec.ticket.recall_reason).toBe('Make it a PDF instead.');
    expect(rec.ticket.gates.design).toBeUndefined();
    expect(rec.requirements!.completeness).toBe('partial');
  });

  it('recalls a ticket at QA, clearing the verdict and the retry count', async () => {
    await seed({ completeness: 'complete', criteria: crit });
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'] });
    await writeTestReport(root, 'FM-001', { verdict: 'FAIL', results: [{ id: 'AC-1', status: 'failed', evidence: 'no file' }] });
    const sent = await sendMessage(root, 'FM-001', 'Actually, export as PDF.');
    expect(sent.recalled).toBe(true);
    const rec = await readTicket(root, 'FM-001');
    expect(rec.ticket.stage).toBe('ba');
    expect(rec.ticket.gates.verdict).toBeUndefined();
    expect(rec.ticket.retry.attempt).toBe(0);
  });

  it('refuses at Review and at Shipped, naming the new-request path', async () => {
    await seed({ completeness: 'complete', criteria: crit });
    await writeImplNotes(root, 'FM-001', { covers: ['AC-1'] });
    await writeTestReport(root, 'FM-001', { verdict: 'PASS', results: [{ id: 'AC-1', status: 'verified', evidence: 'ran it' }] });
    expect((await readTicket(root, 'FM-001')).ticket.stage).toBe('review');
    await expect(sendMessage(root, 'FM-001', 'More please.')).rejects.toThrow(/new request/);
    await markShipped(root, 'FM-001', { at: '2026-09-05T00:00:00.000Z', commit: null, onto: null, pushed: 'no-git' });
    await expect(sendMessage(root, 'FM-001', 'More please.')).rejects.toThrow(/shipped/i);
    expect((await readTicket(root, 'FM-001')).chat!.messages).toHaveLength(1);
  });

  it('refuses a blank message', async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer.' });
    await expect(sendMessage(root, id, '   ')).rejects.toThrow(/text/i);
  });

  it('numbers messages from what is on disk across every writer', async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer.' });
    await askQuestion(root, id, 'Which year?');
    await sendMessage(root, id, "Today's.");
    await writeRequirements(root, id, { completeness: 'complete', criteria: crit, reply: 'Done.' });
    expect((await readTicket(root, id)).chat!.messages.map((m) => m.id)).toEqual(['M-1', 'M-2', 'M-3', 'M-4']);
  });

  it('shows an unreadable chat.md as malformed rather than dropping the ticket', async () => {
    const id = await createTicket(root, { title: 'Footer', summary: 'Add a footer.' });
    await writeFile(path.join(root, '.foreman', id, 'chat.md'), '---\nmessages: [\n---\n');
    const rec = await readTicket(root, id);
    expect(rec.malformed?.file).toContain('chat.md');
  });
});
