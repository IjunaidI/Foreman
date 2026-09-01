import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, mkdir, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  listTickets, readTicket, createTicket, writeRequirements,
  answerQuestion, setDesignGate, recallTicket, askQuestion,
  writeImplNotes, writeTestReport,
} from './ticketStore';
import { criterionHash } from './hash';
import type { Assumption, Criterion } from './ticketSchema';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'foreman-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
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
    expect(rec.ticket.stage).toBe('qa');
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
    expect(rec.ticket.stage).toBe('qa');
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
