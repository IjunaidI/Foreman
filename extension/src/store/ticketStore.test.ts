import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, readFile, mkdir, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  listTickets, readTicket, createTicket, writeRequirements,
  answerQuestion, setDesignGate, recallTicket,
} from './ticketStore';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'foreman-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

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
      completeness: 'needs_input',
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
      completeness: 'needs_input',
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
    expect(rec.requirements?.completeness).toBe('needs_input');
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
