import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { projectDirName, summarise, eventsFromLines, readRunLog } from './runLog';

const WS = '/Users/x/Documents/GitHub/notes-app';

describe('projectDirName', () => {
  it('replaces every non-alphanumeric character with a dash, as the CLI does', () => {
    expect(projectDirName(WS)).toBe('-Users-x-Documents-GitHub-notes-app');
    expect(projectDirName('/private/tmp/a.b_c')).toBe('-private-tmp-a-b-c');
  });
});

describe('summarise', () => {
  it('speaks in sentences with workspace-relative paths', () => {
    expect(summarise('Read', { file_path: `${WS}/src/sidebar.js` }, WS)).toBe('Reading src/sidebar.js');
    expect(summarise('Edit', { file_path: `${WS}/README.md` }, WS)).toBe('Editing README.md');
    expect(summarise('Write', { file_path: `${WS}/src/search.js` }, WS)).toBe('Writing src/search.js');
    expect(summarise('Glob', { pattern: '**/*.test.js' }, WS)).toBe('Looking for **/*.test.js');
    expect(summarise('Grep', { pattern: 'renderSidebar' }, WS)).toBe('Searching for "renderSidebar"');
  });

  it("uses a shell command's description when it has one, else the command", () => {
    expect(summarise('Bash', { command: 'npm test', description: 'Run the tests' }, WS)).toBe('Run the tests');
    expect(summarise('Bash', { command: 'git diff README.md' }, WS)).toBe('Running git diff README.md');
    expect(summarise('Bash', { command: 'x'.repeat(100) }, WS)).toBe(`Running ${'x'.repeat(60)}…`);
  });

  it('names what a Foreman tool does', () => {
    expect(summarise('mcp__nimbalyst-foreman__foreman_get_ticket', { id: 'FM-1' }, WS)).toBe('Reading the ticket');
    expect(summarise('mcp__nimbalyst-foreman__foreman_write_requirements', {}, WS)).toBe('Recording the requirements');
    expect(summarise('mcp__nimbalyst-foreman__foreman_write_impl_notes', {}, WS)).toBe('Recording what was built');
    expect(summarise('mcp__nimbalyst-foreman__foreman_write_test_report', {}, WS)).toBe('Recording the test results');
    expect(summarise('mcp__nimbalyst-foreman__foreman_ask_question', {}, WS)).toBe('Asking you a question');
  });

  it('names the role a task is handed to', () => {
    expect(summarise('Task', { subagent_type: 'foreman:engineer' }, WS)).toBe('Handing to Engineer');
    expect(summarise('Agent', { subagent_type: 'foreman:qa' }, WS)).toBe('Handing to QA');
  });

  it('falls back to the tool name for one it does not know', () => {
    expect(summarise('WebFetch', { url: 'x' }, WS)).toBe('WebFetch');
  });

  // Seen live: a non-technical reader was shown `ToolSearch` and
  // `mcp__nimbalyst__update_session_meta`. Plumbing is hidden; another
  // server's tool is read as words.
  it('hides plumbing and reads an unknown MCP tool as words', () => {
    expect(summarise('ToolSearch', { query: 'x' }, WS)).toBeNull();
    expect(summarise('mcp__nimbalyst__update_session_meta', {}, WS)).toBe('Update session meta');
  });
});

const line = (o: unknown) => JSON.stringify(o);
const assistant = (ts: string, content: unknown[]) =>
  line({ type: 'assistant', timestamp: ts, message: { role: 'assistant', content } });

describe('eventsFromLines', () => {
  it('turns assistant tool calls and text into events, in file order', () => {
    const lines = [
      line({ type: 'queue-operation', operation: 'enqueue', content: 'Use the foreman:engineer subagent…' }),
      assistant('2026-09-02T09:59:59.000Z', [{ type: 'tool_use', name: 'ToolSearch', input: { query: 'select:x' } }]),
      assistant('2026-09-02T10:00:00.000Z', [{ type: 'text', text: 'Reading the ticket first.\nThen the code.' }]),
      line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result' }] } }),
      assistant('2026-09-02T10:00:05.000Z', [{ type: 'tool_use', name: 'Edit', input: { file_path: `${WS}/README.md` } }]),
      'not json at all',
      '',
    ];
    expect(eventsFromLines(lines, WS)).toEqual([
      { at: '2026-09-02T10:00:00.000Z', kind: 'text', summary: 'Reading the ticket first.' },
      { at: '2026-09-02T10:00:05.000Z', kind: 'tool', summary: 'Editing README.md' },
    ]);
  });

  it('skips empty text and caps a line at 120 characters', () => {
    const long = 'y'.repeat(200);
    const events = eventsFromLines([
      assistant('2026-09-02T10:00:00.000Z', [{ type: 'text', text: '   ' }]),
      assistant('2026-09-02T10:00:01.000Z', [{ type: 'text', text: long }]),
    ], WS);
    expect(events).toHaveLength(1);
    expect(events[0].summary).toBe(`${'y'.repeat(120)}…`);
  });
});

describe('readRunLog', () => {
  let configDir: string;
  let projects: string;
  const ws = '/tmp/some/project';

  beforeEach(async () => {
    configDir = await mkdtemp(path.join(tmpdir(), 'foreman-cfg-'));
    projects = path.join(configDir, 'projects', projectDirName(ws));
    await mkdir(projects, { recursive: true });
  });
  afterEach(async () => { await rm(configDir, { recursive: true, force: true }); });

  async function session(id: string, prompt: string, mainEvents: string[], subEvents: string[] = [], mtime?: Date) {
    const main = path.join(projects, `${id}.jsonl`);
    await writeFile(main, [
      line({ type: 'queue-operation', operation: 'enqueue', sessionId: id, content: prompt }),
      ...mainEvents,
    ].join('\n') + '\n');
    if (subEvents.length) {
      const sub = path.join(projects, id, 'subagents');
      await mkdir(sub, { recursive: true });
      await writeFile(path.join(sub, 'agent-abc.jsonl'), subEvents.join('\n') + '\n');
    }
    if (mtime) await utimes(main, mtime, mtime);
  }

  it('finds the session by id when the ticket records one, and merges the subagent file', async () => {
    await session('sess-1', 'Use the foreman:engineer subagent to implement Foreman ticket FM-001.',
      [assistant('2026-09-02T10:00:00.000Z', [{ type: 'tool_use', name: 'Task', input: { subagent_type: 'foreman:engineer' } }])],
      [assistant('2026-09-02T10:00:03.000Z', [{ type: 'tool_use', name: 'Edit', input: { file_path: `${ws}/README.md` } }])]
    );
    const events = await readRunLog({ configDir, workspacePath: ws, ticketId: 'FM-001', role: 'engineer', sessionId: 'sess-1' });
    expect(events.map((e) => e.summary)).toEqual(['Handing to Engineer', 'Editing README.md']);
  });

  it('finds the newest transcript naming the ticket and role when there is no session id', async () => {
    const old = new Date('2026-09-01T00:00:00.000Z');
    await session('sess-old', 'Use the foreman:engineer subagent to implement Foreman ticket FM-001.',
      [assistant('2026-09-01T00:00:01.000Z', [{ type: 'text', text: 'old run' }])], [], old);
    await session('sess-other', 'Use the foreman:engineer subagent to implement Foreman ticket FM-002.',
      [assistant('2026-09-02T00:00:01.000Z', [{ type: 'text', text: 'other ticket' }])]);
    await session('sess-new', 'QA failed Foreman ticket FM-001 on attempt 1 of 3. Use the foreman:engineer subagent to fix it.',
      [assistant('2026-09-02T09:00:01.000Z', [{ type: 'text', text: 'new run' }])]);
    const events = await readRunLog({ configDir, workspacePath: ws, ticketId: 'FM-001', role: 'engineer' });
    expect(events.map((e) => e.summary)).toEqual(['new run']);
  });

  it('returns nothing when the project has no transcripts', async () => {
    expect(await readRunLog({ configDir, workspacePath: '/nowhere', ticketId: 'FM-001', role: 'ba' })).toEqual([]);
  });

  it('keeps only the last sixty events', async () => {
    const many = Array.from({ length: 70 }, (_, i) =>
      assistant(`2026-09-02T10:${String(i).padStart(2, '0')}:00.000Z`, [{ type: 'text', text: `step ${i}` }]));
    await session('sess-2', 'Use the foreman:qa subagent to test Foreman ticket FM-003.', many);
    const events = await readRunLog({ configDir, workspacePath: ws, ticketId: 'FM-003', role: 'qa', sessionId: 'sess-2' });
    expect(events).toHaveLength(60);
    expect(events[59].summary).toBe('step 69');
  });
});
